import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { edgePush } from "./edgeScroll";
import { type Calendar, compareDates, type DateParts, DateEntry, daysOfYear, readCalendar, realAges, slotOf } from "./Calendars";
import { ANCESTORS, PARTNERS, SAME, SIBLINGS, counterpartOf } from "./relations";
import { CARD_COLOURS, folded, Marked, spans, tint } from "./Timelines";
import { LAYOUTS, clearLocked, shuffleLayout, type ShuffleLayout, type ShuffleLevel } from "./shuffle";
import {
  CARD_COLUMNS,
  FOLLOWS,
  type Follow,
  GRID_COL,
  GRID_ROW,
  gridOn,
  layoutOn,
  LINE_COLUMNS,
  lifeOf,
  lockedOn,
  originOn,
  ownOf,
  shownCard,
  yearsOn,
} from "./bloodlineData";
import "./Bloodlines.css";

// A Project's Bloodlines. "view" is where you were: the scroll and zoom, as JSON.
export type BloodlineRow = {
  id: string;
  project_id: string;
  name: string;
  view: string | null;
};

// A Card on a Bloodline: its own snapshot of a Character. x and y are its top
// left corner on the canvas, at full size.
export type CardRow = {
  id: string;
  project_id: string;
  bloodline_id: string;
  name: string;
  born: string;
  died: string;
  summary: string;
  x: number;
  y: number;
  deleted_at: string | null;
  // The Character article it's linked to, if any.
  article_id: string | null;
  // While linked: which of its details (FOLLOWS) were changed on the Card,
  // as a JSON list. The rest show the article's.
  own: string | null;
  // While linked: 1 shows the article's main picture.
  picture: number;
  // The Card's colour (a name from CARD_COLOURS, as on Timelines); null is plain.
  colour: string | null;
};

export type CardChange = Partial<
  Pick<CardRow, "name" | "born" | "died" | "summary" | "x" | "y" | "article_id" | "own" | "picture" | "colour">
>;


// A family line between two Cards on one Bloodline: what the parent is to the child.
export type LineRow = {
  id: string;
  project_id: string;
  bloodline_id: string;
  parent_id: string;
  child_id: string;
  relationship: string;
  // The ring it was drawn from and the side it was dropped on. Used only for a
  // typed ("Other...") relationship.
  from_end: End | null;
  to_end: End | null;
};

// Where a line meets a Card.
export type End = "top" | "bottom" | "left" | "right";
const ENDS: End[] = ["top", "bottom", "left", "right"];

// The older side of each pair (as on an article's Family field), siblings and
// partners. A line is labelled with its parent end's word.
const RELATIONS = ANCESTORS;
const SIDEWAYS = SAME;
const RELATION_MAX = 40;

// What the parent end is ("word") and what the child end is ("back").
export type Words = { word: string; back: string };

// "A is the [parent] of B.", with the relationship to pick; "Other..." asks for
// a word for each ("A is the [mentor] of B, and B is the [apprentice] of A.").
// Names are shown in bold unless "plain".
function RelationPicker({
  value,
  a,
  b,
  plain,
  onChange,
  onTyping,
}: {
  value: string;
  a: string;
  b: string;
  plain?: "a" | "b";
  onChange: (word: string, back: string) => void;
  // Whether the two boxes are open, so a box can wait before linking.
  onTyping?: (typing: boolean) => void;
}) {
  const [typing, setTypingNow] = useState<Words | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);
  const setTyping = (next: Words | null) => {
    setTypingNow(next);
    onTyping?.(next !== null);
  };
  const nameA = plain === "a" ? a : <strong>{a}</strong>;
  const nameB = plain === "b" ? b : <strong>{b}</strong>;
  // "this Character" starts the second sentence.
  const lowA = plain === "a" ? a.charAt(0).toLowerCase() + a.slice(1) : nameA;
  if (typing !== null) {
    const ready = !!typing.word.trim() && !!typing.back.trim();
    const save = () => {
      onChange(typing.word.trim(), typing.back.trim());
      setTyping(null);
    };
    const keys = (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setTyping(null);
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (ready) save();
      else if (!typing.word.trim()) first.current?.focus();
      else second.current?.focus();
    };
    return (
      <span
        className="bl-own-pair"
        title="Enter to save, Esc to cancel"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node) && ready) save();
        }}
      >
        <span>
          {nameA} is the{" "}
          <input
            ref={first}
            className="bl-relation"
            aria-label={`What ${a} is`}
            placeholder="type a word"
            autoFocus
            maxLength={RELATION_MAX}
            value={typing.word}
            onChange={(e) => setTypingNow({ ...typing, word: e.target.value })}
            onKeyDown={keys}
          />{" "}
          of {nameB},
        </span>
        <span>
          and {plain === "b" ? b : nameB} is the{" "}
          <input
            ref={second}
            className="bl-relation"
            aria-label={`What ${b} is`}
            placeholder="type a word"
            maxLength={RELATION_MAX}
            value={typing.back}
            onChange={(e) => setTypingNow({ ...typing, back: e.target.value })}
            onKeyDown={keys}
          />{" "}
          of {lowA}.
        </span>
      </span>
    );
  }
  const known = [...RELATIONS, ...SIDEWAYS].includes(value);
  const group = (label: string, list: string[]) => (
    <optgroup label={label}>
      {list.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </optgroup>
  );
  return (
    <span>
      {nameA} is the{" "}
      <select
        className="bl-relation"
        aria-label="Relationship"
        value={value}
        onChange={(e) => {
          const word = e.target.value;
          if (word && word === value) return;
          if (word) onChange(word, counterpartOf(word)!);
          else setTyping({ word: "", back: "" });
        }}
      >
        {group("Parents", RELATIONS)}
        {group("Siblings", SIBLINGS)}
        {group("Partners", PARTNERS)}
        {!known && <option value={value}>{value}</option>}
        <option value="">Other...</option>
      </select>{" "}
      of {nameB}
    </span>
  );
}

// The box after dragging from one Card to another.
function NewLine({
  parent,
  child,
  start,
  onSwap,
  onLink,
  onCancel,
}: {
  parent: string;
  child: string;
  // What the articles already say, if anything.
  start: Words;
  onSwap: () => void;
  onLink: (relationship: string, back: string) => void;
  onCancel: () => void;
}) {
  const [relation, setRelation] = useState(start);
  // Link waits while the two "Other..." boxes are open.
  const [typing, setTyping] = useState(false);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  return (
    <dialog className="bl-new-line" ref={showAsModal} onClose={onCancel}>
      <p>
        <RelationPicker
          value={relation.word}
          a={parent}
          b={child}
          onTyping={setTyping}
          onChange={(word, back) => setRelation({ word, back })}
        />
        {!typing && "."}
      </p>
      <div className="choices">
        <button onClick={onSwap} title="Make the other one the parent">
          Swap
        </button>
        <button onClick={onCancel}>Cancel</button>
        <button
          autoFocus
          disabled={typing}
          title={typing ? "Type both words first" : undefined}
          onClick={() => onLink(relation.word, relation.back)}
        >
          Link
        </button>
      </div>
    </dialog>
  );
}

// An open Card's family lines, as sentences with the relationship to change.
function FamilyList({
  card,
  lines,
  nameOf,
  onChange,
  onRemove,
}: {
  card: string;
  lines: LineRow[];
  nameOf: (id: string) => string;
  onChange: (id: string, relationship: string, back: string) => void;
  onRemove: (id: string) => void;
}) {
  const mine = lines.filter((l) => l.parent_id === card || l.child_id === card);
  if (!mine.length) return null;
  const parents = mine.filter((l) => l.child_id === card);
  const children = mine.filter((l) => l.parent_id === card);
  return (
    <div className="bl-family">
      <span>Relationships</span>
      <ul>
        {[...parents, ...children].map((l) => (
          <li key={l.id}>
            {l.child_id === card ? (
              <RelationPicker
                value={l.relationship}
                a={nameOf(l.parent_id)}
                b="this Character"
                plain="b"
                onChange={(v, back) => onChange(l.id, v, back)}
              />
            ) : (
              <RelationPicker
                value={l.relationship}
                a="This Character"
                b={nameOf(l.child_id)}
                plain="a"
                onChange={(v, back) => onChange(l.id, v, back)}
              />
            )}
            <button
              className="remove"
              aria-label="Remove this line"
              title="Remove this line"
              onClick={() => onRemove(l.id)}
            >
              {"×"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type Spot = { x: number; y: number };
// How tall each Card shows (zoomed out, Cards shrink to fit their name),
// by its place. Set as the canvas draws; full height until then.
let tallAt = new Map<string, number>();
const placeKey = (c: Spot) => `${Math.round(c.x)},${Math.round(c.y)}`;
function tallOf(c: Spot) {
  return tallAt.get(placeKey(c)) ?? CARD_TALL;
}
// A shrunk Card sits in the middle of its full-height place.
function topOf(c: Spot) {
  return c.y + (CARD_TALL - tallOf(c)) / 2;
}
function endPoint(c: Spot, end: End): Spot {
  const top = topOf(c);
  const tall = tallOf(c);
  if (end === "top") return { x: c.x + CARD_PX / 2, y: top };
  if (end === "bottom") return { x: c.x + CARD_PX / 2, y: top + tall };
  if (end === "left") return { x: c.x, y: top + tall / 2 };
  return { x: c.x + CARD_PX, y: top + tall / 2 };
}

// The shrunk height of Cards without a picture (CARD_TALL when not shrunk).
let tallNow: number | null = null;

// ---- Keeping lines off Cards ----
// Where Cards are (as shown), so lines can go around them. Set as the canvas draws.
let cardBoxes: { x: number; y: number; w: number; h: number; at: Spot }[] = [];
// How far beside a Card a line goes round it, and how far below (partners)
// or above (siblings) a row a line between two Cards with others in between runs.
const AROUND = 15;
const UNDER = 25;
// Below a parent, a line going round a Card in the way turns across this far down.
const DETOUR = 40;
// Does a straight, level or upright piece of line cross a Card other than these?
function hitsCard(a: Spot, b: Spot, skip: Spot[]) {
  const lo = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
  const hi = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };
  return cardBoxes.some(
    (r) =>
      !skip.some((s) => Math.abs(s.x - r.at.x) < 0.5 && Math.abs(s.y - r.at.y) < 0.5) &&
      hi.x > r.x + 1 && lo.x < r.x + r.w - 1 && hi.y > r.y + 1 && lo.y < r.y + r.h - 1
  );
}
function pathHits(pts: Spot[], skip: Spot[]) {
  for (let i = 0; i + 1 < pts.length; i++) if (hitsCard(pts[i], pts[i + 1], skip)) return true;
  return false;
}
// A line down from (x1, y1) that turns across at "turn" towards x2: if its way
// down runs through a Card, it steps aside first, into the nearest clear gap.
function downPts(x1: number, y1: number, turn: number, x2: number, y2: number, skip: Spot[]): Spot[] {
  const plain = [{ x: x1, y: y1 }, { x: x1, y: turn }, { x: x2, y: turn }, { x: x2, y: y2 }];
  if (!hitsCard(plain[0], plain[1], skip)) return plain;
  const step = Math.min(y1 + DETOUR, (y1 + turn) / 2);
  const xs = [x2, ...cardBoxes.flatMap((r) => [r.x - AROUND, r.x + r.w + AROUND])];
  let best: number | null = null;
  for (const x of xs) {
    if (hitsCard({ x: x1, y: step }, { x, y: step }, skip) || hitsCard({ x, y: step }, { x, y: turn }, skip)) continue;
    if (best === null || Math.abs(x - x1) + Math.abs(x - x2) < Math.abs(best - x1) + Math.abs(best - x2)) best = x;
  }
  if (best === null) return plain;
  return [{ x: x1, y: y1 }, { x: x1, y: step }, { x: best, y: step }, { x: best, y: turn }, { x: x2, y: turn }, { x: x2, y: y2 }];
}
const ptsD = (pts: Spot[]) => `M ${pts[0].x} ${pts[0].y} ` + pts.slice(1).map((q) => `L ${q.x} ${q.y}`).join(" ");
// Which way out of a Card each end points.
const OUT: Record<End, Spot> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

// The side of a Card nearest a point.
function nearestEnd(c: Spot, at: Spot): End {
  let best: End = "top";
  let far = Infinity;
  for (const end of ENDS) {
    const p = endPoint(c, end);
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d < far) {
      far = d;
      best = end;
    }
  }
  return best;
}

// Where any line runs, by its relationship.
function routeOf(l: LineRow, p: Spot, c: Spot) {
  if (SIDEWAYS.includes(l.relationship)) return sidePath(p, c, PARTNERS.includes(l.relationship));
  if (RELATIONS.includes(l.relationship) || !l.from_end || !l.to_end) return linePath(p, c);
  return freePath(p, l.from_end, c, l.to_end);
}

// Siblings and partners: from the facing sides, across.
// Partners: if other Cards are in the way, the line runs round under them
// (siblings: over them). "hang" is where a pair's children drop from.
function sidePath(a: Spot, b: Spot, under = true) {
  const right = b.x >= a.x;
  const s = endPoint(a, right ? "right" : "left");
  const t = endPoint(b, right ? "left" : "right");
  const mid = (s.x + t.x) / 2;
  if ((right && t.x > s.x + 10) || (!right && t.x < s.x - 10)) {
    const pts: Spot[] = [s, { x: mid, y: s.y }, { x: mid, y: t.y }, t];
    if (pathHits(pts, [a, b])) {
      const way = right ? 1 : -1;
      const y = under
        ? Math.max(topOf(a) + tallOf(a), topOf(b) + tallOf(b)) + UNDER
        : Math.min(topOf(a), topOf(b)) - UNDER;
      const round: Spot[] = [s, { x: s.x + way * AROUND, y: s.y }, { x: s.x + way * AROUND, y }, { x: t.x - way * AROUND, y }, { x: t.x - way * AROUND, y: t.y }, t];
      const at = { x: mid, y };
      return { d: ptsD(round), label: at, pts: round as Spot[] | undefined, hang: at };
    }
    return {
      d: `M ${s.x} ${s.y} H ${mid} V ${t.y} H ${t.x}`,
      label: { x: mid, y: (s.y + t.y) / 2 },
      pts: pts as Spot[] | undefined,
      hang: { x: mid, y: Math.max(s.y, t.y) },
    };
  }
  // Overlapping sideways: a plain curve.
  const bend = right ? 60 : -60;
  return {
    d: `M ${s.x} ${s.y} C ${s.x + bend} ${s.y}, ${t.x - bend} ${t.y}, ${t.x} ${t.y}`,
    label: { x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 },
    pts: undefined as Spot[] | undefined,
    hang: { x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 },
  };
}

// A typed relationship: between the rings the user chose, curving out of each.
function freePath(a: Spot, from: End, b: Spot, to: End) {
  const s = endPoint(a, from);
  const t = endPoint(b, to);
  const bend = Math.max(40, Math.hypot(t.x - s.x, t.y - s.y) / 3);
  const c1 = { x: s.x + OUT[from].x * bend, y: s.y + OUT[from].y * bend };
  const c2 = { x: t.x + OUT[to].x * bend, y: t.y + OUT[to].y * bend };
  return {
    d: `M ${s.x} ${s.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${t.x} ${t.y}`,
    label: { x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 },
    pts: undefined as Spot[] | undefined,
  };
}

// Where a line down to a child turns across: in the gap just above the
// child's row (half the gap between grid rows), so it never runs through a
// row of Cards in between.
function turnAbove(from: number, to: number) {
  return to - Math.min((GRID_ROW - CARD_TALL) / 2 + (CARD_TALL - (tallNow ?? CARD_TALL)) / 2, (to - from) / 2);
}

// Parents and children: down from the parent's bottom, across, down to the child's top.
function linePath(p: { x: number; y: number }, c: { x: number; y: number }) {
  const { x: x1, y: y1 } = endPoint(p, "bottom");
  const { x: x2, y: y2 } = endPoint(c, "top");
  if (y2 > y1 + 10) {
    const mid = turnAbove(y1, y2);
    const pts = downPts(x1, y1, mid, x2, y2, [p, c]);
    return {
      d: ptsD(pts),
      // The word sits on the last run across, the one into the child.
      label: { x: (pts[pts.length - 3].x + x2) / 2, y: mid },
      pts: pts as Spot[] | undefined,
    };
  }
  // The child sits level with or above its parent: a plain curve.
  const bend = Math.max(40, (y1 - y2) / 2 + 40);
  return {
    d: `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`,
    label: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
    pts: undefined as Spot[] | undefined,
  };
}

// Children hang from the pair: when a child's two parents are partners (a
// partner line joins them) and both are the same kind of parent, both their
// lines come down from the middle of the partner line. Returns where each such
// line starts, by line ID, with the stretch from its own parent along the
// partner line (drawn so a picked line shows whose it is) and the other
// parent's line.
type Hang = { at: Spot; lead: string; leadPts?: Spot[]; pair: string; twin: string };
function hangPoints(lines: LineRow[], placeOf: (id: string) => Spot | null) {
  const pairs = new Map<string, Spot>();
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const l of lines) {
    if (!PARTNERS.includes(l.relationship)) continue;
    const a = placeOf(l.parent_id);
    const b = placeOf(l.child_id);
    if (!a || !b) continue;
    // Partners on different rows: the drop starts where the partner line
    // turns towards the lower one, so it never doubles back up.
    pairs.set(key(l.parent_id, l.child_id), sidePath(a, b).hang);
  }
  const starts = new Map<string, Hang>();
  if (pairs.size === 0) return starts;
  const lead = (from: string, to: string, at: Spot) => {
    const a = placeOf(from)!;
    const b = placeOf(to)!;
    const s = endPoint(a, b.x >= a.x ? "right" : "left");
    const pts = sidePath(a, b).pts;
    // Along the partner line from this parent's side to where the drop starts.
    const leadPts = pts ? [...pts.slice(0, pts.length / 2), at] : undefined;
    return leadPts ? { lead: ptsD(leadPts), leadPts } : { lead: `M ${s.x} ${s.y} L ${at.x} ${at.y}` };
  };
  const byChild = new Map<string, LineRow[]>();
  for (const l of lines) {
    if (!RELATIONS.includes(l.relationship)) continue;
    byChild.set(l.child_id, [...(byChild.get(l.child_id) ?? []), l]);
  }
  for (const own of byChild.values()) {
    for (let i = 0; i < own.length; i++) {
      if (starts.has(own[i].id)) continue;
      for (let j = i + 1; j < own.length; j++) {
        if (starts.has(own[j].id) || own[i].relationship !== own[j].relationship) continue;
        const mid = pairs.get(key(own[i].parent_id, own[j].parent_id));
        if (!mid) continue;
        const [a, b] = [own[i], own[j]];
        const pair = key(a.parent_id, b.parent_id);
        starts.set(a.id, { at: mid, ...lead(a.parent_id, b.parent_id, mid), pair, twin: b.id });
        starts.set(b.id, { at: mid, ...lead(b.parent_id, a.parent_id, mid), pair, twin: a.id });
        break;
      }
    }
  }
  return starts;
}

// From the middle of a partner line down to the child's top.
function hangPath(s: Spot, c: Spot) {
  const { x: x2, y: y2 } = endPoint(c, "top");
  if (y2 > s.y + 10) {
    const turn = turnAbove(s.y, y2);
    const pts = downPts(s.x, s.y, turn, x2, y2, [c]);
    return {
      d: ptsD(pts),
      label: { x: (pts[pts.length - 3].x + x2) / 2, y: turn },
      pts: pts as Spot[] | undefined,
    };
  }
  const bend = Math.max(40, (s.y - y2) / 2 + 40);
  return {
    d: `M ${s.x} ${s.y} C ${s.x} ${s.y + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`,
    label: { x: (s.x + x2) / 2, y: (s.y + y2) / 2 },
    pts: undefined as Spot[] | undefined,
  };
}

// ---- Tidy lines: lanes and hops ----
// Lines that would run on top of each other each get their own lane, this
// many pixels apart on screen; where two lines cross, the one running across
// hops over the other with a bump this size (on screen). Both stay the same
// size on screen at any zoom, up to the most they may take on the canvas.
const LANE_PX = 10;
const LANE_MAX = 24;
const HOP_PX = 5;
const HOP_MAX = 12;
// Line colours: dark for blood and partners, blue for other ties, red for creations.
const BLOOD = ["parent", "sibling", "half-sibling", ...PARTNERS];
function kindOf(word: string) {
  if (BLOOD.includes(word)) return "";
  if (word === "creator" || word === "creation") return "made";
  return "tie";
}
// The gold ring where partners meet: its size on screen (radius, pixels).
const RING_PX = 5;

// A line made of straight runs: its corner points, which may be moved into
// lanes, and its "bundle": lines in one bundle (the drops from one parent or
// pair) share their runs on purpose, so they stay together.
type Run = { pts: Spot[]; bundle: string; kind?: string };

// Leaves only real corners: no repeated points, no corners in a straight run.
function corners(pts: Spot[]) {
  const out: Spot[] = [];
  for (const p of pts) {
    const q = { x: p.x, y: p.y };
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - q.x) < 0.01 && Math.abs(last.y - q.y) < 0.01) continue;
    const before = out[out.length - 2];
    if (
      last &&
      before &&
      ((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - q.x) < 0.01) ||
        (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - q.y) < 0.01))
    ) {
      out[out.length - 1] = q;
      continue;
    }
    out.push(q);
  }
  return out;
}

type Piece = { run: Run; i: number; at: number; lo: number; hi: number };
// Each straight piece of the runs, across ("h") or up and down ("v").
function piecesOf(runs: Run[], across: boolean) {
  const out: Piece[] = [];
  for (const run of runs) {
    for (let i = 0; i + 1 < run.pts.length; i++) {
      const a = run.pts[i];
      const b = run.pts[i + 1];
      const flat = Math.abs(a.y - b.y) < 0.01;
      if (flat !== across || (flat && Math.abs(a.x - b.x) < 0.01)) continue;
      out.push(
        across
          ? { run, i, at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) }
          : { run, i, at: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) }
      );
    }
  }
  return out;
}

// Spreads runs that lie on top of each other into side-by-side lanes: first
// the runs across, then the runs up and down. Changes the points in place.
function spreadLanes(runs: Run[], gap: number) {
  for (const across of [true, false]) {
    const byLine = new Map<number, Piece[]>();
    for (const p of piecesOf(runs, across)) {
      const k = Math.round(p.at);
      byLine.set(k, [...(byLine.get(k) ?? []), p]);
    }
    for (const pieces of byLine.values()) {
      // Each bundle's stretch along this line.
      const span = new Map<string, { lo: number; hi: number }>();
      for (const p of pieces) {
        const was = span.get(p.run.bundle);
        span.set(p.run.bundle, was ? { lo: Math.min(was.lo, p.lo), hi: Math.max(was.hi, p.hi) } : { lo: p.lo, hi: p.hi });
      }
      if (span.size < 2) continue;
      // Bundles that overlap (or only meet end to end, which would read as one
      // line), in groups; each gets the first free lane.
      const order = [...span.entries()].sort((a, b) => a[1].lo - b[1].lo || a[0].localeCompare(b[0]));
      const shift = new Map<string, number>();
      let group: [string, number][] = [];
      let lanes: number[] = [];
      let reach = -Infinity;
      const finish = () => {
        const count = lanes.length;
        for (const [b, lane] of group) shift.set(b, (lane - (count - 1) / 2) * gap);
        group = [];
        lanes = [];
      };
      for (const [b, { lo, hi }] of order) {
        if (lo > reach + gap) finish();
        let lane = lanes.findIndex((end) => end < lo - gap);
        if (lane < 0) {
          lane = lanes.length;
          lanes.push(hi);
        } else lanes[lane] = hi;
        group.push([b, lane]);
        reach = Math.max(reach, hi);
      }
      finish();
      for (const p of pieces) {
        const by = shift.get(p.run.bundle) ?? 0;
        if (!by) continue;
        const a = p.run.pts[p.i];
        const b = p.run.pts[p.i + 1];
        if (across) {
          a.y += by;
          b.y += by;
        } else {
          a.x += by;
          b.x += by;
        }
      }
    }
  }
}

// Where each run across is crossed by a run up and down from another bundle:
// by run, then piece, the x of each crossing.
function crossings(runs: Run[], hop: number) {
  const out = new Map<Run, Map<number, number[]>>();
  const flat = piecesOf(runs, true);
  const tall = piecesOf(runs, false);
  for (const h of flat) {
    for (const v of tall) {
      if (h.run.bundle === v.run.bundle) continue;
      // Lines of different colours are told apart without a hop.
      if ((h.run.kind ?? "") !== (v.run.kind ?? "")) continue;
      if (v.at <= h.lo + hop * 1.5 || v.at >= h.hi - hop * 1.5) continue;
      if (h.at <= v.lo + hop || h.at >= v.hi - hop) continue;
      const mine = out.get(h.run) ?? new Map<number, number[]>();
      out.set(h.run, mine);
      mine.set(h.i, [...(mine.get(h.i) ?? []), v.at]);
    }
  }
  return out;
}

// A run as an SVG path, hopping over the crossings (a small bump upwards).
function runPath(pts: Spot[], hops: Map<number, number[]> | undefined, r: number) {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const xs = hops?.get(i - 1);
    if (xs && xs.length) {
      const way = b.x > a.x ? 1 : -1;
      const sorted = [...new Set(xs.map((x) => Math.round(x * 100) / 100))].sort((p, q) => (p - q) * way);
      let last = -Infinity;
      for (const x of sorted) {
        // Crossings closer together than a bump share it.
        if ((x - last) * way < 2 * r + 1) continue;
        d += ` L ${x - way * r} ${a.y} A ${r} ${r} 0 0 ${way > 0 ? 1 : 0} ${x + way * r} ${a.y}`;
        last = x;
      }
    }
    d += ` L ${b.x} ${b.y}`;
  }
  return d;
}

// What a linked Card takes from its article.
export type Character = {
  id: string;
  title: string;
  type: string | null;
  deleted_at: string | null;
  // Every name it can be found by.
  names: string[];
  // Known as, else the heading.
  name: string;
  born: string;
  died: string;
  summary: string;
  // Its main picture (a Gallery image), if any.
  image: string | null;
  // The groups it belongs to: a Family sits in a Lineage, in a Dynasty.
  family: string;
  lineage: string;
  dynasty: string;
  // An Experimental Article whose dates are Born / Died: a person.
  person?: boolean;
};


// Picking a Character: matches for what's typed (people only), and a new
// Character article by that name.
type Choice = { key: string; label: string; hint: string; id: string | null };
function choicesFor(characters: Character[], typed: string, taken: Set<string>): Choice[] {
  const wanted = typed.trim().toLowerCase();
  if (!wanted) return [];
  const isExact = (a: Character) => a.names.some((n) => n.trim().toLowerCase() === wanted);
  const list: Choice[] = characters
    .filter(
      (a) =>
        !a.deleted_at &&
        a.person &&
        !taken.has(a.id) &&
        a.names.some((n) => n.trim().toLowerCase().includes(wanted))
    )
    .sort((x, y) => Number(isExact(y)) - Number(isExact(x)))
    .slice(0, 8)
    .map((a) => ({ key: a.id, label: a.title || "Untitled", hint: "", id: a.id }));
  if (!characters.some((a) => !a.deleted_at && isExact(a))) {
    list.push({ key: "new", label: `New article "${typed.trim()}"`, hint: "", id: null });
  }
  return list;
}

function ChoiceList({ choices, current, onPick }: { choices: Choice[]; current: number; onPick: (c: Choice) => void }) {
  if (!choices.length) return null;
  return (
    <div className="choose bl-choose">
      {choices.map((c, i) => (
        <button
          type="button"
          key={c.key}
          className={i === current ? "item selected" : "item"}
          data-article={c.id ?? undefined}
          onClick={() => onPick(c)}
        >
          {c.label} <small>{c.hint}</small>
        </button>
      ))}
    </div>
  );
}

// Up, Down and Enter in a box with a choice list under it.
function choiceKeys(
  e: React.KeyboardEvent,
  choices: Choice[],
  current: number,
  setChoice: (i: number) => void,
  onPick: (c: Choice) => void
) {
  if (!choices.length) return;
  // Nothing chosen yet: Enter does what it would anyway.
  if (e.key === "Enter") {
    if (current < 0) return;
    e.preventDefault();
    onPick(choices[current]);
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const by = e.key === "ArrowDown" ? 1 : -1;
    const from = current < 0 ? (by > 0 ? -1 : 0) : current;
    setChoice((from + by + choices.length) % choices.length);
  }
}

// Every Card is the same size, a playing card's shape (5 by 7), at full size.
const CARD_PX = 150;
const CARD_TALL = 210;
// A selected Card is drawn this much larger (as in Bloodlines.css).
const SELECTED_SCALE = 1.6;
const SUMMARY_MAX = 150;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 2;

// ---- Zooming out: change these numbers to try other settings ----
// Card names stay this size on screen (in pixels) however far you zoom out.
const NAME_PX = 12;
// Below these zooms, a Card drops its summary, then its dates, then its picture.
const DROP_SUMMARY = 0.8;
const DROP_DATES = 0.6;
const DROP_PICTURE = 0.5;
// Once the summary has gone, a Card without a picture shrinks to this height
// on screen (in pixels): enough for its name and dates.
const SHRUNK_PX = 56;
// Below these zooms, names go and Cards are shown by group, with the group's
// name over them: Family, then Lineage, then Dynasty. A Card with no Lineage
// stays with its Family, and so on.
const SHOW_FAMILIES = 0.35;
const SHOW_LINEAGES = 0.15;
const SHOW_DYNASTIES = 0.07;
// Group names stay this size on screen (in pixels).
const GROUP_PX = 16;
// "colour": each group's Cards take one colour. "block": each group becomes
// one coloured block, with its Cards hidden.
const GROUP_LOOK: "colour" | "block" = "colour";
// Space around a group's Cards in its block (canvas pixels).
const BLOCK_PAD = 30;

type Level = "family" | "lineage" | "dynasty";
const LEVELS: Level[] = ["family", "lineage", "dynasty"];
const LEVEL_NAMES: Record<Level, string> = { family: "Family", lineage: "Lineage", dynasty: "Dynasty" };
const LEVEL_PLURALS: Record<Level, string> = { family: "Families", lineage: "Lineages", dynasty: "Dynasties" };

// Which group size shows at this zoom, if any.
function levelAt(zoom: number): Level | null {
  if (zoom < SHOW_DYNASTIES) return "dynasty";
  if (zoom < SHOW_LINEAGES) return "lineage";
  if (zoom < SHOW_FAMILIES) return "family";
  return null;
}

// The group a Card is shown in at a level: its Lineage, say, or its Family if
// it has no Lineage. Plain Cards and Cards with none of these have no group.
function groupAt(ch: Character | undefined, level: Level): { level: Level; name: string } | null {
  if (!ch) return null;
  for (let i = LEVELS.indexOf(level); i >= 0; i--) {
    const name = ch[LEVELS[i]].trim();
    if (name) return { level: LEVELS[i], name };
  }
  return null;
}

// A group's colour, always the same for the same name.
function groupColour(level: Level, name: string) {
  let hash = 0;
  for (const ch of `${level}:${name.toLowerCase()}`) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const hue = Math.abs(hash) % 360;
  // Lighter edges and darker washes in dark mode, so they don't glare.
  return {
    edge: `light-dark(hsl(${hue} 55% 45%), hsl(${hue} 50% 58%))`,
    wash: `light-dark(hsl(${hue} 60% 60% / 0.55), hsl(${hue} 45% 38% / 0.55))`,
  };
}

// Where each group's name goes: the middle of its Cards, slid sideways apart
// where names would overlap (as Cards shuffle). Sizes are worked out from the
// text, in canvas pixels.
function spreadLabels(groups: Group[], zoom: number) {
  const em = GROUP_PX / zoom;
  const gap = em / 2;
  const boxes = groups.map((g) => ({
    key: g.key,
    x: (g.left + g.right) / 2,
    y: (g.top + g.bottom) / 2,
    half: (g.name.length * 0.62 + 1.2) * em / 2,
    tall: 1.6 * em,
  }));
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (Math.abs(a.y - b.y) >= (a.tall + b.tall) / 2) continue;
        const overlap = a.half + b.half + gap - Math.abs(a.x - b.x);
        if (overlap <= 0) continue;
        // Each slides half the way, away from the other (left one left).
        const dir = a.x < b.x || (a.x === b.x && i < j) ? -1 : 1;
        a.x += (dir * overlap) / 2;
        b.x -= (dir * overlap) / 2;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return new Map(boxes.map((b) => [b.key, { x: b.x, y: b.y }]));
}

export type Group = {
  key: string;
  level: Level;
  name: string;
  cards: string[];
  left: number;
  top: number;
  right: number;
  bottom: number;
};
// How far the mouse moves before a press becomes a drag.
const DRAG_PX = 4;

// ---- The grid: change these numbers to try other spacings ----
// Cards snap to columns this far apart (half a Card plus its gap, so a child
// can sit centred under two partners) and to one row per generation, this far
// apart (a Card's height plus room for lines). Auto-placed families use the
// same spacing.
const snapTo = (n: number, step: number) => Math.round(n / step) * step;

type View = { x: number; y: number; zoom: number };


function dateOf(c: Calendar | null, value: string): DateParts | null {
  if (!c || !value) return null;
  const slot = slotOf(c, value);
  return slot.kind === "date" ? slot.date : null;
}

// Birth dates as years from the calendar's start (days as fractions of a
// year), so Shuffle can put Cards born in the same years on the same row. Null
// for a Card with no date. An Age with no last year is as long as its latest
// birth.
function bornYears(c: Calendar | null, born: Map<string, string>): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const dates = new Map<string, DateParts>();
  for (const [id, value] of born) {
    const d = dateOf(c, value);
    if (d) dates.set(id, d);
    else out.set(id, null);
  }
  if (!c) return out;
  const ages = realAges(c);
  const offset = new Map<string, number>();
  let sum = 0;
  for (const a of ages) {
    offset.set(a.id, sum);
    const first = a.first ?? 1;
    let last = a.last;
    if (last == null) {
      const seen = [...dates.values()].filter((d) => d.age === a.id).map((d) => d.year);
      last = seen.length ? Math.max(...seen) : first;
    }
    sum += Math.max(1, last - first + 1);
  }
  for (const [id, d] of dates) {
    const a = ages.find((x) => x.id === d.age);
    const days = daysOfYear(c, d.year);
    const i = days.findIndex((x) => x.month === d.month && x.day === d.day && x.extra === d.extra && x.n === d.n);
    out.set(id, (a ? offset.get(a.id)! : 0) + d.year - (a?.first ?? 1) + Math.max(0, i) / Math.max(1, days.length));
  }
  return out;
}

// A little padlock: on a Card, or beside a group's name. Shows on hover, and
// stays showing while locked.
function LockButton({ locked, what, onToggle }: { locked: boolean; what: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={locked ? "bl-lock on" : "bl-lock"}
      title={locked ? `Locked: Shuffle won't move this ${what}. Click to unlock` : `Lock this ${what} so Shuffle leaves it where it is`}
      aria-pressed={locked}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      {/* Locked: a solid padlock on a gold disc. Unlocked: a bare open outline. */}
      <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {locked ? (
          <>
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            <rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" />
          </>
        ) : (
          <>
            <path d="M8 11V8a4 4 0 0 1 7.6-1.7" />
            <rect x="5" y="11" width="14" height="10" rx="2" />
          </>
        )}
      </svg>
    </button>
  );
}

// A place to go to with the finder: a named group, or a tree with no group.
type Stop = { key: string; name: string; ids: string[] };
// How long the view takes to slide to a place.
const SLIDE_MS = 600;
// How many Shuffles or hand moves Ctrl+Z can take back.
const UNDO_STEPS = 10;
// How long Cards take to glide to their shuffled places.
const GLIDE_MS = 450;

function readView(saved: string | null): View | null {
  if (!saved) return null;
  try {
    const v = JSON.parse(saved) as Partial<View>;
    if (typeof v.x !== "number" || typeof v.y !== "number" || typeof v.zoom !== "number") return null;
    return { x: v.x, y: v.y, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom)) };
  } catch {
    return null;
  }
}

// The fields shared by the New Card box and an open Card.
function CardFields({
  calendar,
  card,
  onChange,
  onPicking,
  autoFocus,
  owned,
  onRevert,
  nameBox,
}: {
  calendar: Calendar | null;
  card: Pick<CardRow, "name" | "born" | "died" | "summary">;
  onChange: (change: CardChange) => void;
  onPicking?: (open: boolean) => void;
  autoFocus?: boolean;
  // A linked Card's details changed on the Card, each with a way back.
  owned?: Follow[];
  onRevert?: (f: Follow) => void;
  // In place of the plain name box.
  nameBox?: React.ReactNode;
}) {
  const back = (f: Follow) =>
    owned?.includes(f) && onRevert ? (
      <button
        type="button"
        className="bl-revert"
        title="Show the article's again"
        onClick={() => onRevert(f)}
      >
        Use the article's
      </button>
    ) : null;
  const born = dateOf(calendar, card.born);
  const died = dateOf(calendar, card.died);
  const backwards = !!calendar && !!born && !!died && compareDates(calendar, died, born) < 0;
  // Drop-downs left open: one watch for both.
  const open = useRef({ born: false, died: false });
  const picking = (which: "born" | "died") => (o: boolean) => {
    open.current[which] = o;
    onPicking?.(open.current.born || open.current.died);
  };
  return (
    <>
      {nameBox ?? (
        <div className="bl-row">
          <input
            className="bl-title"
            aria-label="Name"
            placeholder="Name"
            autoFocus={autoFocus}
            value={card.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          {back("name")}
        </div>
      )}
      {/* Enter in a date box mustn't submit, nor a button here. */}
      <div
        className={owned ? "bl-dates backs" : "bl-dates"}
        onClickCapture={(e) => {
          if ((e.target as Element).closest("button")) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.target as Element).tagName === "INPUT") e.preventDefault();
        }}
      >
        <span>Born</span>
        <DateEntry
          cal={calendar}
          value={card.born}
          role="born"
          notBefore={null}
          notAfter={null}
          notes={[]}
          readOnly={false}
          onChange={(value) => onChange({ born: value })}
          onPicking={picking("born")}
        />
        {owned && <span className="bl-back">{back("born")}</span>}
        <span>Died</span>
        <DateEntry
          cal={calendar}
          value={card.died}
          role="died"
          notBefore={born}
          notAfter={null}
          notes={backwards ? ["Died before birth."] : []}
          readOnly={false}
          onChange={(value) => onChange({ died: value })}
          onPicking={picking("died")}
        />
        {owned && <span className="bl-back">{back("died")}</span>}
      </div>
      {!calendar && <p className="bl-hint">Dates need a calendar. Add one on the Calendars page.</p>}
      <label className="bl-summary">
        <span>
          Summary <small>(shown on the Card)</small> {back("summary")}
        </span>
        <textarea
          rows={3}
          maxLength={SUMMARY_MAX}
          value={card.summary}
          onChange={(e) => onChange({ summary: e.target.value })}
        />
        <small>
          {card.summary.length}/{SUMMARY_MAX}
        </small>
      </label>
    </>
  );
}

// How a new Card is linked: to an article, to a new one, or not at all.
export type NewLink = { article: string } | { create: string } | null;

function NewCard({
  calendar,
  characters,
  taken,
  onCreate,
  onCancel,
}: {
  calendar: Calendar | null;
  characters: Character[];
  // Articles already on this Bloodline.
  taken: Set<string>;
  onCreate: (card: Pick<CardRow, "name" | "born" | "died" | "summary">, link: NewLink) => void;
  onCancel: () => void;
}) {
  const [card, setCard] = useState({ name: "", born: "", died: "", summary: "" });
  const [picking, setPicking] = useState(false);
  const [link, setLink] = useState<NewLink>(null);
  // Nothing is chosen until you use the arrow keys, so Enter makes a plain Card.
  const [choice, setChoice] = useState(-1);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  const choices = link ? [] : choicesFor(characters, card.name, taken);
  const current = Math.min(choice, choices.length - 1);
  const linked = link && "article" in link ? characters.find((a) => a.id === link.article) : undefined;
  const pick = (c: Choice) => {
    setLink(c.id ? { article: c.id } : { create: card.name.trim() });
    setChoice(-1);
  };
  const ready = (!!link || !!card.name.trim()) && !picking;
  const nameBox = (
    <>
      <input
        className="bl-title"
        aria-label="Name"
        placeholder="Name, or a Character to link"
        autoFocus
        value={card.name}
        onChange={(e) => {
          setCard((c) => ({ ...c, name: e.target.value }));
          setChoice(-1);
        }}
        onKeyDown={(e) => {
          // Enter with nothing chosen makes the Card (the date buttons would
          // otherwise catch it).
          if (e.key === "Enter" && current < 0) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
            return;
          }
          choiceKeys(e, choices, current, setChoice, pick);
        }}
      />
      <ChoiceList choices={choices} current={current} onPick={pick} />
      {choices.length > 0 && (
        <p className="bl-hint bl-gap">Pick one to link the Card to an article, or press Create for a plain Card.</p>
      )}
    </>
  );
  return (
    <dialog className="bl-new" ref={showAsModal} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onCreate({ ...card, name: card.name.trim() }, link);
        }}
      >
        {link ? (
          <>
            <p className="bl-link">
              {linked ? (
                <>
                  Linked to <strong>{linked.title || "Untitled"}</strong>
                </>
              ) : (
                <>
                  A new Character article, <strong>{"create" in link ? link.create : ""}</strong>
                </>
              )}{" "}
              <button title="Link the Card to a different article, or make a new one" type="button" onClick={() => setLink(null)}>
                Change
              </button>
            </p>
            <p className="bl-hint">
              The Card shows the article's name, dates, summary and main picture. You can change them on the
              Card afterwards.
            </p>
          </>
        ) : (
          <CardFields
            calendar={calendar}
            card={card}
            nameBox={nameBox}
            onPicking={setPicking}
            onChange={(change) => setCard((c) => ({ ...c, ...change }))}
          />
        )}
        <div className="choices">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" disabled={!ready}>
            Create
          </button>
        </div>
      </form>
    </dialog>
  );
}

// A linked Card's article: open it, or unlink.
function LinkLine({ ch, onOpen, onUnlink }: { ch: Character | undefined; onOpen: (id: string) => void; onUnlink: () => void }) {
  return (
    <p className="bl-link">
      Article:{" "}
      {!ch ? (
        <em>gone</em>
      ) : ch.deleted_at ? (
        <>
          {ch.title || "Untitled"} <small>(in Trash)</small>
        </>
      ) : (
        <button className="jump" title="Open the article" onClick={() => onOpen(ch.id)}>
          {ch.title || "Untitled"}
        </button>
      )}{" "}
      <button title="The Card keeps what it shows now" onClick={onUnlink}>
        Unlink
      </button>
    </p>
  );
}

// A plain Card's way to link to an article.
function LinkPicker({
  characters,
  taken,
  onPick,
}: {
  characters: Character[];
  taken: Set<string>;
  onPick: (link: NewLink) => void;
}) {
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState(0);
  const choices = choicesFor(characters, query, taken);
  const current = Math.min(choice, choices.length - 1);
  const pick = (c: Choice) => {
    onPick(c.id ? { article: c.id } : { create: query.trim() });
    setQuery("");
    setChoice(0);
  };
  return (
    <div className="bl-linker">
      <input
        aria-label="Link to an article"
        placeholder="Link to an article: type a name"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setChoice(0);
        }}
        onKeyDown={(e) => {
          // Esc clears the box first; the Card closes on the next one.
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setQuery("");
          }
          choiceKeys(e, choices, current, setChoice, pick);
        }}
      />
      <ChoiceList choices={choices} current={current} onPick={pick} />
      {query.trim() && !choices.length && <small>Already on this Bloodline.</small>}
    </div>
  );
}

// ---- The canvas ----

// The search bar, as on Timelines: finds this Bloodline's Cards by name and
// summary, listed by birth date. Picking one shows it.
function CardSearch({
  calendar,
  cards,
  shown,
  input,
  onPick,
}: {
  calendar: Calendar | null;
  cards: CardRow[];
  shown: (card: CardRow) => { name: string; born: string; died: string; summary: string };
  input: React.RefObject<HTMLInputElement | null>;
  onPick: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const [showing, setShowing] = useState(false);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const words = folded(text).text.split(/\s+/).filter(Boolean);

  const found = useMemo(() => {
    if (!words.length) return [];
    const out: {
      card: CardRow;
      name: string;
      summary: string;
      life: string | null;
      date: DateParts | null;
      inName: [number, number][];
      inSummary: [number, number][];
    }[] = [];
    for (const card of cards) {
      const s = shown(card);
      const name = s.name || "Unnamed";
      if (!words.every((w) => folded(`${name}\n${s.summary}`).text.includes(w))) continue;
      const slot = calendar && s.born ? slotOf(calendar, s.born) : null;
      out.push({
        card,
        name,
        summary: s.summary,
        life: lifeOf(calendar, s),
        date: slot && slot.kind === "date" ? slot.date : null,
        inName: spans(name, words),
        inSummary: spans(s.summary, words),
      });
    }
    // Birth order; Cards with no birth date go last, by name.
    return out.sort((x, y) =>
      calendar && x.date && y.date
        ? compareDates(calendar, x.date, y.date)
        : x.date
          ? -1
          : y.date
            ? 1
            : x.name.localeCompare(y.name)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, calendar, words.join(" ")]);

  useEffect(() => setAt(0), [text]);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  function pick(i: number) {
    const f = found[i];
    if (!f) return;
    setShowing(false);
    onPick(f.card.id);
  }

  // A little of the summary around the first match.
  function snippet(summary: string, marks: [number, number][]) {
    const first = marks[0][0];
    const from = first > 30 ? summary.lastIndexOf(" ", first - 25) + 1 : 0;
    const cut = summary.slice(from).replace(/\s+/g, " ");
    return (
      <span className="bl-find-note">
        {from > 0 && "…"}
        <Marked text={cut} marks={spans(cut, words)} />
      </span>
    );
  }

  return (
    <span className="bl-find" role="search">
      <input
        ref={input}
        type="search"
        aria-label="Search Cards"
        placeholder="Search Cards (Ctrl+F)" title="Search Cards (Ctrl+F)"
        value={text}
        role="combobox"
        aria-expanded={showing && !!words.length}
        aria-controls="bl-find-list"
        onChange={(e) => {
          setText(e.target.value);
          setShowing(true);
        }}
        onFocus={() => setShowing(true)}
        onBlur={() => setShowing(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            setShowing(true);
            setAt((i) => Math.min(i + 1, Math.max(0, found.length - 1)));
          } else if (e.key === "ArrowUp") setAt((i) => Math.max(i - 1, 0));
          else if (e.key === "Enter") pick(at);
          else if (e.key === "Escape") {
            // First Esc closes the list (and clears the words); the next leaves the bar.
            if (showing && text) {
              setText("");
              setShowing(false);
            } else input.current?.blur();
          } else return;
          e.preventDefault();
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }}
      />
      {showing && words.length > 0 && (
        <ul className="bl-find-list" id="bl-find-list" role="listbox" ref={list}>
          {found.length === 0 && <li className="bl-find-none">No Cards match</li>}
          {found.map((f, i) => (
            <li
              key={f.card.id}
              role="option"
              aria-selected={i === at}
              className={i === at ? "chosen" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onPointerEnter={() => setAt(i)}
            >
              <span className="bl-find-title">
                <Marked text={f.name} marks={f.inName} />
              </span>
              {f.life && <span className="bl-find-date">{f.life}</span>}
              {f.inSummary.length > 0 && snippet(f.summary, f.inSummary)}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// A drag: the Card grabbed, and every Card moving with it (itself, or itself
// and its descendants), each from where it started.
type Drag = {
  id: string;
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  moved: boolean;
  group: Record<string, Spot>;
  // Where the view's top left was when the drag began (edge scrolling moves it).
  vx: number;
  vy: number;
  // Grabbed by a group's name (zoomed out): a click selects nothing.
  whole?: boolean;
};
// Where Cards are drawn mid-drag: the moving ones, and those shuffled aside.
type DragAt = { id: string; group: string[]; pos: Record<string, Spot> };

// A family: a Card, its partners, and everyone below them (with their
// partners too). Dragged by the top strip as one, and shuffled aside as one,
// so families don't mix.
function familyGroup(id: string, lines: LineRow[]) {
  const out = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const at = queue.shift()!;
    for (const l of lines) {
      let next: string | null = null;
      if (l.parent_id === at && RELATIONS.includes(l.relationship)) next = l.child_id;
      else if (PARTNERS.includes(l.relationship)) {
        if (l.parent_id === at) next = l.child_id;
        else if (l.child_id === at) next = l.parent_id;
      }
      if (next && !out.has(next)) {
        out.add(next);
        queue.push(next);
      }
    }
  }
  return out;
}

// Shuffling: a Card the moving ones would land on slides sideways, away from
// the moving group, and its whole family (familyGroup) slides with it, pushing
// any others they then land on in turn. Gives the new places of the Cards
// that had to move.
const SHUFFLE_GAP = 20;
// With the grid on (step > 0), they slide whole columns, so they stay on it.
function shuffled(cards: CardRow[], lines: LineRow[], moving: Record<string, Spot>, step = 0) {
  const overlaps = (a: Spot, b: Spot) =>
    a.x < b.x + CARD_PX + SHUFFLE_GAP &&
    b.x < a.x + CARD_PX + SHUFFLE_GAP &&
    a.y < b.y + CARD_TALL &&
    b.y < a.y + CARD_TALL;
  const spots = Object.values(moving);
  if (!spots.length) return {};
  const left = Math.min(...spots.map((p) => p.x));
  const right = Math.max(...spots.map((p) => p.x)) + CARD_PX;
  const middle = (left + right) / 2;
  const others = cards
    .filter((c) => !(c.id in moving))
    .sort((a, b) => Math.abs(a.x + CARD_PX / 2 - middle) - Math.abs(b.x + CARD_PX / 2 - middle));
  const start = new Map(others.map((c) => [c.id, { x: c.x, y: c.y }]));
  // Families that have moved: their Cards, which way they go, and how far.
  type Unit = { ids: string[]; way: number; by: number };
  const units: Unit[] = [];
  const unitOf = new Map<string, Unit>();
  const at = (id: string) => {
    const s = start.get(id)!;
    const u = unitOf.get(id);
    return u ? { x: s.x + u.by, y: s.y } : s;
  };
  // Slide a family along until none of its Cards lands on a moving Card or
  // on a family that has already moved.
  const settle = (u: Unit) => {
    let changed = false;
    for (let tries = 0; tries < 200; tries++) {
      let push = 0;
      for (const id of u.ids) {
        const p = at(id);
        for (const b of spots) if (overlaps(p, b)) push = Math.max(push, u.way > 0 ? b.x + CARD_PX + SHUFFLE_GAP - p.x : p.x - b.x + CARD_PX + SHUFFLE_GAP);
        for (const o of units) {
          if (o === u) continue;
          for (const oid of o.ids) {
            const q = at(oid);
            if (overlaps(p, q)) push = Math.max(push, u.way > 0 ? q.x + CARD_PX + SHUFFLE_GAP - p.x : p.x - q.x + CARD_PX + SHUFFLE_GAP);
          }
        }
      }
      if (push <= 0) break;
      if (step) push = Math.ceil(push / step) * step;
      u.by += u.way * push;
      changed = true;
    }
    return changed;
  };
  for (let round = 0, changed = true; changed && round < 50; round++) {
    changed = false;
    for (const u of units) if (settle(u)) changed = true;
    for (const c of others) {
      if (unitOf.has(c.id)) continue;
      const p = at(c.id);
      const hit =
        spots.some((b) => overlaps(p, b)) || units.some((u) => u.ids.some((id) => overlaps(p, at(id))));
      if (!hit) continue;
      // Its family, less the moving Cards and any already sliding with another.
      const ids = [...familyGroup(c.id, lines)].filter((id) => start.has(id) && !unitOf.has(id));
      const u: Unit = { ids, way: c.x + CARD_PX / 2 >= middle ? 1 : -1, by: 0 };
      units.push(u);
      for (const id of ids) unitOf.set(id, u);
      settle(u);
      changed = true;
    }
  }
  const out: Record<string, Spot> = {};
  for (const u of units) if (u.by) for (const id of u.ids) out[id] = at(id);
  return out;
}
type Pan = { sx: number; sy: number; vx: number; vy: number; moved: boolean };

function Canvas({
  calendar,
  saved,
  onMove,
  cards,
  onCreate,
  onChange,
  onDelete,
  onRestore,
  characters,
  pictureOf,
  onLinkArticle,
  onOpenArticle,
  focus,
  onFocused,
  lines,
  onLine,
  onLineChange,
  onLineRemove,
  familyOf,
  grid,
  gridTick,
  years,
  lastLayout,
  lastLevel,
  onShuffleSet,
  locked,
  onLock,
}: {
  // Cards locked against Shuffle, and locking or unlocking some.
  locked: string[];
  onLock: (ids: string[], lock: boolean) => void;
  // Shuffle's years per row, last-picked layout (and Scattered's level).
  years: number;
  lastLayout: ShuffleLayout;
  lastLevel: ShuffleLevel;
  // Remembers all three at once.
  onShuffleSet: (years: number, layout: ShuffleLayout, level: ShuffleLevel) => void;
  // Cards snap to the grid's columns and generation rows.
  grid: boolean;
  // The "Snap to grid" tick, shown beside the search bar.
  gridTick: React.ReactNode;
  calendar: Calendar | null;
  saved: string | null;
  onMove: (view: string) => void;
  cards: CardRow[];
  onCreate: (card: Pick<CardRow, "name" | "born" | "died" | "summary">, link: NewLink, x: number, y: number) => string;
  onChange: (id: string, change: CardChange) => void;
  onDelete: (id: string) => void;
  // Takes a Card back out of the Trash (for Ctrl+Z).
  onRestore: (id: string) => void;
  characters: Character[];
  pictureOf: (image: string) => React.ReactNode;
  // Links a Card to an article, or to a new one by that name.
  onLinkArticle: (card: string, link: NewLink) => void;
  onOpenArticle: (id: string) => void;
  // A Card to show, chosen from an article.
  focus: string | null;
  onFocused: () => void;
  lines: LineRow[];
  onLine: (parent: string, child: string, relationship: string, back: string, from: End, to: End) => void;
  onLineChange: (id: string, relationship: string, back: string) => void;
  onLineRemove: (id: string) => void;
  // What the articles say, with the first as the parent end, if anything.
  familyOf: (parentArticle: string, childArticle: string) => Words | null;
}) {
  const byId = useMemo(() => new Map(characters.map((a) => [a.id, a])), [characters]);
  const chOf = (card: CardRow) => (card.article_id ? byId.get(card.article_id) : undefined);
  const taken = useMemo(
    () => new Set(cards.flatMap((c) => (c.article_id ? [c.article_id] : []))),
    [cards]
  );
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ wide: 0, tall: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setSize({ wide: el.clientWidth, tall: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Where you were, or else the Cards in the middle of the screen.
  // The view as last drawn, for the edge-scroll loop (which outlives renders).
  const viewRef = useRef<View>({ x: 0, y: 0, zoom: 1 });
  const [view, setView] = useState<View | null>(() => readView(saved));
  useLayoutEffect(() => {
    if (view || !size.wide) return;
    if (!cards.length) {
      setView({ x: -size.wide / 2, y: -size.tall / 3, zoom: 1 });
      return;
    }
    const left = Math.min(...cards.map((c) => c.x));
    const right = Math.max(...cards.map((c) => c.x + CARD_PX));
    const top = Math.min(...cards.map((c) => c.y));
    const bottom = Math.max(...cards.map((c) => c.y + CARD_TALL));
    setView({ x: (left + right) / 2 - size.wide / 2, y: (top + bottom) / 2 - size.tall / 2, zoom: 1 });
  }, [size.wide, size.tall, view, cards]);
  const v = view ?? { x: 0, y: 0, zoom: 1 };
  viewRef.current = v;
  // The centre +: first time the Bloodline is open, the middle of its Cards
  // (or of the screen, if it has none), snapped to the grid.
  const [origin, setOrigin] = useState<Spot | null>(() => originOn(saved));
  useLayoutEffect(() => {
    if (origin || !view || !size.wide) return;
    let cx = view.x + size.wide / 2 / view.zoom;
    let cy = view.y + size.tall / 2 / view.zoom;
    if (cards.length) {
      cx = (Math.min(...cards.map((c) => c.x)) + Math.max(...cards.map((c) => c.x + CARD_PX))) / 2;
      cy = (Math.min(...cards.map((c) => c.y)) + Math.max(...cards.map((c) => c.y + CARD_TALL))) / 2;
    }
    setOrigin({ x: snapTo(cx, GRID_COL), y: snapTo(cy, GRID_ROW) });
  }, [origin, view, size.wide, size.tall, cards]);


  // Saved once you stop moving, and when you leave.
  const pending = useRef<string | null>(null);
  const report = useRef(onMove);
  report.current = onMove;
  const first = useRef(true);
  useEffect(() => {
    if (!view) return;
    if (first.current) {
      first.current = false;
      if (saved) return;
    }
    pending.current = JSON.stringify({ ...view, grid, years, layout: lastLayout, level: lastLevel, locked, origin });
    const timer = window.setTimeout(flush, 500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, origin]);
  function flush() {
    if (pending.current !== null) report.current(pending.current);
    pending.current = null;
  }
  useEffect(() => flush, []);

  // Wheel: up and down. Shift+wheel: sideways. Ctrl+wheel: zoom at the mouse.
  // Added by hand: React's own wheel events can't stop the window zooming.
  useEffect(() => {
    const el = box.current!;
    function wheel(e: WheelEvent) {
      if ((e.target as Element).closest(".bl-open")) {
        if (e.ctrlKey) e.preventDefault();
        return;
      }
      e.preventDefault();
      slideRun.current++;
      const unit = e.deltaMode === 1 ? 32 : 1;
      const rect = el.getBoundingClientRect();
      setView((old) => {
        const now = old ?? { x: 0, y: 0, zoom: 1 };
        if (e.ctrlKey) {
          const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, now.zoom * Math.exp((-e.deltaY * unit) / 400)));
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          // The spot under the mouse stays under it.
          const wx = now.x + mx / now.zoom;
          const wy = now.y + my / now.zoom;
          return { x: wx - mx / zoom, y: wy - my / zoom, zoom };
        }
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          return { ...now, x: now.x + ((e.deltaX || e.deltaY) * unit) / now.zoom };
        }
        return { ...now, y: now.y + (e.deltaY * unit) / now.zoom };
      });
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // Where a point on the screen is on the canvas.
  function canvasPoint(clientX: number, clientY: number) {
    const rect = box.current!.getBoundingClientRect();
    return { x: v.x + (clientX - rect.left) / v.zoom, y: v.y + (clientY - rect.top) / v.zoom };
  }

  const [selected, setSelected] = useState<string | null>(null);
  // The Card whose edit box is open.
  const [opened, setOpened] = useState<string | null>(null);
  // Where a new Card will go, while the New Card box is up.
  const [adding, setAdding] = useState<{ x: number; y: number } | null>(null);

  // Puts a Card in the middle of the screen, not selected (so not enlarged).
  // Slides the view (never jumps) so a place is in the middle of the canvas.
  const slideRun = useRef(0);
  function slideTo(cx: number, cy: number) {
    const from = viewRef.current;
    const to = { x: cx - size.wide / 2 / from.zoom, y: cy - size.tall / 2 / from.zoom, zoom: from.zoom };
    const run = ++slideRun.current;
    const start = performance.now();
    const step = (now: number) => {
      if (run !== slideRun.current) return;
      const t = Math.min(1, (now - start) / SLIDE_MS);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const nv = { zoom: from.zoom, x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease };
      viewRef.current = nv;
      setView(nv);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // Return to centre: slide to the + and make it glow five times.
  const [glow, setGlow] = useState(0);
  function toCentre() {
    if (!origin) return;
    slideTo(origin.x, origin.y);
    setGlow((g) => g + 1);
  }
  // The finder: places at a level (biggest first), then trees with no group
  // at that level, then lone Cards.
  const [findLevel, setFindLevel] = useState<Level>("family");
  const [findKey, setFindKey] = useState<string | null>(null);
  const [findList, setFindList] = useState(false);
  const stops: Stop[] = (() => {
    const groups = new Map<string, Stop>();
    const loose: CardRow[] = [];
    for (const c of cards) {
      const g = groupAt(chOf(c), findLevel);
      if (!g) {
        loose.push(c);
        continue;
      }
      const key = `${g.level}:${g.name.toLowerCase()}`;
      const was = groups.get(key);
      if (was) was.ids.push(c.id);
      else groups.set(key, { key, name: g.name, ids: [c.id] });
    }
    // Cards with no group, joined by any line, make a tree each.
    const parent = new Map(loose.map((c) => [c.id, c.id]));
    const root = (id: string): string => (parent.get(id) === id ? id : root(parent.get(id)!));
    for (const l of lines) {
      if (parent.has(l.parent_id) && parent.has(l.child_id)) parent.set(root(l.parent_id), root(l.child_id));
    }
    const trees = new Map<string, CardRow[]>();
    for (const c of loose) (trees.get(root(c.id)) ?? trees.set(root(c.id), []).get(root(c.id))!).push(c);
    const ungrouped: Stop[] = [...trees.values()].map((list) => {
      const busiest = [...list].sort(
        (a, b) =>
          lines.filter((l) => l.parent_id === b.id || l.child_id === b.id).length -
          lines.filter((l) => l.parent_id === a.id || l.child_id === a.id).length
      )[0];
      const name = shownCard(busiest, chOf(busiest)).name || "Unnamed";
      return { key: "t:" + busiest.id, name: list.length > 1 ? `${name}'s tree` : name, ids: list.map((c) => c.id) };
    });
    const bySize = (a: Stop, b: Stop) => b.ids.length - a.ids.length || a.name.localeCompare(b.name);
    return [...[...groups.values()].sort(bySize), ...ungrouped.sort(bySize)];
  })();
  const findAt = stops.findIndex((x) => x.key === findKey);
  function goTo(stop: Stop) {
    setFindKey(stop.key);
    setFindList(false);
    const here = cards.filter((c) => stop.ids.includes(c.id));
    if (!here.length) return;
    const left = Math.min(...here.map((c) => c.x));
    const right = Math.max(...here.map((c) => c.x + CARD_PX));
    const top = Math.min(...here.map((c) => c.y));
    const bottom = Math.max(...here.map((c) => c.y + CARD_TALL));
    slideTo((left + right) / 2, (top + bottom) / 2);
  }
  function stepStops(way: 1 | -1) {
    if (!stops.length) return;
    const at = findAt < 0 ? (way > 0 ? -1 : 0) : findAt;
    goTo(stops[(at + way + stops.length) % stops.length]);
  }

  function centre(id: string) {
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    setView((old) => {
      const zoom = old?.zoom ?? 1;
      return {
        x: card.x + CARD_PX / 2 - size.wide / 2 / zoom,
        y: card.y + CARD_TALL / 2 - size.tall / 2 / zoom,
        zoom,
      };
    });
    setSelected(null);
  }
  // A Card just picked from the search list glows for a moment.
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (!found) return;
    const t = setTimeout(() => setFound(null), 8100);
    return () => clearTimeout(t);
  }, [found]);
  const searchBox = useRef<HTMLInputElement>(null);

  // A Card chosen from its article.
  useEffect(() => {
    if (!focus || !size.wide) return;
    centre(focus);
    onFocused();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, size.wide]);

  // Changes made on a linked Card are its own from then on.
  function edit(card: CardRow, change: CardChange) {
    if (card.article_id) {
      const own = new Set(ownOf(card));
      for (const f of FOLLOWS) if (f in change) own.add(f);
      change = { ...change, own: JSON.stringify([...own]) };
    }
    onChange(card.id, change);
  }
  function revert(card: CardRow, f: Follow) {
    onChange(card.id, { own: JSON.stringify(ownOf(card).filter((x) => x !== f)) });
  }
  // Unlinking keeps what the Card showed.
  function unlink(card: CardRow) {
    const { name, born, died, summary } = shownCard(card, chOf(card));
    onChange(card.id, { name, born, died, summary, article_id: null, own: null });
  }

  // ---- Dragging a Card, or the empty canvas ----
  const drag = useRef<Drag | null>(null);
  const [dragAt, setDragAt] = useState<DragAt | null>(null);
  const pan = useRef<Pan | null>(null);
  const dragPtr = useRef({ x: 0, y: 0 });
  const edgeRun = useRef(0);

  // "tree": grabbed by the top strip, so its family (familyGroup) comes too.
  function cardDown(card: CardRow, e: React.PointerEvent, tree = false) {
    if (e.button !== 0) return;
    slideRun.current++;
    e.stopPropagation();
    const ids = tree ? familyGroup(card.id, lines) : new Set([card.id]);
    const group: Record<string, Spot> = {};
    for (const c of cards) if (ids.has(c.id)) group[c.id] = { x: c.x, y: c.y };
    drag.current = { id: card.id, sx: e.clientX, sy: e.clientY, ox: card.x, oy: card.y, moved: false, group, vx: viewRef.current.x, vy: viewRef.current.y };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }
  const groupGrab = (g: Group) => ({
    onPointerDown: (e: React.PointerEvent) => groupDown(g, e),
    onPointerMove: cardMove,
    onPointerUp: cardUp,
    onPointerCancel: () => {
      drag.current = null;
      setDragAt(null);
    },
    onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
  });
  // Zoomed out: grabbing a group's name moves all its Cards.
  function groupDown(g: Group, e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const group: Record<string, Spot> = {};
    for (const c of cards) if (g.cards.includes(c.id)) group[c.id] = { x: c.x, y: c.y };
    const first = cards.find((c) => c.id === g.cards[0])!;
    drag.current = { id: first.id, sx: e.clientX, sy: e.clientY, ox: first.x, oy: first.y, moved: false, group, whole: true, vx: viewRef.current.x, vy: viewRef.current.y };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }
  function cardMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!d.moved) {
      // A dragged Card isn't drawn larger, nor left selected.
      setSelected((s) => (s === d.id ? null : s));
      if (opened) setOpened(null);
    }
    d.moved = true;
    dragPtr.current = { x: e.clientX, y: e.clientY };
    setDragAt(placesFor(d, dx, dy));
    if (!edgeRun.current) edgeScroll();
  }
  // Dragging near the edge of the window (not just the canvas) scrolls the
  // view that way, faster the nearer (or further past) the edge; the dragged
  // Cards keep up with the mouse.
  function edgeScroll() {
    let last = performance.now();
    const tick = (now: number) => {
      const d = drag.current;
      if (!d?.moved) {
        edgeRun.current = 0;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Shared with Timelines and Maps (edgeScroll.ts).
      const p = edgePush(dragPtr.current.x, dragPtr.current.y);
      const mx = -p.x;
      const my = -p.y;
      if (mx || my) {
        const old = viewRef.current;
        const nv = { ...old, x: old.x - (mx * dt) / old.zoom, y: old.y - (my * dt) / old.zoom };
        viewRef.current = nv;
        setView(nv);
        setDragAt(placesFor(d, dragPtr.current.x - d.sx, dragPtr.current.y - d.sy, nv));
      }
      edgeRun.current = requestAnimationFrame(tick);
    };
    edgeRun.current = requestAnimationFrame(tick);
  }
  // Every Card's place mid-drag: the moving ones, and the ones shuffled aside.
  // With the grid on, the grabbed Card snaps to it and the rest keep their
  // places around it.
  function placesFor(d: Drag, dx: number, dy: number, at: View = viewRef.current): DragAt {
    let mx = dx / at.zoom + (at.x - d.vx);
    let my = dy / at.zoom + (at.y - d.vy);
    // The grabbed Card never goes past the canvas edge, so it can't be dropped
    // out of sight (under the panels beside it).
    // (A Card already partly off the edge when grabbed may stay as far out.)
    const xMin = Math.min(at.x, d.ox);
    const yMin = Math.min(at.y, d.oy);
    const xMax = Math.max(at.x + size.wide / at.zoom - CARD_PX, d.ox);
    const yMax = Math.max(at.y + size.tall / at.zoom - CARD_TALL, d.oy);
    const clampX = (x: number) => Math.max(xMin, Math.min(xMax, x));
    const clampY = (y: number) => Math.max(yMin, Math.min(yMax, y));
    mx = clampX(d.ox + mx) - d.ox;
    my = clampY(d.oy + my) - d.oy;
    if (grid) {
      // Snapped, but a step back inside if snapping pushed it over the edge.
      let sx = snapTo(d.ox + mx, GRID_COL);
      let sy = snapTo(d.oy + my, GRID_ROW);
      if (sx > xMax) sx -= GRID_COL;
      if (sx < xMin) sx += GRID_COL;
      if (sy > yMax) sy -= GRID_ROW;
      if (sy < yMin) sy += GRID_ROW;
      mx = sx - d.ox;
      my = sy - d.oy;
    }
    const moving: Record<string, Spot> = {};
    for (const [id, p] of Object.entries(d.group)) {
      moving[id] = { x: Math.round(p.x + mx), y: Math.round(p.y + my) };
    }
    const aside = shuffled(cards, lines, moving, grid ? GRID_COL : 0);
    return { id: d.id, group: Object.keys(d.group), pos: { ...aside, ...moving } };
  }
  function cardUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) {
      // The drag goes on the undo list too, as the places Cards were before it.
      const before: Record<string, Spot> = {};
      for (const c of cards) before[c.id] = { x: c.x, y: c.y };
      undoShuffle.current = [...undoShuffle.current, { places: before }].slice(-UNDO_STEPS);
      const end = placesFor(d, e.clientX - d.sx, e.clientY - d.sy);
      setDragAt(null);
      for (const [id, p] of Object.entries(end.pos)) {
        const c = cards.find((x) => x.id === id);
        if (c && (c.x !== p.x || c.y !== p.y)) onChange(id, { x: p.x, y: p.y });
      }
      return;
    }
    if (d.whole) return;
    setSelected(d.id);
    if (opened && opened !== d.id) setOpened(null);
  }

  function canvasDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    slideRun.current++;
    pan.current = { sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false };
    box.current!.setPointerCapture(e.pointerId);
  }
  function canvasMove(e: React.PointerEvent) {
    const p = pan.current;
    if (!p) return;
    const dx = e.clientX - p.sx;
    const dy = e.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    p.moved = true;
    setView({ ...v, x: p.vx - dx / v.zoom, y: p.vy - dy / v.zoom });
  }
  function canvasUp() {
    const p = pan.current;
    pan.current = null;
    // A click on empty canvas lets go of the selected Card.
    if (p && !p.moved) {
      setSelected(null);
      setPickedLine(null);
    }
  }

  // ---- Family lines ----
  const [hovered, setHovered] = useState<string | null>(null);
  const [hoverLine, setHoverLine] = useState<string | null>(null);
  const [pickedLine, setPickedLine] = useState<string | null>(null);
  // Dragging from a Card's handle: the dashed line follows the mouse.
  const [linkDraw, setLinkDraw] = useState<{ from: string; end: End; x: number; y: number } | null>(null);
  // Both ends chosen: the box asking what the parent is.
  const [newLine, setNewLine] = useState<{
    parent: string;
    child: string;
    from: End;
    to: End;
    start: Words;
  } | null>(null);

  const nameOf = (id: string) => {
    const card = cards.find((c) => c.id === id);
    return card ? shownCard(card, chOf(card)).name || "Unnamed" : "Unnamed";
  };
  const related = (a: string, b: string) =>
    lines.some((l) => (l.parent_id === a && l.child_id === b) || (l.parent_id === b && l.child_id === a));

  function handleDown(card: CardRow, end: End, e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = canvasPoint(e.clientX, e.clientY);
    setLinkDraw({ from: card.id, end, ...p });
  }
  function handleMove(e: React.PointerEvent) {
    if (!linkDraw) return;
    e.stopPropagation();
    setLinkDraw({ ...linkDraw, ...canvasPoint(e.clientX, e.clientY) });
  }
  function handleUp(e: React.PointerEvent) {
    if (!linkDraw) return;
    e.stopPropagation();
    const { from, end } = linkDraw;
    setLinkDraw(null);
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".bl-card");
    const to = hit?.dataset.id;
    const target = cards.find((c) => c.id === to);
    if (!to || !target || to === from || related(from, to)) return;
    const toEnd = nearestEnd(target, canvasPoint(e.clientX, e.clientY));
    // Two linked Cards: start with what their articles already say.
    const a = cards.find((c) => c.id === from)?.article_id;
    const b = target.article_id;
    const known = a && b ? familyOf(a, b) : null;
    const back = a && b && !known ? familyOf(b, a) : null;
    if (back) {
      setNewLine({ parent: to, child: from, from: toEnd, to: end, start: back });
    } else {
      setNewLine({ parent: from, child: to, from: end, to: toEnd, start: known ?? { word: "parent", back: "child" } });
    }
  }

  // Delete removes the picked line; Esc lets go of it.
  useEffect(() => {
    if (!pickedLine) return;
    function key(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, select, [contenteditable='true'], .bl-open")) return;
      if (e.key === "Escape") setPickedLine(null);
      else if (e.key === "Delete" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        onLineRemove(pickedLine!);
        setPickedLine(null);
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [pickedLine]);
  useEffect(() => {
    if (selected) setPickedLine(null);
  }, [selected]);
  useEffect(() => {
    if (pickedLine && !lines.some((l) => l.id === pickedLine)) setPickedLine(null);
  }, [lines, pickedLine]);

  // Esc while dragging puts it back.
  useEffect(() => {
    if (!dragAt) return;
    function key(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      drag.current = null;
      setDragAt(null);
    }
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [!!dragAt]);

  // Esc, or a click anywhere else, closes the edit box.
  useEffect(() => {
    if (!opened) return;
    function down(e: PointerEvent) {
      const t = e.target as Element;
      if (!t.closest(".bl-open, dialog, .bl-card")) setOpened(null);
    }
    function key(e: KeyboardEvent) {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      setOpened(null);
      box.current?.focus();
    }
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key);
    };
  }, [opened]);

  // Closing an edit box with no name left gives it one.
  const lastOpened = useRef<string | null>(null);
  useEffect(() => {
    const was = lastOpened.current;
    lastOpened.current = opened;
    if (was && was !== opened) {
      const card = cards.find((c) => c.id === was);
      if (card && !shownCard(card, chOf(card)).name.trim()) edit(card, { name: "Unnamed" });
    }
    if (opened) setSelected(opened);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  // Sends a Card to the Trash, which Ctrl+Z can undo.
  function trash(id: string) {
    onDelete(id);
    undoShuffle.current = [...undoShuffle.current, { trashed: id }].slice(-UNDO_STEPS);
  }
  // Delete sends the selected Card to the Trash; Esc lets go of it.
  useEffect(() => {
    if (!selected) return;
    function key(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, select, [contenteditable='true'], .bl-open")) return;
      if (e.key === "Escape" && !opened) setSelected(null);
      else if (e.key === "Delete" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const id = selected!;
        setSelected(null);
        if (opened === id) setOpened(null);
        trash(id);
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selected, opened]);
  // A selected Card that's gone (to the Trash) is let go.
  useEffect(() => {
    if (selected && !cards.some((c) => c.id === selected)) setSelected(null);
    if (opened && !cards.some((c) => c.id === opened)) setOpened(null);
  }, [cards, selected, opened]);

  // Ctrl+F goes to the search bar (not while a box is up). The browser's own
  // find bar never opens here.
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!(e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f")) return;
      e.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      searchBox.current?.focus();
      searchBox.current?.select();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  // Shuffle: tidies the whole Bloodline (see shuffle.ts). The Cards glide to
  // their new places, and Ctrl+Z puts them back until a Card is moved by hand.
  const [shuffling, setShuffling] = useState(false);
  const [yearsText, setYearsText] = useState(String(years));
  const [pickLayout, setPickLayout] = useState<ShuffleLayout>(lastLayout);
  const [pickLevel, setPickLevel] = useState<ShuffleLevel>(lastLevel);
  const [glide, setGlide] = useState<Record<string, Spot> | null>(null);
  // What Ctrl+Z takes back, latest last: Cards moved, or a Card made.
  const undoShuffle = useRef<({ places: Record<string, Spot> } | { created: string } | { trashed: string })[]>([]);
  const lockedSet = new Set(locked);
  const glideRun = useRef(0);
  function moveAll(to: Record<string, Spot>) {
    const from: Record<string, Spot> = {};
    for (const c of cards) from[c.id] = { x: c.x, y: c.y };
    for (const c of cards) {
      const p = to[c.id];
      if (p && (p.x !== c.x || p.y !== c.y)) onChange(c.id, { x: p.x, y: p.y });
    }
    const run = ++glideRun.current;
    setGlide(from);
    const start = performance.now();
    const step = (now: number) => {
      if (run !== glideRun.current) return;
      const t = Math.min(1, (now - start) / GLIDE_MS);
      if (t >= 1) {
        setGlide(null);
        return;
      }
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const pos: Record<string, Spot> = {};
      for (const id in from) {
        const a = from[id];
        const b = to[id] ?? a;
        pos[id] = { x: a.x + (b.x - a.x) * ease, y: a.y + (b.y - a.y) * ease };
      }
      setGlide(pos);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function shuffle() {
    const n = Math.max(1, Math.round(Number(yearsText)) || years);
    setYearsText(String(n));
    if (n !== years || pickLayout !== lastLayout || pickLevel !== lastLevel) onShuffleSet(n, pickLayout, pickLevel);
    setShuffling(false);
    if (!cards.length) return;
    const born = bornYears(calendar, new Map(cards.map((c) => [c.id, shownCard(c, chOf(c)).born])));
    const to = shuffleLayout(
      pickLayout,
      pickLevel,
      cards.map((c) => {
        const ch = chOf(c);
        return {
          id: c.id,
          x: c.x,
          y: c.y,
          born: born.get(c.id) ?? null,
          family: ch?.family.trim() ?? "",
          lineage: ch?.lineage.trim() ?? "",
          dynasty: ch?.dynasty.trim() ?? "",
        };
      }),
      lines,
      { years: n, col: GRID_COL, row: GRID_ROW, slot: 2 },
      origin
    );
    const before: Record<string, Spot> = {};
    for (const c of cards) before[c.id] = { x: c.x, y: c.y };
    // Locked Cards stay where they are, whatever the layout wants.
    for (const id of lockedSet) if (before[id]) to[id] = before[id];
    // Cards the layout put on a locked Card move to the nearest empty place.
    if (lockedSet.size) clearLocked(to, lockedSet, GRID_COL, GRID_ROW);
    undoShuffle.current = [...undoShuffle.current, { places: before }].slice(-UNDO_STEPS);
    moveAll(to);
  }
  const undoKey = useRef<(e: KeyboardEvent) => void>(() => {});
  undoKey.current = (e) => {
    if (!(e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z")) return;
    if (!undoShuffle.current.length || document.querySelector("dialog[open]")) return;
    const t = e.target as Element | null;
    if (t?.closest?.("input, textarea, select, [contenteditable='true'], .bl-open, .scratchpad")) return;
    e.preventDefault();
    const back = undoShuffle.current[undoShuffle.current.length - 1];
    undoShuffle.current = undoShuffle.current.slice(0, -1);
    if ("created" in back) {
      // A Card made since goes to the Trash again (if it's still here).
      const id = back.created;
      if (cards.some((c) => c.id === id)) {
        if (selected === id) setSelected(null);
        if (opened === id) setOpened(null);
        onDelete(id);
      }
    } else if ("trashed" in back) {
      // A Card sent to the Trash comes back (if it's still there).
      if (!cards.some((c) => c.id === back.trashed)) onRestore(back.trashed);
    } else moveAll(back.places);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => undoKey.current(e);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // Esc, or a click anywhere else, closes the Shuffle menu.
  useEffect(() => {
    if (!shuffling) return;
    function down(e: PointerEvent) {
      if (!(e.target as Element).closest(".bl-shuffle")) setShuffling(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setShuffling(false);
    }
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key);
    };
  }, [shuffling]);
  useEffect(() => () => void glideRun.current++, []);
  useEffect(() => () => cancelAnimationFrame(edgeRun.current), []);

  const openCard = cards.find((c) => c.id === opened);
  // The edit box sits to the right of its Card, or the left if there's no room.
  const openStyle = (card: CardRow): React.CSSProperties => {
    const width = Math.min(360, size.wide - 20);
    // The open Card is selected, so drawn larger (SELECTED_SCALE) from its middle.
    const grow = (CARD_PX * (SELECTED_SCALE - 1)) / 2;
    const left = (card.x + CARD_PX + grow - v.x) * v.zoom + 10;
    const right = (card.x - grow - v.x) * v.zoom - 10 - width;
    const x = left + width <= size.wide - 10 ? left : right >= 10 ? right : Math.max(10, size.wide - width - 10);
    const y = Math.max(10, Math.min((card.y - v.y) * v.zoom, size.tall - 200));
    return { left: x, top: y, width, maxHeight: size.tall - y - 10 };
  };

  // Zoomed out: which details Cards drop, and the groups shown instead.
  const level = levelAt(v.zoom);
  // The finder follows the zoom: zoomed out to Lineages, it lists Lineages.
  useEffect(() => {
    if (level) setFindLevel(level);
  }, [level]);
  // A click anywhere else, or Esc, closes the finder's list.
  useEffect(() => {
    if (!findList) return;
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".bl-nav-list, .bl-nav-name")) setFindList(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setFindList(false);
      }
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [findList]);
  const zoomClasses = level
    ? ["far"]
    : [
        v.zoom < DROP_SUMMARY && "no-summary",
        v.zoom < DROP_DATES && "no-dates",
        v.zoom < DROP_PICTURE && "no-picture",
      ].filter((c): c is string => !!c);
  // Zoomed out: Cards with no picture showing shrink to fit their name. Lines
  // and the routes round Cards go by the shrunk size.
  tallNow = v.zoom < DROP_SUMMARY ? Math.min(CARD_TALL, SHRUNK_PX / v.zoom) : CARD_TALL;
  tallAt = new Map();
  cardBoxes = [];
  for (const card of cards) {
    const at = dragAt?.pos[card.id] ?? glide?.[card.id] ?? card;
    const pic = !!shownCard(card, chOf(card)).image && !level && v.zoom >= DROP_PICTURE;
    const tall = pic ? CARD_TALL : tallNow;
    tallAt.set(placeKey(at), tall);
    cardBoxes.push({ x: at.x, y: at.y + (CARD_TALL - tall) / 2, w: CARD_PX, h: tall, at });
  }
  const groups: Group[] = [];
  if (level) {
    const byKey = new Map<string, Group>();
    for (const card of cards) {
      const g = groupAt(chOf(card), level);
      if (!g) continue;
      const at = dragAt?.pos[card.id] ?? glide?.[card.id] ?? card;
      const key = `${g.level}:${g.name.toLowerCase()}`;
      const was = byKey.get(key);
      if (!was) {
        const made = { key, ...g, cards: [card.id], left: at.x, top: at.y, right: at.x + CARD_PX, bottom: at.y + CARD_TALL };
        byKey.set(key, made);
        groups.push(made);
        continue;
      }
      was.cards.push(card.id);
      was.left = Math.min(was.left, at.x);
      was.top = Math.min(was.top, at.y);
      was.right = Math.max(was.right, at.x + CARD_PX);
      was.bottom = Math.max(was.bottom, at.y + CARD_TALL);
    }
  }
  const labels = spreadLabels(groups, v.zoom);

  return (
    <div className="bl-view">
      <div
        ref={box}
        className="bl-canvas"
        tabIndex={-1}
        onPointerDown={canvasDown}
        onPointerMove={canvasMove}
        onPointerUp={canvasUp}
        onPointerCancel={canvasUp}
        onDoubleClick={(e) => {
          if ((e.target as Element).closest(".bl-card, .bl-open")) return;
          const p = canvasPoint(e.clientX, e.clientY);
          const x = Math.round(p.x - CARD_PX / 2);
          const y = Math.round(p.y - 20);
          // With the grid on: the column and generation row under the mouse.
          setAdding(grid ? { x: snapTo(x, GRID_COL), y: snapTo(p.y - CARD_TALL / 2, GRID_ROW) } : { x, y });
        }}
      >
        <div
          className={["bl-world", ...zoomClasses, v.zoom < DROP_SUMMARY ? "locks-show" : ""].join(" ")}
          style={
            {
              transform: `scale(${v.zoom}) translate(${-v.x}px, ${-v.y}px)`,
              "--name-px": `${Math.max(NAME_PX, NAME_PX / v.zoom)}px`,
              "--group-px": `${GROUP_PX / v.zoom}px`,
              // Padlocks stay readable zooming out, up to the size of a Card.
              "--lock-px": `${Math.min(CARD_PX, Math.max(16, 24 / v.zoom))}px`,
            } as React.CSSProperties
          }
        >
          {origin && (
            <span
              className="bl-origin"
              title="Centre of this Bloodline (use Return to centre)"
              style={{ left: origin.x, top: origin.y, fontSize: 28 / v.zoom }}
            >
              +
            </span>
          )}
          {/* While dragging with the grid on: faint bands show the generation rows. */}
          {grid && dragAt && size.tall / v.zoom / GRID_ROW < 60 &&
            Array.from(
              { length: Math.ceil(size.tall / v.zoom / GRID_ROW) + 2 },
              (_, i) => (Math.floor(v.y / GRID_ROW) + i - 1) * GRID_ROW
            ).map((y) => (
              <div
                key={y}
                className="bl-gen-row"
                style={{ left: v.x, top: y, width: size.wide / v.zoom, height: CARD_TALL }}
              />
            ))}
          {(() => {
            const placeOf = (id: string) => {
              const c = cards.find((x) => x.id === id);
              if (!c) return null;
              return dragAt?.pos[id] ?? glide?.[id] ?? c;
            };
            const hung = hangPoints(lines, placeOf);
            const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
            // Straight-run lines go into lanes and hop over each other; curves
            // are drawn as they are.
            const runs: Run[] = [];
            const runOf = (pts: Spot[] | undefined, bundle: string, kind: string) => {
              if (!pts) return null;
              const run = { pts: corners(pts), bundle, kind };
              runs.push(run);
              return run;
            };
            // The run a line's label sits on, and whether it's a run across.
            const labelOn = (run: Run | null, label: Spot) => {
              if (!run) return null;
              for (let i = 0; i + 1 < run.pts.length; i++) {
                const a = run.pts[i];
                const b = run.pts[i + 1];
                const across = Math.abs(a.y - b.y) < 0.01;
                if (across && Math.abs(a.y - label.y) < 0.5 && label.x >= Math.min(a.x, b.x) - 0.5 && label.x <= Math.max(a.x, b.x) + 0.5) return { i, across };
                if (!across && Math.abs(a.x - label.x) < 0.5 && label.y >= Math.min(a.y, b.y) - 0.5 && label.y <= Math.max(a.y, b.y) + 0.5) return { i, across };
              }
              return null;
            };
            const routed = lines.flatMap((l) => {
              const p = placeOf(l.parent_id);
              const c = placeOf(l.child_id);
              if (!p || !c) return [];
              const near = [hovered, selected, opened].some((id) => id === l.parent_id || id === l.child_id);
              const lit = near || l.id === hoverLine || l.id === pickedLine;
              const from = hung.get(l.id);
              if (!from) {
                const r = routeOf(l, p, c);
                // Drops from one parent share a bundle; a partner line shares
                // one with the stretches drawn along it to the pair's drop.
                const bundle = PARTNERS.includes(l.relationship)
                  ? `pair:${pairKey(l.parent_id, l.child_id)}`
                  : RELATIONS.includes(l.relationship)
                    ? `card:${l.parent_id}`
                    : `line:${l.id}`;
                const run = runOf(r.pts, bundle, kindOf(l.relationship));
                return [{ l, r, run, lead: null as Run | null, on: labelOn(run, r.label), twin: null as string | null, lit, from: null as Hang | null }];
              }
              const r = hangPath(from.at, c);
              const lead = runOf(from.leadPts, `pair:${from.pair}`, kindOf(l.relationship));
              // The partner line, the stretches along it and the drops from it
              // are one bundle, so they join up rather than sit in lanes.
              const run = runOf(r.pts, `pair:${from.pair}`, kindOf(l.relationship));
              return [{ l, r, run, lead, on: labelOn(run, r.label), twin: from.twin, lit, from }];
            });
            spreadLanes(runs, Math.min(LANE_MAX, LANE_PX / v.zoom));
            // A drop from a pair starts where the stretch along the partner line ends.
            for (const x of routed) {
              if (!x.lead || !x.run) continue;
              // ...and where the drop's own lane puts it, so the ring sits on both.
              const end = x.lead.pts[x.lead.pts.length - 1];
              const before = x.lead.pts[x.lead.pts.length - 2];
              if (before && Math.abs(before.x - end.x) < 0.01) before.x = x.run.pts[0].x;
              end.x = x.run.pts[0].x;
              x.run.pts[0].y = end.y;
            }
            const hop = Math.min(HOP_MAX, HOP_PX / v.zoom);
            const hops = crossings(runs, hop);
            // A gold ring where partners' line meets (their children drop from it).
            const dropAt = new Map<string, Spot>();
            for (const x of routed) if (x.from && x.lead) dropAt.set(x.from.pair, x.lead.pts[x.lead.pts.length - 1]);
            const rings = routed.flatMap(({ l, lit }) => {
              // Zoomed out past names (groups showing): no rings, they'd cover things.
              if (level || !PARTNERS.includes(l.relationship)) return [];
              const p = placeOf(l.parent_id);
              const c = placeOf(l.child_id);
              if (!p || !c) return [];
              const at = dropAt.get(pairKey(l.parent_id, l.child_id)) ?? sidePath(p, c).hang;
              return [{ l, at, lit }];
            });
            const drawn = routed.map(({ l, r, run, lead, on, twin, lit, from }) => {
              const own = run ? runPath(run.pts, hops.get(run), hop) : r.d;
              const label = { ...r.label };
              if (run && on) {
                if (on.across) label.y = run.pts[on.i].y;
                else label.x = run.pts[on.i].x;
              }
              const leadD = from ? (lead ? runPath(lead.pts, hops.get(lead), hop) : from.lead) : "";
              return { l, d: leadD ? `${leadD} ${own}` : own, hit: own, label, twin, lit };
            });
            const from = linkDraw ? placeOf(linkDraw.from) : null;
            return (
              <>
                <svg className={(hovered || selected) && !dragAt ? "bl-lines focus" : "bl-lines"} width="1" height="1">
                  {/* The picked line on top, so it isn't hidden under one it overlaps. */}
                  {[...drawn.filter((x) => x.l.id !== pickedLine), ...drawn.filter((x) => x.l.id === pickedLine)].map(({ l, d, hit, twin, lit }) => (
                    <g key={l.id} className={[kindOf(l.relationship), l.id === pickedLine ? "picked" : lit ? "lit" : ""].filter(Boolean).join(" ") || undefined}>
                      <path d={d} className="line" />
                      <path
                        d={hit}
                        className="hit"
                        onPointerEnter={() => setHoverLine(l.id)}
                        onPointerLeave={() => setHoverLine((h) => (h === l.id ? null : h))}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          setSelected(null);
                          // Two lines hanging from a pair share their drop:
                          // clicking again picks the other one.
                          setPickedLine((was) => (was === l.id && twin ? twin : l.id));
                        }}
                      />
                    </g>
                  ))}
                  {rings.map(({ l, at, lit }) => (
                    <g
                      key={`ring:${l.id}`}
                      className={l.id === pickedLine ? "bl-ring picked" : lit ? "bl-ring lit" : "bl-ring"}
                      transform={`translate(${at.x} ${at.y}) scale(${1 / v.zoom})`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        setSelected(null);
                        setPickedLine(l.id);
                      }}
                    >
                      <title>{l.relationship}</title>
                      <circle r={RING_PX} />
                      <path className="gem" d={`M 0 ${-RING_PX - 3.2} l 2.4 2.4 l -2.4 2.4 l -2.4 -2.4 Z`} />
                    </g>
                  ))}
                  {from && linkDraw && (
                    <path
                      className="line drawing"
                      d={`M ${endPoint(from, linkDraw.end).x} ${endPoint(from, linkDraw.end).y} L ${linkDraw.x} ${linkDraw.y}`}
                    />
                  )}
                </svg>
                {drawn
                  // Partners show a ring; their word only once their line is picked.
                  .filter((x) => x.lit && (!PARTNERS.includes(x.l.relationship) || x.l.id === pickedLine))
                  // Two parents' lines hanging from their pair share one label.
                  .filter((x, i, all) => all.findIndex((y) => y.lit && y.label.x === x.label.x && y.label.y === x.label.y && y.l.relationship === x.l.relationship) === i)
                  .map(({ l, label }) => (
                    <span key={l.id} className="bl-line-label" style={{ left: label.x, top: label.y }}>
                      {l.relationship}
                    </span>
                  ))}
              </>
            );
          })()}
          {level && GROUP_LOOK === "block" &&
            groups.map((g) => {
              const c = groupColour(g.level, g.name);
              return (
                <div
                  key={g.key}
                  className="bl-block"
                  {...groupGrab(g)}
                  style={{
                    left: g.left - BLOCK_PAD,
                    top: g.top - BLOCK_PAD,
                    width: g.right - g.left + 2 * BLOCK_PAD,
                    height: g.bottom - g.top + 2 * BLOCK_PAD,
                    background: c.wash,
                    borderColor: c.edge,
                  }}
                />
              );
            })}
          {cards.map((card) => {
            const at = dragAt?.pos[card.id] ?? glide?.[card.id] ?? card;
            const group = level ? groupAt(chOf(card), level) : null;
            if (level && GROUP_LOOK === "block" && group) return null;
            const far = group ? groupColour(group.level, group.name) : null;
            const shown = shownCard(card, chOf(card));
            const life = lifeOf(calendar, shown);
            const classes = ["bl-card"];
            if (card.id === selected) classes.push("selected");
            if (dragAt?.group.includes(card.id)) classes.push("dragged");
            else if (dragAt?.pos[card.id]) classes.push("shuffled");
            if (found === card.id) classes.push("bl-found");
            if (lockedSet.has(card.id)) classes.push("locked");
            const picked = lines.find((l) => l.id === pickedLine);
            if (picked && (picked.parent_id === card.id || picked.child_id === card.id)) classes.push("line-end");
            return (
              <div
                key={card.id}
                className={classes.join(" ")}
                data-id={card.id}
                style={{
                  ...tint(card.colour),
                  // Zoomed out, a Card in no group is grey.
                  ...(level
                    ? ({ "--tint": far?.edge ?? "#888", "--wash": far?.wash ?? "#8885" } as React.CSSProperties)
                    : {}),
                  left: at.x,
                  // Shrunk (zoomed out): in the middle of its place; selected: full size.
                  top: card.id === selected ? at.y : topOf(at),
                  width: CARD_PX,
                  height: card.id === selected ? CARD_TALL : tallOf(at),
                }}
                onPointerEnter={() => setHovered(card.id)}
                onPointerLeave={() => setHovered((h) => (h === card.id ? null : h))}
                onPointerDown={(e) => cardDown(card, e)}
                onPointerMove={cardMove}
                onPointerUp={cardUp}
                onPointerCancel={() => {
                  drag.current = null;
                  setDragAt(null);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setOpened(card.id);
                }}
              >
                {shown.image && !level && <div className="bl-pic">{pictureOf(shown.image)}</div>}
                <div className="bl-text">
                  <strong>{shown.name || "Unnamed"}</strong>
                  {life && <small>{life}</small>}
                  {shown.summary && <p>{shown.summary}</p>}
                </div>
                <LockButton
                  locked={lockedSet.has(card.id)}
                  what="Card"
                  onToggle={() => onLock([card.id], !lockedSet.has(card.id))}
                />
                {/* Drag by the top strip to bring its family along. */}
                {lines.some((l) => l.parent_id === card.id && RELATIONS.includes(l.relationship)) && (
                  <span
                    className="bl-grab-tree"
                    title="Drag to move this Card with its family"
                    onPointerDown={(e) => cardDown(card, e, true)}
                  >
                    <span aria-hidden="true">{"\u21ca"}</span>
                  </span>
                )}
                {/* Drag from here to another Card to draw a family line. */}
                {(["bottom", "left", "right"] as End[]).map((end) => (
                  <span
                    key={end}
                    className={`bl-handle ${end}`}
                    title="Drag to another Card to link them"
                    onPointerDown={(e) => handleDown(card, end, e)}
                    onPointerMove={handleMove}
                    onPointerUp={handleUp}
                    onPointerCancel={() => setLinkDraw(null)}
                    onDoubleClick={(e) => e.stopPropagation()}
                  />
                ))}
              </div>
            );
          })}
          {origin && glow > 0 && (
            <span
              key={glow}
              className="bl-origin-glow"
              // The same size as the + itself, so it sits exactly over it.
              style={{ left: origin.x, top: origin.y, fontSize: 28 / v.zoom }}
            >
              +
            </span>
          )}
          {groups.map((g) => (
            <span
              key={g.key}
              className="bl-group-label"
              title={`${LEVEL_NAMES[g.level]}: ${g.name}. Drag to move the whole ${LEVEL_NAMES[g.level]}`}
              {...groupGrab(g)}
              style={{
                left: labels.get(g.key)!.x,
                top: labels.get(g.key)!.y,
                background: groupColour(g.level, g.name).edge,
              }}
            >
              {g.name}
              <LockButton
                locked={g.cards.length > 0 && g.cards.every((id) => lockedSet.has(id))}
                what={LEVEL_NAMES[g.level]}
                onToggle={() => onLock(g.cards, !g.cards.every((id) => lockedSet.has(id)))}
              />
            </span>
          ))}
        </div>
        {!cards.length && (
          <p className="bl-empty">Double-click anywhere to add a Card.</p>
        )}
      </div>
      <div className="bl-tools">
        <span className="bl-nav">
          <button title="Slide back to the + at the centre of this Bloodline" onClick={toCentre} disabled={!origin}>
            Centre
          </button>
          <button className="bl-nav-step" title="Previous" onClick={() => stepStops(-1)} disabled={!stops.length}>
            {"\u25c0"}
          </button>
          <button
            className="bl-nav-name"
            title={`Pick a ${LEVEL_NAMES[findLevel]} (or a tree with no ${LEVEL_NAMES[findLevel]}) to go to`}
            aria-expanded={findList}
            onClick={() => setFindList((o) => !o)}
            disabled={!stops.length}
          >
            {findAt >= 0 ? stops[findAt].name : LEVEL_PLURALS[findLevel]}
          </button>
          <button className="bl-nav-step" title="Next" onClick={() => stepStops(1)} disabled={!stops.length}>
            {"\u25b6"}
          </button>
          {findList && (
            <div className="bl-nav-list" role="listbox">
              {stops.map((x) => (
                <button key={x.key} role="option" aria-selected={x.key === findKey} onClick={() => goTo(x)}>
                  {x.name} <small>{x.ids.length}</small>
                </button>
              ))}
            </div>
          )}
        </span>
        <span className="bl-shuffle">
          <button
            className={shuffling ? "on" : undefined}
            aria-expanded={shuffling}
            title="Tidy the whole Bloodline into a family tree"
            onClick={() => {
              setYearsText(String(years));
              setPickLayout(lastLayout);
              setPickLevel(lastLevel);
              setShuffling((s) => !s);
            }}
          >
            Shuffle ▾
          </button>
          {shuffling && (
            <div className="bl-shuffle-menu" role="group" aria-label="Shuffle">
              {LAYOUTS.map((l) => (
                <label key={l.id} title={l.tip}>
                  <input
                    type="radio"
                    name="bl-layout"
                    checked={pickLayout === l.id}
                    onChange={() => setPickLayout(l.id)}
                  />{" "}
                  {l.name}
                </label>
              ))}
              {pickLayout === "scattered" && (
                <label className="bl-shuffle-level" title="Which groups get spread out">
                  Spread out{" "}
                  <select value={pickLevel} onChange={(e) => setPickLevel(e.target.value as ShuffleLevel)}>
                    <option value="dynasty">Dynasties</option>
                    <option value="lineage">Lineages</option>
                    <option value="family">Families</option>
                  </select>
                </label>
              )}
              <label title="Cards born within this many years of each other share a row">
                Years per row{" "}
                <input
                  type="number"
                  min={1}
                  value={yearsText}
                  onChange={(e) => setYearsText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") shuffle();
                  }}
                />
              </label>
              <button title="Tidy the Bloodline with these choices" className="bl-shuffle-go" onClick={shuffle} disabled={!cards.length}>
                Shuffle
              </button>
            </div>
          )}
        </span>
        {gridTick}
      </div>
      <CardSearch
        calendar={calendar}
        cards={cards}
        shown={(card) => shownCard(card, chOf(card))}
        input={searchBox}
        onPick={(id) => {
          centre(id);
          setFound(id);
        }}
      />
      {openCard && (
        <div
          className="bl-open"
          role="dialog"
          aria-label="Card"
          style={{ ...openStyle(openCard), position: "absolute" }}
        >
          {openCard.article_id ? (
            <LinkLine
              ch={chOf(openCard)}
              onOpen={onOpenArticle}
              onUnlink={() => unlink(openCard)}
            />
          ) : (
            <LinkPicker
              characters={characters}
              taken={taken}
              onPick={(link) => onLinkArticle(openCard.id, link)}
            />
          )}
          <CardFields
            calendar={calendar}
            card={shownCard(openCard, chOf(openCard))}
            owned={openCard.article_id ? ownOf(openCard) : undefined}
            onRevert={(f) => revert(openCard, f)}
            onChange={(change) => edit(openCard, change)}
          />
          <FamilyList
            card={openCard.id}
            lines={lines}
            nameOf={nameOf}
            onChange={onLineChange}
            onRemove={onLineRemove}
          />
          <div className="bl-colour-row">
            <span>Colour</span>
            <div className="bl-colours" role="radiogroup" aria-label="Card colour">
              {[null, ...CARD_COLOURS].map((c) => {
                const name = c ? c.name : null;
                const on = (openCard.colour ?? null) === name;
                return (
                  <button
                    key={name ?? "plain"}
                    role="radio"
                    aria-checked={on}
                    aria-label={name ?? "plain"}
                    title={name ? name[0].toUpperCase() + name.slice(1) : "Plain (no colour)"}
                    className={c ? (on ? "on" : "") : on ? "plain on" : "plain"}
                    style={c ? { background: c.edge } : undefined}
                    onClick={() => onChange(openCard.id, { colour: name })}
                  />
                );
              })}
            </div>
          </div>
          {openCard.article_id && chOf(openCard)?.image && (
            <label className="bl-tick">
              <input
                type="checkbox"
                checked={!!openCard.picture}
                onChange={(e) => onChange(openCard.id, { picture: e.target.checked ? 1 : 0 })}
              />{" "}
              Show the article's main picture
            </label>
          )}
          <div className="choices">
            <button title="Move this Card to the Trash (or select it and press Delete)" onClick={() => trash(openCard.id)}>Delete</button>
          </div>
        </div>
      )}
      {adding && (
        <NewCard
          calendar={calendar}
          characters={characters}
          taken={taken}
          onCancel={() => setAdding(null)}
          onCreate={(card, link) => {
            const id = onCreate(card, link, adding.x, adding.y);
            undoShuffle.current = [...undoShuffle.current, { created: id }].slice(-UNDO_STEPS);
            setAdding(null);
          }}
        />
      )}
      {newLine && (
        <NewLine
          parent={nameOf(newLine.parent)}
          child={nameOf(newLine.child)}
          start={newLine.start}
          onSwap={() =>
            setNewLine({
              ...newLine,
              parent: newLine.child,
              child: newLine.parent,
              from: newLine.to,
              to: newLine.from,
            })
          }
          onCancel={() => setNewLine(null)}
          onLink={(relationship, back) => {
            onLine(newLine.parent, newLine.child, relationship, back, newLine.from, newLine.to);
            setNewLine(null);
          }}
        />
      )}
    </div>
  );
}

// ---- The page ----

export default function Bloodlines({
  project,
  bloodlines,
  setBloodlines,
  cards,
  setCards,
  calendar,
  save,
  remember,
  chosenId,
  setChosenId,
  characters,
  pictureOf,
  onCreateCharacter,
  onOpenArticle,
  focus,
  onFocused,
  lines,
  setLines,
  onFamily,
  familyOf,
  onFamilyRemove,
  trashButton,
}: {
  // The Trash button, at the very bottom of the list.
  trashButton?: React.ReactNode;
  // Family lines, in every Project.
  lines: LineRow[];
  setLines: (change: (list: LineRow[]) => LineRow[]) => void;
  // A line between two linked Cards also goes in the articles' Family fields
  // (replacing "was" there, if given).
  onFamily: (parent: string, child: string, relationship: string, back: string, was?: string) => void;
  // What the articles say, with the first as the parent end (null: nothing), and
  // removing any link between the two.
  familyOf: (parent: string, child: string) => Words | null;
  onFamilyRemove: (parent: string, child: string) => void;
  // This Project's articles, as Cards see them.
  characters: Character[];
  pictureOf: (image: string) => React.ReactNode;
  // Makes a title-only Characters article and gives back its ID.
  onCreateCharacter: (title: string) => string;
  // An Unsorted article picked for a Card becomes a Character.
  onOpenArticle: (id: string) => void;
  // A Card to show, chosen from an article.
  focus: string | null;
  onFocused: () => void;
  project: string;
  bloodlines: BloodlineRow[];
  setBloodlines: (change: (list: BloodlineRow[]) => BloodlineRow[]) => void;
  cards: CardRow[];
  setCards: (change: (list: CardRow[]) => CardRow[]) => void;
  // The applied data of the calendar in use.
  calendar: string | null;
  save: (sql: string, values: (string | number | null)[]) => void;
  // Saves where you are, which isn't an edit.
  remember: (id: string, view: string) => void;
  // The Bloodline shown, kept by the app so it can be reopened next time.
  chosenId: string | null;
  setChosenId: (id: string | null) => void;
}) {
  const mine = bloodlines.filter((b) => b.project_id === project);
  const row = mine.find((b) => b.id === chosenId) ?? mine[0];
  const cal = useMemo(() => {
    const c = calendar ? readCalendar(calendar) : null;
    return c && c.months.some((month) => (month.days ?? 0) > 0) ? c : null;
  }, [calendar]);
  const [renaming, setRenaming] = useState(false);
  // While choosing Bloodlines to delete: the ticked ones. And whether the
  // box asking to confirm is up.
  const [picking, setPicking] = useState<Set<string> | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Esc stops choosing. So does changing Project.
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) setPicking(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking]);
  useEffect(() => setPicking(null), [project]);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);

  function add() {
    const names = new Set(mine.map((b) => b.name));
    let name = "New Bloodline";
    for (let n = 2; names.has(name); n++) name = `New Bloodline ${n}`;
    const made: BloodlineRow = { id: crypto.randomUUID(), project_id: project, name, view: null };
    save("INSERT INTO bloodlines (id, project_id, name) VALUES ($1, $2, $3)", [made.id, project, name]);
    setBloodlines((list) => [...list, made]);
    setChosenId(made.id);
    setRenaming(true);
  }

  function rename(id: string, name: string) {
    setBloodlines((list) => list.map((b) => (b.id === id ? { ...b, name } : b)));
    save("UPDATE bloodlines SET name = $1 WHERE id = $2", [name, id]);
  }

  function finishRenaming() {
    if (row && !row.name.trim()) rename(row.id, "Untitled Bloodline");
    setRenaming(false);
  }

  const here = cards.filter((c) => c.bloodline_id === row?.id && !c.deleted_at);
  // Lines to a Card in the Trash are hidden until it's restored.
  const hereIds = new Set(here.map((c) => c.id));
  const hereLines = lines.filter((l) => hereIds.has(l.parent_id) && hereIds.has(l.child_id));

  // The article a link names: picked, or made.
  function articleFor(link: NewLink): string | null {
    if (!link) return null;
    if ("create" in link) return onCreateCharacter(link.create);
    return link.article;
  }

  function addCard(
    bloodline: string,
    card: Pick<CardRow, "name" | "born" | "died" | "summary">,
    link: NewLink,
    x: number,
    y: number
  ): string {
    const article_id = articleFor(link);
    // A linked Card also keeps a copy of what it shows, just in case.
    const ch = article_id ? characters.find((a) => a.id === article_id) : undefined;
    const start = ch
      ? { name: ch.name, born: ch.born, died: ch.died, summary: ch.summary }
      : link && "create" in link
        ? { name: link.create, born: "", died: "", summary: "" }
        : card;
    const made: CardRow = {
      id: crypto.randomUUID(),
      project_id: project,
      bloodline_id: bloodline,
      ...start,
      x,
      y,
      deleted_at: null,
      article_id,
      own: article_id ? "[]" : null,
      picture: 1,
      colour: null,
    };
    save(
      `INSERT INTO bl_cards (${CARD_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [made.id, project, bloodline, made.name, made.born, made.died, made.summary, x, y, null, article_id, made.own, 1, null]
    );
    setCards((list) => [...list, made]);
    return made.id;
  }

  // Both ends' articles, when both Cards are linked.
  function articlesOf(parent: string, child: string) {
    const p = cards.find((c) => c.id === parent)?.article_id;
    const c = cards.find((x) => x.id === child)?.article_id;
    return p && c ? { p, c } : null;
  }
  function addLine(bloodline: string, parent: string, child: string, relationship: string, back: string, from: End, to: End) {
    const made: LineRow = {
      id: crypto.randomUUID(),
      project_id: project,
      bloodline_id: bloodline,
      parent_id: parent,
      child_id: child,
      relationship,
      from_end: from,
      to_end: to,
    };
    save(`INSERT INTO bl_lines (${LINE_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [
      made.id,
      project,
      bloodline,
      parent,
      child,
      relationship,
      from,
      to,
    ]);
    setLines((list) => [...list, made]);
    const ends = articlesOf(parent, child);
    if (ends) onFamily(ends.p, ends.c, relationship, back);
  }
  function changeLine(id: string, relationship: string, back: string) {
    const line = lines.find((l) => l.id === id);
    if (!line) return;
    save("UPDATE bl_lines SET relationship = $1 WHERE id = $2", [relationship, id]);
    setLines((list) => list.map((l) => (l.id === id ? { ...l, relationship } : l)));
    const ends = articlesOf(line.parent_id, line.child_id);
    if (ends) onFamily(ends.p, ends.c, relationship, back, line.relationship);
  }
  // A line whose articles list each other: asked first, then removed from the
  // articles too.
  const [removing, setRemoving] = useState<{ id: string; parent: string; child: string; as: Words } | null>(
    null
  );
  function removeLine(id: string) {
    const line = lines.find((l) => l.id === id);
    const ends = line ? articlesOf(line.parent_id, line.child_id) : null;
    if (ends) {
      const said = familyOf(ends.p, ends.c);
      const back = said ? null : familyOf(ends.c, ends.p);
      if (said) {
        setRemoving({ id, parent: ends.p, child: ends.c, as: said });
        return;
      }
      if (back) {
        setRemoving({ id, parent: ends.c, child: ends.p, as: back });
        return;
      }
    }
    dropLine(id);
  }
  function dropLine(id: string) {
    save("DELETE FROM bl_lines WHERE id = $1", [id]);
    setLines((list) => list.filter((l) => l.id !== id));
  }
  const titleOf = (id: string) => characters.find((a) => a.id === id)?.title || "Untitled";

  // Linking a plain Card: the article's details take over.
  function linkCard(id: string, link: NewLink) {
    const article_id = articleFor(link);
    if (article_id) changeCard(id, { article_id, own: "[]", picture: 1 });
  }

  // Saves each change as it's made.
  function changeCard(id: string, change: CardChange) {
    const keys = Object.keys(change) as (keyof CardChange)[];
    if (!keys.length) return;
    setCards((list) => list.map((c) => (c.id === id ? { ...c, ...change } : c)));
    save(
      `UPDATE bl_cards SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => change[k] ?? null), id]
    );
  }

  // Deleted Cards go to the Trash.
  function trashCard(id: string) {
    const deletedAt = new Date().toISOString();
    save("UPDATE bl_cards SET deleted_at = $1 WHERE id = $2", [deletedAt, id]);
    setCards((list) => list.map((c) => (c.id === id ? { ...c, deleted_at: deletedAt } : c)));
  }

  function restoreCard(id: string) {
    save("UPDATE bl_cards SET deleted_at = NULL WHERE id = $1", [id]);
    setCards((list) => list.map((c) => (c.id === id ? { ...c, deleted_at: null } : c)));
  }

  // "Name (copy)", or "(copy 2)" and so on if that's taken.
  function copyName(name: string) {
    const names = new Set(mine.map((x) => x.name));
    // A copy of a copy is numbered, not "(copy) (copy)".
    const base = `${name.replace(/ \(copy( \d+)?\)$/, "").trim() || "Untitled Bloodline"} (copy`;
    let made = `${base})`;
    for (let n = 2; names.has(made); n++) made = `${base} ${n})`;
    return made;
  }

  // Saves a row with every field it has.
  function insert(table: string, row: Record<string, unknown>) {
    const keys = Object.keys(row);
    save(
      `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
      keys.map((k) => (row[k] ?? null) as string | number | null)
    );
  }

  // Swaps old IDs for new ones wherever they appear in a saved view.
  function remap(view: string | null, ids: Map<string, string>) {
    if (!view) return view;
    let out = view;
    for (const [was, now] of ids) out = out.split(was).join(now);
    return out;
  }

  // Copies the open Bloodline: its Cards (not those in the Trash) and its
  // lines, then opens the copy.
  function duplicate() {
    if (!row) return;
    const ids = new Map<string, string>();
    const copied = here.map((c) => {
      const id = crypto.randomUUID();
      ids.set(c.id, id);
      return { ...c, id };
    });
    const made: BloodlineRow = {
      id: crypto.randomUUID(),
      project_id: project,
      name: copyName(row.name),
      view: remap(row.view, ids),
    };
    insert("bloodlines", made);
    const newCards = copied.map((c) => ({ ...c, bloodline_id: made.id }));
    for (const c of newCards) insert("bl_cards", c);
    const newLines = lines
      .filter((l) => l.bloodline_id === row.id && ids.has(l.parent_id) && ids.has(l.child_id))
      .map((l) => ({
        ...l,
        id: crypto.randomUUID(),
        bloodline_id: made.id,
        parent_id: ids.get(l.parent_id)!,
        child_id: ids.get(l.child_id)!,
      }));
    for (const l of newLines) insert("bl_lines", l);
    setBloodlines((list) => [...list, made]);
    setCards((list) => [...list, ...newCards]);
    setLines((list) => [...list, ...newLines]);
    setRenaming(false);
    setChosenId(made.id);
  }

  // Deletes the ticked Bloodlines for good.
  function removeMany(ids: string[]) {
    for (const id of ids) save("DELETE FROM bloodlines WHERE id = $1", [id]);
    const gone = new Set(ids);
    setBloodlines((list) => list.filter((b) => !gone.has(b.id)));
    // The database removes their Cards itself.
    setCards((list) => list.filter((c) => !gone.has(c.bloodline_id)));
    if (row && gone.has(row.id)) setChosenId(null);
    setPicking(null);
    setDeleting(false);
  }

  return (
    <div className="bloodlines">
      <div className="bl-list">
        <button title="Start a new, empty Bloodline" className="new" disabled={!!picking} onClick={add}>
          New Bloodline
        </button>
        {row && (
          <button title="Change this Bloodline's name" className="new" disabled={!!picking} onClick={() => setRenaming(true)}>
            Rename Bloodline
          </button>
        )}
        {row && (
          <button title="Make a copy of this Bloodline" className="new" disabled={!!picking} onClick={duplicate}>
            Duplicate Bloodline
          </button>
        )}
        <div className="bl-names">
          {mine.map((b) => {
            const ticked = !!picking?.has(b.id);
            return (
              !picking && renaming && b.id === row?.id ? (
                <input
                  key={b.id}
                  className="bl-name"
                  aria-label="Bloodline name"
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  value={b.name}
                  onChange={(e) => rename(b.id, e.target.value)}
                  onBlur={finishRenaming}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") finishRenaming();
                  }}
                />
              ) : (
                <button
                  key={b.id}
                  className={(b.id === row?.id ? "item selected" : "item") + (picking ? " picking" : "")}
                  aria-pressed={picking ? ticked : undefined}
                  onClick={() => {
                    if (picking) {
                      setPicking((set) => {
                        const now = new Set(set);
                        if (now.has(b.id)) now.delete(b.id);
                        else now.add(b.id);
                        return now;
                      });
                      return;
                    }
                    setRenaming(false);
                    setChosenId(b.id);
                  }}
                >
                  {picking && (
                    <input type="checkbox" tabIndex={-1} aria-hidden="true" checked={ticked} readOnly />
                  )}
                  {b.name || "Untitled Bloodline"}
                </button>
              )
            );
          })}
        </div>
        {picking ? (
          <div className="list-actions bl-delete">
            <button title="Delete the ticked Bloodlines (asks first)" className="new" disabled={!picking.size} onClick={() => setDeleting(true)}>
              Delete {picking.size || ""}
            </button>
            <button className="new" onClick={() => setPicking(null)}>
              Cancel
            </button>
          </div>
        ) : (
          row && (
            <button
              className="new bl-delete"
              title="Choose Bloodlines to delete"
              onClick={() => {
                setRenaming(false);
                setPicking(new Set([row.id]));
              }}
            >
              Delete Bloodline
            </button>
          )
        )}
        {trashButton}
      </div>
      {!row ? (
        <p>No Bloodlines yet.</p>
      ) : (
        <Canvas
          key={row.id}
          calendar={cal}
          saved={row.view}
          onMove={(view) => remember(row.id, view)}
          cards={here}
          onCreate={(card, link, x, y) => addCard(row.id, card, link, x, y)}
          onChange={changeCard}
          onDelete={trashCard}
          onRestore={restoreCard}
          characters={characters}
          pictureOf={pictureOf}
          onLinkArticle={linkCard}
          onOpenArticle={onOpenArticle}
          focus={focus}
          onFocused={onFocused}
          lines={hereLines}
          familyOf={familyOf}
          onLine={(parent, child, relationship, back, from, to) =>
            addLine(row.id, parent, child, relationship, back, from, to)
          }
          onLineChange={changeLine}
          onLineRemove={removeLine}
          grid={gridOn(row.view)}
          years={yearsOn(row.view)}
          locked={lockedOn(row.view)}
          onLock={(ids, lock) => {
            let was: Record<string, unknown> = {};
            try {
              was = row.view ? JSON.parse(row.view) : {};
            } catch {
              // An unreadable view: start afresh.
            }
            const now = new Set(lockedOn(row.view));
            for (const id of ids) lock ? now.add(id) : now.delete(id);
            // Only Cards still on this Bloodline stay in the list.
            remember(row.id, JSON.stringify({ ...was, locked: [...now].filter((id) => hereIds.has(id)) }));
          }}
          lastLayout={layoutOn(row.view).layout}
          lastLevel={layoutOn(row.view).level}
          onShuffleSet={(years, layout, level) => {
            let was: Record<string, unknown> = {};
            try {
              was = row.view ? JSON.parse(row.view) : {};
            } catch {
              // An unreadable view: start afresh.
            }
            remember(row.id, JSON.stringify({ ...was, years, layout, level }));
          }}
          gridTick={
            <label className="bl-grid-tick" title="Cards snap to columns and to one row per generation">
              <input
                type="checkbox"
                checked={gridOn(row.view)}
                onChange={(e) => {
                  let was: Record<string, unknown> = {};
                  try {
                    was = row.view ? JSON.parse(row.view) : {};
                  } catch {
                    // An unreadable view: start afresh.
                  }
                  remember(row.id, JSON.stringify({ ...was, grid: e.target.checked }));
                }}
              />{" "}
              Snap to grid
            </label>
          }
        />
      )}
      {removing && (
        <dialog ref={showAsModal} onClose={() => setRemoving(null)}>
          <p>
            Remove this line? <strong>{titleOf(removing.parent)}</strong> ({removing.as.word}) and{" "}
            <strong>{titleOf(removing.child)}</strong> ({removing.as.back}) will also be taken out of each
            other's Relationships field.
          </p>
          <div className="choices">
            <button autoFocus onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button
              onClick={() => {
                dropLine(removing.id);
                onFamilyRemove(removing.parent, removing.child);
                setRemoving(null);
              }}
            >
              Remove
            </button>
          </div>
        </dialog>
      )}
      {deleting && picking && picking.size > 0 && (() => {
        const going = mine.filter((b) => picking.has(b.id));
        const gone = new Set(going.map((b) => b.id));
        const count = cards.filter((c) => gone.has(c.bloodline_id) && !c.deleted_at).length;
        return (
          <dialog ref={showAsModal} onClose={() => { setDeleting(false); setPicking(null); }}>
            <p>
              {going.length === 1
                ? `Delete the Bloodline "${going[0].name || "Untitled Bloodline"}"?`
                : `Delete these ${going.length} Bloodlines?`}
            </p>
            {going.length > 1 && (
              <ul className="bl-going">
                {going.map((b) => (
                  <li key={b.id}>{b.name || "Untitled Bloodline"}</li>
                ))}
              </ul>
            )}
            {count > 0 && (
              <p>
                {going.length === 1 ? "Its" : "Their"} Cards go with {going.length === 1 ? "it" : "them"} ({count}).
              </p>
            )}
            <p>This action cannot be undone.</p>
            <div className="choices">
              <button autoFocus onClick={() => { setDeleting(false); setPicking(null); }}>
                Cancel
              </button>
              <button onClick={() => removeMany(going.map((b) => b.id))}>
                {going.length === 1 ? "Delete Bloodline" : `Delete ${going.length} Bloodlines`}
              </button>
            </div>
          </dialog>
        );
      })()}
    </div>
  );
}