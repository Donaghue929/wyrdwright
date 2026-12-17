// Shuffle: tidies a whole Bloodline into a family tree in one go.
//
// Rows are bands of time: each covers "years" years, and a Card sits on the
// row of its birth year, so Cards born in the same years share a row across
// every tree. A child always sits at least one row below its parents. Cards
// with no birth date go one row below their parents, else on a partner's row,
// else on their tree's top row.
//
// Across the page: partners sit side by side with their children centred
// beneath them, and siblings go oldest first. Someone with no parents on the
// Bloodline sits beside their partner (on the outside edge); someone with
// parents stays with their birth family. Whole trees sit side by side, those
// of one Dynasty together, then of one Lineage, then of one Family, keeping
// their current left-to-right order otherwise. Cards with no family lines sit
// in a row off to the right.
import { ANCESTORS, PARTNERS, SIBLINGS } from "./relations";

export type ShuffleCard = {
  id: string;
  x: number;
  y: number;
  // Birth as a count of years from the calendar's start (fractions are days),
  // or null if there's no date.
  born: number | null;
  family: string;
  lineage: string;
  dynasty: string;
};
export type ShuffleLine = { parent_id: string; child_id: string; relationship: string };
type Spot = { x: number; y: number };

export type ShuffleSize = {
  // Years per row.
  years: number;
  // A grid column and a row, in canvas pixels.
  col: number;
  row: number;
  // How many columns one Card takes, with its gap.
  slot: number;
};

// Extra columns between whole trees: same Family, other Family, other Lineage,
// other Dynasty. And before the row of Cards with no lines.
const GAP = { same: 0, family: 2, lineage: 4, dynasty: 6, loose: 6 };

// Blood parents decide where a child sits; step, foster and adoptive parents
// only if there are none.
const BLOOD = ANCESTORS[0];
const OTHER_PARENTS = ANCESTORS.slice(1, 4);

export function standardLayout(cards: ShuffleCard[], lines: ShuffleLine[], size: ShuffleSize): Record<string, Spot> {
  const out: Record<string, Spot> = {};
  if (!cards.length) return out;
  const at = gridLayout(cards, lines, size.years, size.slot, earliestOf(cards));
  return toCanvas(cards, at, size);
}

// The earliest birth (as years), or 0 if nobody has a date.
function earliestOf(cards: ShuffleCard[]) {
  const dated = cards.filter((c) => c.born !== null);
  return dated.length ? Math.min(...dated.map((c) => c.born!)) : 0;
}

// Grid places (column, row) to canvas places, keeping the Bloodline's top left
// where it already is.
type Cell = { c: number; r: number };
function toCanvas(cards: ShuffleCard[], at: Map<string, Cell>, size: ShuffleSize): Record<string, Spot> {
  const out: Record<string, Spot> = {};
  const x0 = Math.round(Math.min(...cards.map((c) => c.x)) / size.col) * size.col;
  const y0 = Math.round(Math.min(...cards.map((c) => c.y)) / size.row) * size.row;
  const left = Math.min(...[...at.values()].map((p) => p.c));
  const top = Math.min(...[...at.values()].map((p) => p.r));
  for (const c of cards) {
    const p = at.get(c.id) ?? { c: left, r: top };
    out[c.id] = { x: x0 + (p.c - left) * size.col, y: y0 + (p.r - top) * size.row };
  }
  return out;
}

// Standard, in grid columns and rows (row 0 = the "earliest" year).
function gridLayout(cards: ShuffleCard[], lines: ShuffleLine[], yearsPerRow: number, slot: number, earliest: number): Map<string, Cell> {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const has = (id: string) => byId.has(id);
  const years = Math.max(1, yearsPerRow || 1);
  const S = Math.max(1, slot);

  // ---- Who is related to whom ----
  const blood = new Map<string, string[]>();
  const other = new Map<string, string[]>();
  const partners = new Map<string, Set<string>>();
  const siblings = new Map<string, Set<string>>();
  const add = <T,>(m: Map<string, T[]>, k: string, v: T) => {
    const list = m.get(k);
    if (list) {
      if (!list.includes(v)) list.push(v);
    } else m.set(k, [v]);
  };
  const pair = (m: Map<string, Set<string>>, a: string, b: string) => {
    if (!m.has(a)) m.set(a, new Set());
    if (!m.has(b)) m.set(b, new Set());
    m.get(a)!.add(b);
    m.get(b)!.add(a);
  };
  for (const l of lines) {
    if (!has(l.parent_id) || !has(l.child_id) || l.parent_id === l.child_id) continue;
    if (l.relationship === BLOOD) add(blood, l.child_id, l.parent_id);
    else if (OTHER_PARENTS.includes(l.relationship)) add(other, l.child_id, l.parent_id);
    else if (PARTNERS.includes(l.relationship)) pair(partners, l.parent_id, l.child_id);
    else if (SIBLINGS.includes(l.relationship)) pair(siblings, l.parent_id, l.child_id);
  }
  const parentsOf = new Map<string, string[]>();
  for (const c of cards) {
    const ps = blood.get(c.id) ?? other.get(c.id);
    if (ps?.length) parentsOf.set(c.id, [...ps]);
  }
  // A sibling with no parents shown takes a sibling's parents.
  for (let changed = true, round = 0; changed && round < cards.length; round++) {
    changed = false;
    for (const [a, set] of siblings) {
      if (parentsOf.has(a)) continue;
      for (const b of set) {
        const ps = parentsOf.get(b);
        if (ps && !ps.includes(a)) {
          parentsOf.set(a, [...ps]);
          changed = true;
          break;
        }
      }
    }
  }
  const partnersOf = (id: string) => [...(partners.get(id) ?? [])];
  const childrenOf = new Map<string, string[]>();
  for (const [kid, ps] of parentsOf) for (const p of ps) add(childrenOf, p, kid);

  // Trees: Cards joined by parent or partner lines.
  const treeOf = new Map<string, number>();
  let trees = 0;
  for (const c of cards) {
    if (treeOf.has(c.id)) continue;
    const t = trees++;
    const queue = [c.id];
    treeOf.set(c.id, t);
    while (queue.length) {
      const at = queue.shift()!;
      const near = [...(parentsOf.get(at) ?? []), ...(childrenOf.get(at) ?? []), ...partnersOf(at)];
      for (const n of near) {
        if (treeOf.has(n)) continue;
        treeOf.set(n, t);
        queue.push(n);
      }
    }
  }
  const linked = (id: string) => parentsOf.has(id) || childrenOf.has(id) || partners.has(id);

  // ---- Rows ----
  const row = new Map<string, number | null>();
  for (const c of cards) row.set(c.id, c.born === null ? null : Math.floor((c.born - earliest) / years));
  const settleRows = () => {
    for (let changed = true, round = 0; changed && round < cards.length + 2; round++) {
      changed = false;
      for (const c of cards) {
        const ps = parentsOf.get(c.id) ?? [];
        const above = ps.map((p) => row.get(p)).filter((r): r is number => r != null);
        const now = row.get(c.id);
        if (above.length) {
          const need = Math.max(...above) + 1;
          if (now == null || now < need) {
            row.set(c.id, need);
            changed = true;
          }
        } else if (now == null && !ps.length) {
          const beside = partnersOf(c.id)
            .map((p) => row.get(p))
            .filter((r): r is number => r != null);
          if (beside.length) {
            row.set(c.id, Math.min(...beside));
            changed = true;
          }
        }
      }
    }
  };
  settleRows();
  // Anyone still without a row goes on their tree's top row (then their
  // children below them, and so on).
  for (let guard = 0; guard < cards.length && cards.some((c) => row.get(c.id) == null); guard++) {
    const tops = new Map<number, number>();
    for (const c of cards) {
      const r = row.get(c.id);
      if (r == null) continue;
      const t = treeOf.get(c.id)!;
      tops.set(t, Math.min(tops.get(t) ?? r, r));
    }
    // Parentless Cards first: their children follow from them.
    const next = cards.find((c) => row.get(c.id) == null && !(parentsOf.get(c.id) ?? []).some((p) => row.get(p) == null));
    const pick = next ?? cards.find((c) => row.get(c.id) == null)!;
    row.set(pick.id, tops.get(treeOf.get(pick.id)!) ?? 0);
    settleRows();
  }
  const rowOf = (id: string) => row.get(id) ?? 0;

  // ---- Units: a Card plus any partners with no parents of their own ----
  const hasParents = (id: string) => (parentsOf.get(id)?.length ?? 0) > 0;
  const kidsCount = (id: string) => childrenOf.get(id)?.length ?? 0;
  const ownerOf = new Map<string, string>();
  for (const c of cards) {
    if (ownerOf.has(c.id)) continue;
    if (hasParents(c.id)) {
      ownerOf.set(c.id, c.id);
      continue;
    }
    // The nearest partner (through other parentless partners) who has parents.
    const seen = new Set([c.id]);
    const queue = [c.id];
    let found: string | null = null;
    const cluster: string[] = [c.id];
    while (queue.length && !found) {
      const at = queue.shift()!;
      for (const p of partnersOf(at)) {
        if (seen.has(p)) continue;
        seen.add(p);
        if (hasParents(p)) {
          found = p;
          break;
        }
        cluster.push(p);
        queue.push(p);
      }
    }
    if (found) {
      ownerOf.set(c.id, found);
      continue;
    }
    // Nobody in this group of partners has parents: the one with most children
    // (then the leftmost) leads.
    const lead = [...cluster].sort(
      (a, b) => kidsCount(b) - kidsCount(a) || byId.get(a)!.x - byId.get(b)!.x
    )[0];
    for (const id of cluster) if (!ownerOf.has(id)) ownerOf.set(id, lead);
  }
  const attached = new Map<string, string[]>();
  for (const c of cards) {
    const o = ownerOf.get(c.id)!;
    if (o !== c.id) add(attached, o, c.id);
  }
  const isOwner = (id: string) => ownerOf.get(id) === id;

  // Each child Unit hangs from one parent's Unit: the one of its own Family
  // (or Lineage, or Dynasty), else the leftmost.
  const kidsOf = new Map<string, string[]>();
  const homeOf = new Map<string, string>();
  for (const c of cards) {
    if (!isOwner(c.id) || !hasParents(c.id)) continue;
    const units = [...new Set(parentsOf.get(c.id)!.map((p) => ownerOf.get(p)!))];
    const same = (k: "family" | "lineage" | "dynasty") =>
      c[k] && units.find((u) => [u, ...(attached.get(u) ?? [])].some((m) => byId.get(m)![k] === c[k]));
    const home =
      same("family") || same("lineage") || same("dynasty") || [...units].sort((a, b) => byId.get(a)!.x - byId.get(b)!.x)[0];
    homeOf.set(c.id, home);
    add(kidsOf, home, c.id);
  }
  // Siblings oldest first; those without dates keep their left-to-right order.
  const order = (a: string, b: string) => {
    const A = byId.get(a)!;
    const B = byId.get(b)!;
    if (A.born !== null && B.born !== null && A.born !== B.born) return A.born - B.born;
    return A.x - B.x;
  };
  for (const list of kidsOf.values()) list.sort(order);
  for (const list of attached.values()) list.sort(order);

  // A Unit hanging under its own descendant (a loop in the lines) is cut free.
  const placedTree = new Set<string>();
  const descends = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (kidsOf.get(from) ?? []).some((k) => descends(k, target, seen));
  };
  for (const [kid, home] of [...homeOf]) {
    if (descends(kid, home)) {
      homeOf.delete(kid);
      kidsOf.set(home, (kidsOf.get(home) ?? []).filter((k) => k !== kid));
    }
  }

  // ---- Widths, in columns ----
  const widthMemo = new Map<string, number>();
  const unitCols = (u: string) => (1 + (attached.get(u)?.length ?? 0)) * S;
  const kidsCols = (u: string) => (kidsOf.get(u) ?? []).reduce((n, k) => n + width(k), 0);
  function width(u: string): number {
    const known = widthMemo.get(u);
    if (known !== undefined) return known;
    widthMemo.set(u, unitCols(u));
    const w = Math.max(unitCols(u), kidsCols(u));
    widthMemo.set(u, w);
    return w;
  }

  // ---- Placing ----
  const colAt = new Map<string, number>();
  // Places a Unit and everything below it in the columns from "left"; gives
  // back the column of the Unit's own Card. "outside": its partners go left.
  function place(u: string, left: number, partnersLeft: boolean): number {
    placedTree.add(u);
    const W = width(u);
    const kids = kidsOf.get(u) ?? [];
    const K = kidsCols(u);
    let at = left + Math.floor((W - K) / 2);
    const centres: number[] = [];
    kids.forEach((k, i) => {
      // Older half: partners on the left (the outside); younger half: right.
      const outsideLeft = kids.length > 1 && i < (kids.length - 1) / 2;
      const c = place(k, at, outsideLeft);
      centres.push(c);
      at += width(k);
    });
    const mates = attached.get(u) ?? [];
    const members = partnersLeft ? [...mates].reverse().concat(u) : [u, ...mates];
    const U = unitCols(u);
    let start: number;
    if (centres.length) {
      // The middle of the children's own Cards, under the middle of the Unit.
      const mid = (centres[0] + centres[centres.length - 1]) / 2;
      start = Math.round(mid - (U - S) / 2);
    } else start = left + Math.floor((W - U) / 2);
    start = Math.max(left, Math.min(left + W - U, start));
    members.forEach((m, i) => colAt.set(m, start + i * S));
    return colAt.get(u)!;
  }

  // Whole trees: their top Units, in block order.
  const roots = cards.map((c) => c.id).filter((id) => isOwner(id) && !homeOf.has(id) && linked(id));
  const subtree = (u: string) => {
    const all: string[] = [];
    const walk = (x: string) => {
      all.push(x, ...(attached.get(x) ?? []));
      for (const k of kidsOf.get(x) ?? []) walk(k);
    };
    walk(u);
    return all;
  };
  type Root = { id: string; x: number; family: string; lineage: string; dynasty: string };
  const rootInfo: Root[] = roots.map((r) => {
    const members = subtree(r);
    const x = members.reduce((n, m) => n + byId.get(m)!.x, 0) / members.length;
    // Its groups: the top Card's, else the first found below.
    const tag = (k: "family" | "lineage" | "dynasty") =>
      members.map((m) => byId.get(m)![k].trim()).find(Boolean) ?? "";
    return { id: r, x, family: tag("family"), lineage: tag("lineage"), dynasty: tag("dynasty") };
  });
  // A group's place: the leftmost of its trees. Trees with no group stand alone.
  const blockX = (k: "family" | "lineage" | "dynasty") => {
    const m = new Map<string, number>();
    for (const r of rootInfo) if (r[k]) m.set(r[k], Math.min(m.get(r[k]) ?? Infinity, r.x));
    return (r: Root) => (r[k] ? m.get(r[k])! : r.x);
  };
  const dynX = blockX("dynasty");
  const linX = blockX("lineage");
  const famX = blockX("family");
  rootInfo.sort((a, b) => dynX(a) - dynX(b) || linX(a) - linX(b) || famX(a) - famX(b) || a.x - b.x);

  let at = 0;
  rootInfo.forEach((r, i) => {
    if (i > 0) {
      const p = rootInfo[i - 1];
      at +=
        p.dynasty !== r.dynasty
          ? GAP.dynasty
          : p.lineage !== r.lineage
            ? GAP.lineage
            : p.family !== r.family || !r.family
              ? GAP.family
              : GAP.same;
    }
    place(r.id, at, false);
    at += width(r.id);
  });
  // Anything a loop kept out, placed as its own tree.
  for (const c of cards) {
    if (!isOwner(c.id) || placedTree.has(c.id) || !linked(c.id)) continue;
    if (homeOf.has(c.id) && placedTree.has(homeOf.get(c.id)!)) continue;
    at += GAP.family;
    place(c.id, at, false);
    at += width(c.id);
  }

  // Cards with no family lines: a row off to the right.
  const loose = cards.filter((c) => !colAt.has(c.id)).sort((a, b) => order(a.id, b.id));
  if (loose.length) at += rootInfo.length ? GAP.loose : 0;
  for (const c of loose) {
    colAt.set(c.id, at);
    at += S;
  }

  const cells = new Map<string, Cell>();
  for (const c of cards) cells.set(c.id, { c: colAt.get(c.id)!, r: rowOf(c.id) });
  return cells;
}

// ---- The other layouts ----
// Inside each block the layout is always Standard; these only change how the
// blocks sit relative to each other.
//   Centralised: Dynasty blocks packed close round the middle; trees with no
//     Dynasty gathered in a cluster of their own beside them.
//   Decentralised: the same with Lineage blocks.
//   Scattered: blocks of the chosen level side by side with wide gaps, rows
//     lining up across the whole Bloodline.
//   Nuclear: the biggest tree in the middle, smaller trees ringed round it.
// Cards with no family lines (and no group) sit in a row off to the right,
// except in Nuclear.
export type ShuffleLayout = "standard" | "centralised" | "decentralised" | "scattered" | "nuclear";
export type ShuffleLevel = "dynasty" | "lineage" | "family";
export const LAYOUTS: { id: ShuffleLayout; name: string; tip: string }[] = [
  { id: "standard", name: "Standard", tip: "Whole trees side by side in one band" },
  { id: "centralised", name: "Centralised", tip: "Dynasties packed close round the middle" },
  { id: "decentralised", name: "Decentralised", tip: "Lineages packed close round the middle" },
  { id: "scattered", name: "Scattered", tip: "Groups spread out with room to grow" },
  { id: "nuclear", name: "Nuclear", tip: "The biggest tree in the middle, smaller ones round it" },
];

// A Card's size on the canvas, to find the middle of a tree.
const CARD_W = 150;
const CARD_H = 210;

// Space between blocks, in columns and rows.
const PACK_GAP = { cols: 2, rows: 1 };
const SCATTER_GAP = 24;
const CLUSTER_GAP = 6;

type Block = { ids: string[]; cells: Map<string, Cell>; w: number; h: number; c: number; r: number };

export function shuffleLayout(
  layout: ShuffleLayout,
  level: ShuffleLevel,
  cards: ShuffleCard[],
  lines: ShuffleLine[],
  size: ShuffleSize,
  // The Bloodline's centre (its +): Nuclear's middle tree is put round it.
  centre?: Spot | null
): Record<string, Spot> {
  if (!cards.length) return {};
  if (layout === "standard") return standardLayout(cards, lines, size);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const S = Math.max(1, size.slot);
  const earliest = earliestOf(cards);

  // Who touches whom (any family line), partners first.
  const near = new Map<string, string[]>();
  const touch = (a: string, b: string) => {
    if (!near.has(a)) near.set(a, []);
    if (!near.get(a)!.includes(b)) near.get(a)!.push(b);
  };
  const kinds = [PARTNERS, ANCESTORS.slice(0, 4), SIBLINGS];
  for (const kind of kinds)
    for (const l of lines) {
      if (!byId.has(l.parent_id) || !byId.has(l.child_id) || l.parent_id === l.child_id) continue;
      if (!kind.includes(l.relationship)) continue;
      touch(l.parent_id, l.child_id);
      touch(l.child_id, l.parent_id);
    }

  // Which block each Card belongs to.
  const blockOf = new Map<string, string>();
  const key = layout === "centralised" ? "dynasty" : layout === "decentralised" ? "lineage" : level;
  if (layout !== "nuclear") {
    // Cards with the group. Cards without it but with a smaller group (a
    // Lineage or Family) make a block of that, set aside with the trees.
    // Cards with no group at all join the nearest Card that has one.
    const smaller: Record<ShuffleLevel, ShuffleLevel[]> = {
      dynasty: ["lineage", "family"],
      lineage: ["family"],
      family: [],
    };
    const queue: string[] = [];
    for (const c of cards) {
      const g = c[key].trim().toLowerCase();
      const k = g ? null : smaller[key].find((k) => c[k].trim());
      if (g) blockOf.set(c.id, "g:" + g);
      else if (k) blockOf.set(c.id, "s:" + k + ":" + c[k].trim().toLowerCase());
      else continue;
      queue.push(c.id);
    }
    while (queue.length) {
      const at = queue.shift()!;
      for (const n of near.get(at) ?? []) {
        if (blockOf.has(n)) continue;
        blockOf.set(n, blockOf.get(at)!);
        queue.push(n);
      }
    }
  }
  // Whole trees for the rest (all of them, in Nuclear, where even a lone Card
  // is a tree of one and goes in the ring).
  let trees = 0;
  for (const c of cards) {
    if (blockOf.has(c.id) || (!near.has(c.id) && layout !== "nuclear")) continue;
    const t = "t:" + trees++;
    blockOf.set(c.id, t);
    const queue = [c.id];
    while (queue.length) {
      const at = queue.shift()!;
      for (const n of near.get(at) ?? []) {
        if (blockOf.has(n)) continue;
        blockOf.set(n, t);
        queue.push(n);
      }
    }
  }
  const loose = cards
    .filter((c) => !blockOf.has(c.id))
    .sort((a, b) => (a.born ?? Infinity) - (b.born ?? Infinity) || a.x - b.x);

  // Each block laid out as Standard on its own.
  const members = new Map<string, ShuffleCard[]>();
  for (const c of cards) {
    const b = blockOf.get(c.id);
    if (b) (members.get(b) ?? members.set(b, []).get(b)!).push(c);
  }
  const blocks = new Map<string, Block>();
  for (const [name, list] of members) {
    const ids = new Set(list.map((c) => c.id));
    const inside = lines.filter((l) => ids.has(l.parent_id) && ids.has(l.child_id));
    const cells = gridLayout(list, inside, size.years, S, earliest);
    const cs = [...cells.values()];
    const left = Math.min(...cs.map((p) => p.c));
    const top = Math.min(...cs.map((p) => p.r));
    const w = Math.max(...cs.map((p) => p.c)) - left + S;
    const h = Math.max(...cs.map((p) => p.r)) - top + 1;
    // Scattered keeps true rows; the packed layouts start each block at 0.
    const rel = new Map<string, Cell>();
    for (const [id, p] of cells) rel.set(id, { c: p.c - left, r: p.r - (layout === "scattered" ? 0 : top) });
    blocks.set(name, { ids: [...ids], cells: rel, w, h, c: 0, r: layout === "scattered" ? top : 0 });
  }
  // Lines running between two blocks.
  const links = new Map<string, number>();
  const linkKey = (a: string, b: string) => (a < b ? a + "|" + b : b + "|" + a);
  for (const l of lines) {
    const a = blockOf.get(l.parent_id);
    const b = blockOf.get(l.child_id);
    if (a && b && a !== b) links.set(linkKey(a, b), (links.get(linkKey(a, b)) ?? 0) + 1);
  }
  const linksBetween = (a: string, b: string) => links.get(linkKey(a, b)) ?? 0;
  const bigFirst = (a: string, b: string) => blocks.get(b)!.ids.length - blocks.get(a)!.ids.length;

  if (layout === "scattered") {
    // One band, like Standard, in group order, with wide gaps.
    const meanX = (b: string) => {
      const ids = blocks.get(b)!.ids;
      return ids.reduce((n, id) => n + byId.get(id)!.x, 0) / ids.length;
    };
    const tag = (b: string, k: "family" | "lineage" | "dynasty") => {
      const count = new Map<string, number>();
      for (const id of blocks.get(b)!.ids) {
        const v = byId.get(id)![k].trim().toLowerCase();
        if (v) count.set(v, (count.get(v) ?? 0) + 1);
      }
      return [...count].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "";
    };
    const names = [...blocks.keys()];
    const groupX = (k: "family" | "lineage" | "dynasty") => {
      const m = new Map<string, number>();
      for (const b of names) {
        const t = tag(b, k);
        if (t) m.set(t, Math.min(m.get(t) ?? Infinity, meanX(b)));
      }
      return (b: string) => {
        const t = tag(b, k);
        return t ? m.get(t)! : meanX(b);
      };
    };
    const dynX = groupX("dynasty");
    const linX = groupX("lineage");
    const famX = groupX("family");
    // Group blocks first, then whole trees with no group.
    const tree = (b: string) => (b.startsWith("g:") ? 0 : 1);
    names.sort((a, b) => tree(a) - tree(b) || dynX(a) - dynX(b) || linX(a) - linX(b) || famX(a) - famX(b) || meanX(a) - meanX(b));
    let at = 0;
    for (const b of names) {
      blocks.get(b)!.c = at;
      at += blocks.get(b)!.w + SCATTER_GAP;
    }
  } else if (layout === "nuclear") {
    ring([...blocks.keys()].sort(bigFirst));
  } else {
    // Group blocks packed round the middle; the rest in their own cluster to
    // the right.
    const groups = [...blocks.keys()].filter((b) => b.startsWith("g:"));
    const rest = [...blocks.keys()].filter((b) => !b.startsWith("g:"));
    pack(groups);
    pack(rest);
    if (groups.length && rest.length) {
      const main = bounds(groups);
      const side = bounds(rest);
      const dc = main.right + CLUSTER_GAP - side.left;
      const dr = Math.round((main.top + main.bottom) / 2 - (side.top + side.bottom) / 2);
      for (const b of rest) {
        blocks.get(b)!.c += dc;
        blocks.get(b)!.r += dr;
      }
    }
  }

  // Everything to grid places, then the loose Cards in a row to the right.
  const at = new Map<string, Cell>();
  for (const b of blocks.values()) for (const [id, p] of b.cells) at.set(id, { c: b.c + p.c, r: b.r + p.r });
  if (loose.length) {
    const all = [...blocks.keys()];
    const box = all.length ? bounds(all) : { left: 0, right: 0, top: 0, bottom: 0 };
    let c = all.length ? box.right + CLUSTER_GAP : 0;
    for (const card of loose) {
      at.set(card.id, { c, r: box.top });
      c += S;
    }
  }
  const placed = toCanvas(cards, at, size);
  if (layout === "nuclear" && centre) {
    // The middle tree's middle goes on the centre (a whole number of columns
    // and rows, so Cards stay on the grid).
    const middle = [...blocks.keys()].sort(bigFirst)[0];
    const ids = blocks.get(middle)!.ids;
    const xs = ids.map((id) => placed[id].x);
    const ys = ids.map((id) => placed[id].y);
    const mx = (Math.min(...xs) + Math.max(...xs) + CARD_W) / 2;
    const my = (Math.min(...ys) + Math.max(...ys) + CARD_H) / 2;
    const dx = Math.round((centre.x - mx) / size.col) * size.col;
    const dy = Math.round((centre.y - my) / size.row) * size.row;
    for (const id in placed) placed[id] = { x: placed[id].x + dx, y: placed[id].y + dy };
  }
  return placed;

  // ---- Helpers for placing blocks ----
  function bounds(names: string[]) {
    const bs = names.map((n) => blocks.get(n)!);
    return {
      left: Math.min(...bs.map((b) => b.c)),
      right: Math.max(...bs.map((b) => b.c + b.w)),
      top: Math.min(...bs.map((b) => b.r)),
      bottom: Math.max(...bs.map((b) => b.r + b.h)),
    };
  }
  // Whether a block at (c, r) would sit on (or too close to) a placed one.
  function clashes(b: Block, c: number, r: number, placed: Block[]) {
    return placed.some(
      (p) =>
        c < p.c + p.w + PACK_GAP.cols &&
        p.c < c + b.w + PACK_GAP.cols &&
        r < p.r + p.h + PACK_GAP.rows &&
        p.r < r + b.h + PACK_GAP.rows
    );
  }
  // Distance in canvas pixels between two block middles.
  function apart(c1: number, r1: number, c2: number, r2: number) {
    return Math.hypot((c1 - c2) * size.col, (r1 - r2) * size.row);
  }
  // Packs blocks tight round the first (biggest) one: each next block is the
  // one with most lines to those already placed, put in the free spot that
  // keeps it nearest the middle and its linked blocks.
  function pack(names: string[]) {
    if (!names.length) return;
    const todo = [...names].sort(bigFirst);
    const done: string[] = [];
    const placed: Block[] = [];
    const firstName = todo.shift()!;
    const first = blocks.get(firstName)!;
    first.c = 0;
    first.r = 0;
    done.push(firstName);
    placed.push(first);
    const mid = { c: first.w / 2, r: first.h / 2 };
    while (todo.length) {
      todo.sort((a, b) => done.reduce((n, d) => n + linksBetween(b, d) - linksBetween(a, d), 0) || bigFirst(a, b));
      const name = todo.shift()!;
      const b = blocks.get(name)!;
      const spots: Cell[] = [];
      for (const p of placed) {
        const cs = [p.c, p.c + p.w - b.w, Math.round(p.c + (p.w - b.w) / 2)];
        const rs = [p.r, p.r + p.h - b.h, Math.round(p.r + (p.h - b.h) / 2)];
        for (const c of cs) {
          spots.push({ c, r: p.r - b.h - PACK_GAP.rows });
          spots.push({ c, r: p.r + p.h + PACK_GAP.rows });
        }
        for (const r of rs) {
          spots.push({ c: p.c - b.w - PACK_GAP.cols, r });
          spots.push({ c: p.c + p.w + PACK_GAP.cols, r });
        }
      }
      let best: Cell | null = null;
      let bestScore = Infinity;
      for (const s of spots) {
        if (clashes(b, s.c, s.r, placed)) continue;
        const bc = s.c + b.w / 2;
        const br = s.r + b.h / 2;
        let score = apart(bc, br, mid.c, mid.r);
        for (const d of done) {
          const n = linksBetween(name, d);
          if (!n) continue;
          const o = blocks.get(d)!;
          score += Math.min(n, 3) * apart(bc, br, o.c + o.w / 2, o.r + o.h / 2);
        }
        if (score < bestScore) {
          bestScore = score;
          best = s;
        }
      }
      // (There's always a free spot outside the others, but just in case.)
      if (!best) best = { c: bounds(done).right + PACK_GAP.cols, r: 0 };
      b.c = best.c;
      b.r = best.r;
      done.push(name);
      placed.push(b);
    }
  }
  // The first block in the middle; the rest spaced round it, each pushed out
  // along its own direction until it's clear of those already placed.
  function ring(names: string[]) {
    if (!names.length) return;
    const centre = blocks.get(names[0])!;
    centre.c = 0;
    centre.r = 0;
    const placed = [centre];
    const mx = (centre.w / 2) * size.col;
    const my = (centre.h / 2) * size.row;
    const others = names.slice(1);
    others.forEach((name, i) => {
      const b = blocks.get(name)!;
      const angle = (i / others.length) * Math.PI * 2;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      for (let t = 0; ; t += size.col) {
        const c = Math.round((mx + dx * t) / size.col - b.w / 2);
        const r = Math.round((my + dy * t) / size.row - b.h / 2);
        if (!clashes(b, c, r, placed)) {
          b.c = c;
          b.r = r;
          break;
        }
      }
      placed.push(b);
    });
  }
}

// After a layout with locked Cards (which stay where they are), any other Card
// that landed on one - or on another Card - moves to the nearest empty place on
// the grid, same row first. "to" is changed in place.
export function clearLocked(to: Record<string, Spot>, locked: Set<string>, col: number, row: number) {
  const GAP = 20;
  const boxes: Spot[] = [];
  const hits = (p: Spot) =>
    boxes.some((b) => Math.abs(b.x - p.x) < CARD_W + GAP && Math.abs(b.y - p.y) < CARD_H + GAP);
  for (const id of locked) if (to[id]) boxes.push(to[id]);
  const others = Object.keys(to)
    .filter((id) => !locked.has(id))
    .sort((a, b) => to[a].y - to[b].y || to[a].x - to[b].x);
  for (const id of others) {
    let at = to[id];
    if (hits(at)) {
      // Nearest free grid place, searching outward (rows count more than
      // columns, so it keeps its generation where it can).
      let best: Spot | null = null;
      let bestCost = Infinity;
      for (let dr = 0; dr <= 12; dr++) {
        for (let dc = 0; dc <= 120; dc++) {
          for (const sr of dr ? [1, -1] : [1]) {
            for (const sc of dc ? [1, -1] : [1]) {
              const p = { x: at.x + sc * dc * col, y: at.y + sr * dr * row };
              const cost = dc * col + dr * row * 2;
              if (cost < bestCost && !hits(p)) {
                best = p;
                bestCost = cost;
              }
            }
          }
        }
        if (best && dr * row * 2 > bestCost) break;
      }
      if (best) at = best;
    }
    to[id] = at;
    boxes.push(at);
  }
}