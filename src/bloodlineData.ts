// Bloodlines' plain helpers (no screens), kept apart from Bloodlines.tsx so
// the page can reload in place while developing.
import { type Calendar, slotOf } from "./Calendars";
import { LAYOUTS, type ShuffleLayout, type ShuffleLevel } from "./shuffle";
import type { CardRow, Character, Spot } from "./Bloodlines";

export const CARD_COLUMNS =
  "id, project_id, bloodline_id, name, born, died, summary, x, y, deleted_at, article_id, own, picture, colour";

export const LINE_COLUMNS =
  "id, project_id, bloodline_id, parent_id, child_id, relationship, from_end, to_end";

// The details a linked Card follows from its article until changed on the Card.
export const FOLLOWS = ["name", "born", "died", "summary"] as const;
export type Follow = (typeof FOLLOWS)[number];

export function ownOf(card: CardRow): Follow[] {
  try {
    const list = JSON.parse(card.own ?? "[]");
    return Array.isArray(list) ? list.filter((f) => (FOLLOWS as readonly string[]).includes(f)) : [];
  } catch {
    return [];
  }
}

// What a Card shows: its own details, or its article's where it follows them.
export function shownCard(card: CardRow, ch: Character | undefined) {
  if (!card.article_id || !ch) {
    return { name: card.name, born: card.born, died: card.died, summary: card.summary, image: null as string | null };
  }
  const own = ownOf(card);
  const pick = (f: Follow) => (own.includes(f) ? card[f] : ch[f]);
  return {
    name: pick("name"),
    born: pick("born"),
    died: pick("died"),
    summary: pick("summary"),
    image: card.picture ? ch.image : null,
  };
}

export const GRID_COL = 105;
export const GRID_ROW = 350;

// Whether a Bloodline snaps to the grid (on unless turned off).
export function gridOn(saved: string | null) {
  try {
    return (saved ? JSON.parse(saved).grid : undefined) !== false;
  } catch {
    return true;
  }
}

// A date as its year only ("3A 412"), to keep Cards small.
function yearOf(c: Calendar | null, value: string): string {
  if (!value) return "";
  if (!c) return "?";
  const slot = slotOf(c, value);
  if (slot.kind !== "date") return "?";
  const age = c.ages.find((a) => a.id === slot.date.age);
  const label = age ? age.label || age.name : "";
  return `${label ? `${label} ` : ""}${slot.date.year}`;
}

// The Card's date line: "b. 412 – d. 470".
export function lifeOf(c: Calendar | null, card: Pick<CardRow, "born" | "died">): string {
  const born = yearOf(c, card.born);
  const died = yearOf(c, card.died);
  return [born && `b. ${born}`, died && `d. ${died}`].filter(Boolean).join(" – ");
}

// Shuffle's years per row, kept with the Bloodline's view (20 unless set).
export const SHUFFLE_YEARS = 20;
export function yearsOn(saved: string | null) {
  try {
    const n = saved ? JSON.parse(saved).years : undefined;
    return typeof n === "number" && n >= 1 ? n : SHUFFLE_YEARS;
  } catch {
    return SHUFFLE_YEARS;
  }
}

// Shuffle's last-picked layout (and Scattered's level), kept with the view.
export function layoutOn(saved: string | null): { layout: ShuffleLayout; level: ShuffleLevel } {
  let layout: ShuffleLayout = "standard";
  let level: ShuffleLevel = "dynasty";
  try {
    const v = saved ? JSON.parse(saved) : {};
    if (LAYOUTS.some((l) => l.id === v.layout)) layout = v.layout;
    if (["dynasty", "lineage", "family"].includes(v.level)) level = v.level;
  } catch {
    // An unreadable view: the defaults.
  }
  return { layout, level };
}

// The Bloodline's "centre": a + on the canvas, set when the Bloodline is first
// opened, snapped to the grid. Kept with the view.
export function originOn(saved: string | null): Spot | null {
  try {
    const o = saved ? JSON.parse(saved).origin : undefined;
    return o && typeof o.x === "number" && typeof o.y === "number" ? { x: o.x, y: o.y } : null;
  } catch {
    return null;
  }
}

// Cards locked against Shuffle, kept with the Bloodline's view.
export function lockedOn(saved: string | null): string[] {
  try {
    const v = saved ? JSON.parse(saved).locked : undefined;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}