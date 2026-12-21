import { folded, spans, Marked } from "./searchText";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type Age,
  type Calendar,
  compareDates,
  type DateParts,
  DateEntry,
  daysOfYear,
  formatDate,
  fromCount,
  fromPresent,
  readCalendar,
  slotOf,
  storeDate,
  toCount,
  yearLength,
  yearsBetween,
} from "./Calendars";
import "./Timelines.css";
import { LinkTextBox, RelabelButton } from "./LinkText";
import { edgeLoop } from "./edgeScroll";

// A Project's Timelines. "view" is where you were: the scroll and zoom, as JSON.
export type TimelineRow = {
  id: string;
  project_id: string;
  name: string;
  view: string | null;
  // Its columns, in order, as JSON. Null: just the first one.
  columns: string | null;
};

// A column of a Timeline: Events sit in one, side by side with others.
export type Column = { id: string; name: string; width: number; pinned: boolean };

const RULER_PX = 110;
// A Card at its widest, and the room a column needs around it.
const CARD_PX = 220;
const CARD_ROOM_PX = 26;
// Widest a column can be made: one Card at its widest (stacking adds more).
const MAX_COLUMN_PX = CARD_PX + CARD_ROOM_PX;
const COLUMN_PX = MAX_COLUMN_PX;
// Narrowest a column can be: one Card.
const MIN_COLUMN_PX = 150;
// Most characters of text on a Card.
export const NOTE_MAX = 150;
// Room after the last column for the "+ Column" button.
const ADD_PX = 110;
// A Card's header (title and date): also the height of a Card with no end.
const HEAD_PX = 38;
// How far right each stacked Card sits from the one beneath, and the most steps.
const INDENT_PX = 16;
const MAX_INDENT = 6;

// An Event as drawn: "y" is its date, "endY" its end (if drawn); "top" and
// "bottom" are the Card's edges, which may be nudged down to show a header
// beneath. "depth" is how many Cards it is stacked on.
type Placed = {
  event: EventRow;
  y: number;
  endY: number | null;
  top: number;
  bottom: number;
  // It has an end that can't be drawn (past what is shown of its Age).
  unended: boolean;
  // Its top is above the screen: its header is kept in view at the top.
  cut: boolean;
  // Slid down to show a header beneath.
  nudged: boolean;
  // Height its contents need.
  need: number;
  // Too crowded for its text and picture: shows just its title and date.
  compact: boolean;
  // A bundle: Events too crowded to show one by one (the first is "event").
  bundle?: { event: EventRow; y: number; when: string }[];
  when: string;
  column: string;
  depth: number;
};

// Stacks a column's overlapping Cards: longest at the bottom, each one on top
// nudged right. Gives them back bottom first.
function stack(list: Placed[]): Placed[] {
  const span = (p: Placed) => p.bottom - p.top;
  const order = [...list].sort(
    (a, b) => span(b) - span(a) || a.top - b.top || a.event.id.localeCompare(b.event.id)
  );
  // A shorter Card that starts higher would hide a longer one's header: the
  // longer one goes on top of it instead.
  for (let guard = 0; guard < 500; guard++) {
    let moved = false;
    for (let j = 1; j < order.length && !moved; j++) {
      for (let i = 0; i < j; i++) {
        const lo = order[i];
        const hi = order[j];
        if (hi.top < lo.top - 1 && hi.bottom > lo.top + 1) {
          order.splice(i, 1);
          order.splice(j, 0, lo);
          moved = true;
          break;
        }
      }
    }
    if (!moved) break;
  }
  // A Card starting by another's header slides down just enough to show it.
  order.forEach((hi, j) => {
    for (let guard = 0; guard < 50; guard++) {
      const under = order
        .slice(0, j)
        .find((lo) => hi.top >= lo.top - 1 && hi.top < lo.top + HEAD_PX);
      if (!under) break;
      hi.top = under.top + HEAD_PX;
      hi.nudged = true;
      hi.bottom = Math.max(hi.bottom, hi.top + hi.need);
    }
  });
  order.forEach((hi, j) => {
    hi.depth = 0;
    for (const lo of order.slice(0, j)) {
      if (lo.top < hi.bottom && lo.bottom > hi.top) hi.depth = Math.max(hi.depth, lo.depth + 1);
    }
  });
  return order;
}

// A Timeline's columns. One made before columns existed has just one.
export function columnsOf(row: TimelineRow): Column[] {
  try {
    const list = row.columns ? (JSON.parse(row.columns) as Column[]) : null;
    if (Array.isArray(list) && list.length) return list;
  } catch {
    // Unreadable: start again with one column.
  }
  return [{ id: "first", name: "Events", width: COLUMN_PX, pinned: false }];
}

// The column an Event shows in: its own, or the first if that one is gone.
function columnOf(columns: Column[], event: EventRow): Column {
  return columns.find((c) => c.id === event.column_id) ?? columns[0];
}

// An Event on one Timeline. "starts" and "ends" are stored dates, as Born and
// Died are; "ends" can also be "present", or null for a single moment.
export type EventRow = {
  id: string;
  project_id: string;
  timeline_id: string;
  title: string;
  starts: string;
  ends: string | null;
  summary: string;
  deleted_at: string | null;
  // Its column; null (or a column since deleted) means the first.
  column_id: string | null;
  // A little text shown on its Card, and a picture from the Gallery.
  note: string;
  image_id: string | null;
  // 1: an Event with an end has a Card as long as it lasts. 0: a plain Card.
  full_length: number;
  // 1: always show its links; its whole chain of links; spotlight that chain.
  show_links: number;
  show_chain: number;
  spotlight: number;
  // The Card's colour (a name from CARD_COLOURS); null is plain, with a blue edge.
  colour: string | null;
  // Set when the Event was made from an article's dates ("Add to Timeline"):
  // "<article id>|pair" for its Start and End, "<article id>|<field key>" for
  // one of its Events. Its dates then follow the article's, both ways.
  source: string | null;
};

// Colours a Card can have: its edge, and a lighter wash for its body. (No colour: plain.)
export const CARD_COLOURS: { name: string; edge: string; wash: string }[] = [
  { name: "blue", edge: "#3a8fd0", wash: "#3a8fd022" },
  { name: "red", edge: "#d64545", wash: "#d6454522" },
  { name: "yellow", edge: "#d4a91c", wash: "#d4a91c2e" },
  { name: "green", edge: "#3aa35a", wash: "#3aa35a22" },
  { name: "orange", edge: "#e07b28", wash: "#e07b2826" },
  { name: "purple", edge: "#8e5bc9", wash: "#8e5bc922" },
];
// A Card's colours, as style settings its edges and body use.
export function tint(colour: string | null): React.CSSProperties {
  const c = CARD_COLOURS.find((x) => x.name === colour);
  return c ? ({ "--tint": c.edge, "--wash": c.wash } as React.CSSProperties) : {};
}

// A link between an Event and an article.
// label: the text the link shows instead of the article's title (21 Dec 2026).
export type EventLink = { event_id: string; article_id: string; label?: string };

// How far an arrow's ends lean up or down, for Cards "across" apart sideways
// and "down" apart in time: none while there's room to curve, more as the drop
// outgrows the gap.
function slant(across: number, down: number): number {
  const lean = Math.max(0, Math.abs(down) - 2 * across) / 3;
  return Math.sign(down) * Math.min(lean, Math.abs(down) / 3);
}

// A link from one Event to another, drawn as a labelled arrow: "from" caused "to".
export type EventRelation = { id: string; from_id: string; to_id: string; label: string; always_show: number };
export type RelationChange = Partial<Pick<EventRelation, "label" | "always_show">>;

// The labels offered for links between Events. Any other can be typed.
export const RELATION_LABELS = ["caused", "led to", "preceded", "influenced", "was part of", "is related to"];
// Most characters in a label typed by hand.
const LABEL_MAX = 40;
const labelOf = (r: EventRelation) => r.label.trim() || "is linked to";

// What the open Card does with links to other Events.
type Relating = {
  // Links whose Events are both on this Timeline and out of the Trash.
  relations: EventRelation[];
  titleOf: (id: string) => string;
  onRelation: (id: string, change: RelationChange) => void;
  // Changes an Event's "always show" and spotlight ticks.
  onEvent: (id: string, change: EventChange) => void;
  onUnrelate: (id: string) => void;
  // "Link to…": the next Event clicked is the other end.
  onStart: (from: string) => void;
  // Brings an Event into view and opens it.
  onJump: (id: string) => void;
  // The Events whose Spotlight lights this one.
  spotBy: (id: string) => string[];
};

// What an Event's Card needs to know about an article. "names" are those it
// can be found by: its title and any other names.
export type ArticleChoice = {
  id: string;
  title: string;
  type: string | null;
  deleted_at: string | null;
  names: string[];
};

// Pictures on Cards. "show" draws one (nothing if it's gone or in the Trash);
// "pick" lets you choose a file, adds it to the Gallery and gives back its ID.
export type Pictures = {
  show: (id: string) => React.ReactNode;
  pick: () => Promise<string | null>;
};

// What the open Card does with articles.
type Linking = {
  articles: ArticleChoice[];
  eventLinks: EventLink[];
  onLink: (event: string, article: string) => void;
  onUnlink: (event: string, article: string) => void;
  // Makes a title-only article, giving back its ID.
  onCreateArticle: (title: string) => string;
  onOpenArticle: (id: string) => void;
  onLabel: (event: string, article: string, text: string) => void; // "" shows the title
};

// One of an Event's linked articles: its text (or title), and a pencil to change it.
function LinkedArticle({ event, a, linking }: { event: string; a: ArticleChoice; linking: Linking }) {
  const [relabelling, setRelabelling] = useState(false);
  const title = a.title || "Untitled";
  const label = linking.eventLinks.find((l) => l.event_id === event && l.article_id === a.id)?.label ?? "";
  if (relabelling) {
    return (
      <LinkTextBox
        title={title}
        shown={label}
        onDone={(text) => {
          setRelabelling(false);
          if (text !== null && text !== label) linking.onLabel(event, a.id, text);
        }}
      />
    );
  }
  return (
    <>
      <button className="jump" data-article={a.id} onClick={() => linking.onOpenArticle(a.id)}>
        {label || title}
      </button>
      <RelabelButton title={title} onClick={() => setRelabelling(true)} />
    </>
  );
}

// A date without its weekday, to keep Cards small.
export function shortDate(c: Calendar, d: DateParts): string {
  const age = c.ages.find((a) => a.id === d.age);
  const label = age ? age.label || age.name : "";
  const month = c.months[d.month]?.name || `Month ${d.month + 1}`;
  const extra = d.extra ? c.extras.find((x) => x.id === d.extra) : null;
  const day = d.extra ? `${extra?.name || "Extra day"},` : `${d.day}`;
  return `${day} ${month}, ${label ? `${label} ` : ""}${d.year}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// How long an Event lasts: "3 years, 12 days". Null if the end is before the start.
function lengthOf(c: Calendar, from: DateParts, to: DateParts, ongoing: boolean): string | null {
  if (compareDates(c, to, from) < 0) return null;
  const years = yearsBetween(c, from, to);
  if (years === null) return "Unknown: it crosses a Lost Age, or an Age with no last year";
  // Days left over after the whole years, where they can be counted.
  let rest: number | null = null;
  if (from.age === to.age) {
    const a = toCount(c, { ...from, year: from.year + years });
    const b = toCount(c, to);
    if (a !== null && b !== null && b >= a) rest = b - a;
  }
  const words: string[] = [];
  if (years > 0) words.push(plural(years, "year"));
  if (rest !== null && rest > 0) words.push(plural(rest, "day"));
  if (!words.length) words.push(rest === 0 ? "Within one day" : "Under a year");
  return words.join(", ") + (ongoing ? " so far" : "");
}

// Fields of an Event that are edited on its Card.
export type EventChange = Partial<
  Pick<EventRow, "title" | "starts" | "ends" | "summary" | "column_id" | "note" | "image_id" | "full_length" | "show_links" | "show_chain" | "spotlight" | "colour">
>;

// ---- Time as a column ----
// A Timeline is a stack of parts, oldest first. An Age is as tall as its days
// at the current zoom. A Lost Age, or a note, is a band of fixed height.

type Part =
  | { key: string; band: false; age: Age | null; days: number }
  | { key: string; band: true; text: string; px: number };

// A place in the stack: a part, and days into it (for a band, 0 to 1).
type Spot = { i: number; at: number };

const LOST_PX = 72;
const NOTE_PX = 40;
// Years drawn for an earlier Age that has no last year.
const OPEN_YEARS = 100;
// Zoom, in pixels per day.
const MAX_ZOOM = 80;
const MIN_ZOOM = 0.00005;
const START_ZOOM = 0.5;

function model(c: Calendar) {
  const cache = new Map<string, number>();
  // Days from the start of an Age to the start of one of its years.
  function yearStart(age: Age | null, year: number): number {
    const key = `${age?.id ?? ""}/${year}`;
    let n = cache.get(key);
    if (n === undefined) {
      const day = daysOfYear(c, year)[0];
      n = toCount(c, { ...day, age: age?.id ?? null, year }) ?? 0;
      if (cache.size > 5000) cache.clear();
      cache.set(key, n);
    }
    return n;
  }
  // The average year, for judging how far apart lines will fall.
  let sum = 0;
  for (let y = 1; y <= 400; y++) sum += yearLength(c, y);
  const average = sum / 400;
  // The year holding a day of an Age.
  function yearAt(age: Age | null, day: number): number {
    const first = age?.first ?? 1;
    let year = Math.max(first, first + Math.floor(day / average));
    while (year > first && yearStart(age, year) > day) year--;
    while (yearStart(age, year + 1) <= day) year++;
    return year;
  }

  const parts: Part[] = [];
  if (!c.ages.length) parts.push({ key: "all", band: false, age: null, days: Infinity });
  c.ages.forEach((age, i) => {
    const name = age.name || `Age ${i + 1}`;
    if (age.lost) {
      parts.push({ key: age.id, band: true, text: age.name || "Lost Age", px: LOST_PX });
      return;
    }
    const first = age.first ?? 1;
    const final = i === c.ages.length - 1;
    const open = age.last === null;
    const days =
      open && final
        ? Infinity
        : yearStart(age, open ? first + OPEN_YEARS : age.last! + 1);
    parts.push({ key: age.id, band: false, age, days });
    if (open && !final) {
      const text = `${name} has no last year set: only ${OPEN_YEARS} years are drawn`;
      parts.push({ key: `open:${age.id}`, band: true, text, px: NOTE_PX });
    } else if (final) {
      if (!open) parts.push({ key: "end", band: true, text: `End of ${name}`, px: NOTE_PX });
    }
  });

  return { c, parts, average, yearStart, yearAt };
}

type Model = ReturnType<typeof model>;

const height = (p: Part, zoom: number) => (p.band ? p.px : p.days * zoom);
const within = (p: Part, at: number, zoom: number) => at * (p.band ? p.px : zoom);

// The spot "dy" pixels below another (above, if negative).
function shift(m: Model, spot: Spot, dy: number, zoom: number): Spot {
  let i = spot.i;
  let y = within(m.parts[i], spot.at, zoom) + dy;
  while (y < 0 && i > 0) y += height(m.parts[--i], zoom);
  y = Math.max(0, y);
  while (i < m.parts.length - 1 && y >= height(m.parts[i], zoom)) y -= height(m.parts[i++], zoom);
  const p = m.parts[i];
  y = Math.min(y, height(p, zoom));
  return { i, at: y / (p.band ? p.px : zoom) };
}

// Keeps the end of a finished Timeline from scrolling up off the screen.
function clamp(m: Model, spot: Spot, zoom: number, tall: number): Spot {
  let below = -within(m.parts[spot.i], spot.at, zoom);
  for (let i = spot.i; i < m.parts.length && below < tall; i++) below += height(m.parts[i], zoom);
  return below < tall ? shift(m, spot, below - tall, zoom) : spot;
}

// ---- Lines and labels ----

type Line = { key: string; y: number; level: string; label?: string };

// The smallest power of ten of years whose lines fall at least "gap" apart.
function stepFor(yearPx: number, gap: number) {
  let step = 1;
  while (step * yearPx < gap) step *= 10;
  return step;
}

// The lines in the part of an Age that is on screen. "top" is the Age's own top
// edge, in screen pixels.
function linesFor(
  m: Model,
  part: Extract<Part, { band: false }>,
  top: number,
  tall: number,
  zoom: number
): Line[] {
  const { c } = m;
  const age = part.age;
  const from = Math.max(0, (-top - 20) / zoom);
  const to = Math.min(part.days, (tall - top) / zoom);
  if (to < from) return [];
  const yearPx = m.average * zoom;
  const monthPx = yearPx / Math.max(1, c.months.length);
  const step = stepFor(yearPx, 6);
  const labelStep = stepFor(yearPx, 18);
  const tag = age ? age.label : "";
  const yearName = (y: number) => (tag ? `${tag} ${y}` : `${y}`);
  const lines: Line[] = [];
  const add = (key: string, day: number, level: string, label?: string) => {
    if (day >= from && day <= to && day < part.days) {
      lines.push({ key: `${part.key}/${key}`, y: top + day * zoom, level, label });
    }
  };

  const first = age?.first ?? 1;
  const topYear = m.yearAt(age, from);
  let year = step === 1 ? topYear : Math.ceil(topYear / step) * step;
  for (; ; year += step) {
    // Zoomed far out, the first year may fall before the Age's own first.
    if (year < first) continue;
    const start = m.yearStart(age, year);
    if (start > to || start >= part.days) break;
    const level = year % 100 === 0 ? "century" : year % 10 === 0 ? "decade" : "year";
    add(`${year}`, start, level, year % labelStep === 0 || year === first ? yearName(year) : undefined);
    if (step !== 1 || monthPx < 8) continue;
    const days = daysOfYear(c, year);
    let month = -1;
    days.forEach((d, i) => {
      const day = start + i;
      const opens = d.month !== month;
      month = d.month;
      const name = c.months[d.month]?.name || `Month ${d.month + 1}`;
      if (opens && i > 0) add(`${year}.${i}`, day, "month", monthPx >= 20 ? name : undefined);
      else if (zoom >= 7 && i > 0) {
        const extra = d.extra ? c.extras.find((x) => x.id === d.extra) : null;
        const label = extra ? extra.name || "Extra day" : `${d.day}`;
        add(`${year}.${i}`, day, extra ? "extra" : "day", zoom >= 18 ? label : undefined);
      }
    });
  }
  return lines;
}

// Where the top of the screen is, in words.
function heading(m: Model, spot: Spot, zoom: number): string {
  const part = m.parts[spot.i];
  if (part.band) return part.text;
  const { c } = m;
  const year = m.yearAt(part.age, spot.at);
  const words: string[] = [];
  if (part.age) words.push(part.age.name || "Unnamed Age");
  let when = `Year ${year}`;
  const monthPx = (m.average * zoom) / Math.max(1, c.months.length);
  if (monthPx >= 20) {
    const d = daysOfYear(c, year)[Math.floor(spot.at - m.yearStart(part.age, year))];
    if (d) when += `, ${c.months[d.month]?.name || `Month ${d.month + 1}`}`;
  }
  words.push(when);
  return words.join(" · ");
}

// ---- Dragging Cards ----

// How finely a drag moves a date: by days zoomed in, months, then years zoomed out.
type Snap = "day" | "month" | "year";

function snapFor(m: Model, zoom: number): Snap {
  if (zoom >= 4) return "day";
  return (m.average * zoom) / Math.max(1, m.c.months.length) >= 12 ? "month" : "year";
}

// The date "to" points at, snapped: a whole number of years (or months) from
// "from", keeping its month and day where the calendar allows.
function snapDate(c: Calendar, to: DateParts, from: DateParts, snap: Snap): DateParts {
  if (snap === "day") return to;
  const days = daysOfYear(c, to.year);
  const keep = (d: DateParts) => (toCount(c, d) !== null ? d : null);
  if (snap === "year") {
    const same = keep({ ...from, age: to.age, year: to.year });
    if (same) return same;
  }
  const month = snap === "year" ? from.month : to.month;
  const inMonth = days.filter((d) => d.month === month && !d.extra);
  const day = inMonth.find((d) => d.day === from.day) ?? inMonth[inMonth.length - 1];
  return (day && keep({ ...day, age: to.age, year: to.year })) || to;
}

// Moves "date" as far as "from" moved to "to": the same number of years, months
// or days. Null if that can't be done in one Age.
function moveDate(c: Calendar, date: DateParts, from: DateParts, to: DateParts, snap: Snap): DateParts | null {
  if (from.age !== to.age || date.age !== from.age) return null;
  if (snap === "day") {
    const a = toCount(c, from);
    const b = toCount(c, to);
    const n = toCount(c, date);
    return a === null || b === null || n === null ? null : fromCount(c, date.age, n + b - a);
  }
  const months = Math.max(1, c.months.length);
  const by = snap === "year" ? (to.year - from.year) * months : (to.year - from.year) * months + to.month - from.month;
  const total = date.year * months + date.month + by;
  const year = Math.floor(total / months);
  const target = { ...date, year, month: total - year * months };
  return snapDate(c, target, date, snap === "year" ? "year" : "month");
}

// ---- The ruler and its column ----

type View = { part: string; at: number; zoom: number };

function Canvas({
  calendar,
  saved,
  onMove,
  events,
  onCreate,
  onChange,
  onDelete,
  linking,
  focus,
  onFocused,
  columns,
  onColumns,
  onDeleteColumn,
  pictures,
  relations,
  onRelate,
  onRelation,
  onUnrelate,
}: {
  // Links between this Timeline's Events (none in the Trash).
  relations: EventRelation[];
  onRelate: (from: string, to: string, label: string, always: boolean) => void;
  onRelation: (id: string, change: RelationChange) => void;
  onUnrelate: (id: string) => void;
  pictures: Pictures;
  columns: Column[];
  onColumns: (columns: Column[]) => void;
  // Deletes a column. Its Events move to another column, or (null) are deleted forever.
  onDeleteColumn: (id: string, moveTo: string | null) => void;
  linking: Linking;
  // An Event to open and bring into view, then forget.
  focus: string | null;
  onFocused: () => void;
  calendar: Calendar;
  saved: string | null;
  onMove: (view: string) => void;
  events: EventRow[];
  onCreate: (title: string, starts: string, ends: string | null, column: string) => void;
  onChange: (id: string, change: EventChange) => void;
  onDelete: (id: string) => void;
}) {
  const m = useMemo(() => model(calendar), [calendar]);
  const box = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(0);
  const [wide, setWide] = useState(0);
  const [view, setView] = useState<View | null>(() => {
    try {
      return saved ? (JSON.parse(saved) as View) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const el = box.current!;
    const measure = () => {
      setTall(el.clientHeight);
      setWide(el.clientWidth);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, []);

  // A Timeline seen for the first time opens at the present day, or the start.
  function opening(): View {
    const date = calendar.presentDay ? fromPresent(calendar, calendar.presentDay) : null;
    const i = date ? m.parts.findIndex((p) => !p.band && (p.age?.id ?? null) === date.age) : -1;
    const at = date && i >= 0 ? toCount(calendar, date) : null;
    if (at === null) return { part: m.parts[0].key, at: 0, zoom: START_ZOOM };
    const spot = shift(m, { i, at }, -tall / 3, START_ZOOM);
    return { part: m.parts[spot.i].key, at: spot.at, zoom: START_ZOOM };
  }

  const now = view ?? (tall ? opening() : null);
  const zoom = now?.zoom ?? START_ZOOM;
  const found = now ? m.parts.findIndex((p) => p.key === now.part) : -1;
  const part = m.parts[Math.max(0, found)];
  // An Age since shortened or removed can't leave you stranded past its end.
  const raw: Spot =
    found < 0
      ? { i: 0, at: 0 }
      : { i: found, at: Math.max(0, Math.min(now!.at, part.band ? 1 : part.days)) };
  const top = tall ? clamp(m, raw, zoom, tall) : raw;

  // How tall each Card's contents are (title, date, text, picture), as last drawn.
  const [needs, setNeeds] = useState<Map<string, number>>(() => new Map());
  const bodies = useRef(new Map<string, HTMLDivElement>());
  // A picture arriving later changes a Card's size without a new drawing: this notices.
  const [, setResized] = useState(0);
  const watcher = useRef<ResizeObserver | null>(null);
  if (!watcher.current && typeof ResizeObserver !== "undefined") {
    watcher.current = new ResizeObserver(() => setResized((n) => n + 1));
  }
  useEffect(() => () => watcher.current?.disconnect(), []);
  useLayoutEffect(() => {
    let changed: Map<string, number> | null = null;
    for (const [id, el] of bodies.current) {
      // A Card showing just its title keeps the size its full contents need.
      if (el.dataset.compact) continue;
      // Padding and borders, around the contents.
      const need = Math.max(HEAD_PX, Math.ceil(el.offsetHeight + 9));
      if (Math.abs((needs.get(id) ?? HEAD_PX) - need) > 1) {
        changed ??= new Map(needs);
        changed.set(id, need);
      }
    }
    if (changed) setNeeds(changed);
    // Runs after every drawing (a resize asks for one).
  });

  // The Card that is open, and where: beside its top edge, or beside the spot
  // on its spine that was clicked.
  // "edit": showing the edit box rather than the Card to read.
  const [opened, setOpened] = useState<{ id: string; at: Spot | null; edit?: boolean } | null>(null);
  // The selected Card (a single click): Delete sends it to the Trash.
  const [selected, setSelected] = useState<string | null>(null);

  // A Card being dragged: its Event as it would be if let go now, and the
  // date label beside the mouse.
  const [draft, setDraft] = useState<{
    id: string;
    starts: string;
    ends: string | null;
    column_id: string | null;
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const shown = draft
    ? events.map((e) =>
        e.id === draft.id ? { ...e, starts: draft.starts, ends: draft.ends, column_id: draft.column_id } : e
      )
    : events;

  // ---- Where each Event is drawn ----
  const present = calendar.presentDay ? fromPresent(calendar, calendar.presentDay) : null;
  // Every Event that has a place, stacked by column, bottom Card first.
  const placed: Placed[] = [];
  // Events whose date can't be shown, so they don't just vanish.
  const unplaced: string[] = [];
  if (now && tall) {
    const byColumn = new Map<string, Placed[]>();
    for (const event of shown) {
      const slot = slotOf(calendar, event.starts);
      const spot = slot.kind === "date" ? spotOf(slot.date) : null;
      if (slot.kind !== "date" || !spot) {
        unplaced.push(event.title || "Untitled Event");
        continue;
      }
      const y = screenY(spot);
      const endSlot = event.ends && event.ends !== "present" ? slotOf(calendar, event.ends) : null;
      const end = event.ends === "present" ? present : endSlot?.kind === "date" ? endSlot.date : null;
      let endY: number | null = null;
      let unended = false;
      // Only an end after the start gives a Card its length, if it is to show it.
      if (event.full_length !== 0 && end && compareDates(calendar, end, slot.date) > 0) {
        const endSpot = spotOf(end);
        if (endSpot) endY = screenY(endSpot);
        else {
          // An end that can't be drawn: the Card runs to the end of what is drawn.
          unended = true;
          const p = m.parts[spot.i];
          if (!p.band && isFinite(p.days)) endY = screenY({ i: spot.i, at: p.days });
        }
      }
      const column = columnOf(columns, event).id;
      const need = needs.get(event.id) ?? HEAD_PX;
      // A long Card whose top is above the screen keeps its contents in view.
      const cut = endY !== null && y < -4 && endY > need - 4;
      const bottom = cut ? Math.max(endY!, need - 4) : Math.max(y + need, endY ?? y);
      const card: Placed = {
        event,
        y,
        endY,
        top: cut ? -4 : y,
        bottom,
        unended,
        cut,
        nudged: false,
        need,
        compact: false,
        when: shortDate(calendar, slot.date),
        column,
        depth: 0,
      };
      byColumn.set(column, [...(byColumn.get(column) ?? []), card]);
    }
    for (const list of byColumn.values()) {
      // A Card whose text and picture would run into the next Event below it
      // shows just its title and date.
      for (const card of list) {
        if (card.need <= HEAD_PX) continue;
        let room = Infinity;
        for (const other of list) {
          if (other !== card && other.y >= card.y) room = Math.min(room, other.y - card.top);
        }
        if (room >= card.need) continue;
        card.compact = true;
        card.need = HEAD_PX;
        const cutNow = card.endY !== null && card.y < -4 && card.endY > HEAD_PX - 4;
        card.cut = cutNow;
        card.top = cutNow ? -4 : card.y;
        card.bottom = cutNow ? Math.max(card.endY!, HEAD_PX - 4) : Math.max(card.y + HEAD_PX, card.endY ?? card.y);
      }
      placed.push(...stack(bundled(list)));
    }
  }
  // Short Cards whose headers would run into each other join an "N Events"
  // bundle at the first one's date. Long Cards, the open or selected one and
  // the one being dragged stay as they are. Nothing bundles at the closest zoom.
  function bundled(list: Placed[]): Placed[] {
    if (zoom >= MAX_ZOOM) return list;
    const loose = (c: Placed) =>
      c.endY === null &&
      !c.unended &&
      c.event.id !== opened?.id &&
      c.event.id !== selected &&
      c.event.id !== draft?.id;
    const short = list.filter(loose).sort((a, b) => a.y - b.y || a.event.id.localeCompare(b.event.id));
    const out = list.filter((c) => !loose(c));
    let i = 0;
    while (i < short.length) {
      let j = i + 1;
      while (j < short.length && short[j].y < short[i].y + HEAD_PX) j++;
      if (j - i === 1) out.push(short[i]);
      else {
        const group = short.slice(i, j);
        out.push({
          ...short[i],
          compact: true,
          need: HEAD_PX,
          bottom: short[i].y + HEAD_PX,
          bundle: group.map((c) => ({ event: c.event, y: c.y, when: c.when })),
        });
      }
      i = j;
    }
    return out;
  }

  // Each column widens a little for each layer of stacked Cards.
  const extra = new Map<string, number>();
  for (const p of placed) {
    extra.set(p.column, Math.max(extra.get(p.column) ?? 0, Math.min(p.depth, MAX_INDENT) * INDENT_PX));
  }

  // ---- Columns: pinned ones beside the ruler, the rest scrolling sideways ----
  // A column being resized, before its new width is saved.
  const [sizing, setSizing] = useState<{ id: string; width: number } | null>(null);
  // Its own width (the one saved), and the width drawn, with room for stacked Cards.
  const cols = columns.map((c) => {
    const own = Math.min(MAX_COLUMN_PX, sizing?.id === c.id ? sizing.width : c.width);
    return { ...c, own, width: own + (extra.get(c.id) ?? 0) };
  });
  const pins = cols.filter((c) => c.pinned);
  const loose = cols.filter((c) => !c.pinned);
  const pinsPx = pins.reduce((n, c) => n + c.width, 0);
  const loosePx = loose.reduce((n, c) => n + c.width, 0);
  const maxX = Math.max(0, loosePx + ADD_PX - Math.max(0, wide - RULER_PX - pinsPx));
  const [rawX, setX] = useState(0);
  const x = Math.min(rawX, maxX);
  useEffect(() => {
    if (rawX > maxX) setX(maxX);
  }, [rawX, maxX]);
  // Each column's left edge on screen (a loose one may be scrolled off).
  const lefts = new Map<string, number>();
  {
    let at = RULER_PX;
    for (const c of pins) lefts.set(c.id, (at += c.width) - c.width);
    at = RULER_PX + pinsPx - x;
    for (const c of loose) lefts.set(c.id, (at += c.width) - c.width);
  }
  // Whether a column can be pinned: room must be left for the loose ones.
  const canPin = (c: Column) =>
    c.pinned || RULER_PX + pinsPx + c.width <= wide - (loose.length > 1 ? MIN_COLUMN_PX : 0);

  // The latest, so quick turns of the wheel each build on the one before.
  const latest = useRef({ m, top, zoom, tall, maxX });
  latest.current = { m, top, zoom, tall, maxX };

  const sideways = useCallback((dx: number) => {
    const { maxX } = latest.current;
    setX((x) => Math.max(0, Math.min(maxX, Math.min(x, maxX) + dx)));
  }, []);

  const moveTo = useCallback((spot: Spot, zoom: number) => {
    const { m, tall } = latest.current;
    const top = clamp(m, spot, zoom, tall);
    latest.current = { ...latest.current, top, zoom };
    setView({ part: m.parts[top.i].key, at: top.at, zoom });
  }, []);
  const scroll = useCallback(
    (dy: number) => {
      const { m, top, zoom } = latest.current;
      moveTo(shift(m, top, dy, zoom), zoom);
    },
    [moveTo]
  );
  // Zooms so that whatever is "y" pixels down stays there.
  const zoomBy = useCallback(
    (factor: number, y: number) => {
      const { m, top, zoom } = latest.current;
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
      const held = shift(m, top, y, zoom);
      moveTo(shift(m, held, -y, next), next);
    },
    [moveTo]
  );

  // Added by hand: React's own wheel events can't stop the window zooming.
  useEffect(() => {
    const el = box.current!;
    function wheel(e: WheelEvent) {
      // The open Card scrolls itself.
      if (!e.ctrlKey && (e.target as Element).closest(".tl-open")) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : 1;
      if (e.ctrlKey) {
        zoomBy(Math.exp((-e.deltaY * unit) / 400), e.clientY - el.getBoundingClientRect().top);
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        sideways((e.deltaX || e.deltaY) * unit);
      } else {
        scroll(e.deltaY * unit);
      }
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [scroll, zoomBy, sideways]);

  // Saved once you stop moving, and when you leave.
  const pending = useRef<string | null>(null);
  const report = useRef(onMove);
  report.current = onMove;
  // "Show all links": kept with the Timeline's place.
  const [allLinks, setAllLinks] = useState<boolean>(() => {
    try {
      return !!(saved && (JSON.parse(saved) as { links?: boolean }).links);
    } catch {
      return false;
    }
  });
  const firstAll = useRef(allLinks);
  useEffect(() => {
    if (!view && allLinks === firstAll.current) return;
    const place = view ?? now;
    if (!place) return;
    pending.current = JSON.stringify({ ...place, links: allLinks });
    const timer = window.setTimeout(flush, 500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, allLinks]);
  function flush() {
    if (pending.current !== null) report.current(pending.current);
    pending.current = null;
  }
  useEffect(() => flush, []);

  // The New Event box, holding the start it opens with.
  const [adding, setAdding] = useState<{ starts: string; column: string } | null>(null);
  // The column being renamed, and the one asked about deleting.
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  // The Card under the mouse, for its guide back to the ruler.
  const [hovered, setHovered] = useState<string | null>(null);

  // Esc, or a click anywhere else, closes it.
  useEffect(() => {
    if (!opened) return;
    function down(e: PointerEvent) {
      const t = e.target as Element;
      if (!t.closest(".tl-open, dialog")) setOpened(null);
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

  // An opened Card is also the selected one.
  useEffect(() => {
    if (opened) setSelected(opened.id);
  }, [opened?.id]);

  // Delete sends the selected Card to the Trash; Esc lets go of it.
  useEffect(() => {
    if (!selected) return;
    function key(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, select, [contenteditable='true'], .tl-open")) return;
      if (e.key === "Escape" && !opened) setSelected(null);
      else if (e.key === "Delete" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const id = selected!;
        setSelected(null);
        if (opened?.id === id) setOpened(null);
        onDelete(id);
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selected, opened]);
  // A selected Event that's gone (Trash, another Timeline) is let go.
  useEffect(() => {
    if (selected && !events.some((e) => e.id === selected && !e.deleted_at)) setSelected(null);
  }, [events, selected]);

  // An Event chosen from an article: scrolled into view, with its Card open.
  useEffect(() => {
    if (!focus || !tall) return;
    const event = events.find((e) => e.id === focus);
    const slot = event ? slotOf(calendar, event.starts) : null;
    const spot = slot?.kind === "date" ? spotOf(slot.date) : null;
    if (event) setOpened({ id: event.id, at: null });
    if (spot) {
      const z = event ? zoomToFree(event, screenY(spot)) : zoom;
      moveTo(shift(m, spot, -tall / 4, z), z);
    }
    onFocused();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, tall]);

  // ---- Links between Events ----
  // "Link to…" was pressed on this Event: the next Card clicked is the other end.
  const [picking, setPicking] = useState<string | null>(null);
  // Both ends chosen: the box asking for the label.
  const [labelling, setLabelling] = useState<{ from: string; to: string } | null>(null);
  // The link under the mouse: it comes to the front.
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  // Dragging from a Card's link handle: the line follows the mouse.
  const [linkDraw, setLinkDraw] = useState<{ from: string; x: number; y: number } | null>(null);
  const linkDrag = useRef<{ from: string; x0: number; y0: number; moved: boolean } | null>(null);
  useEffect(() => {
    function move(e: PointerEvent) {
      const d = linkDrag.current;
      if (!d || !box.current) return;
      if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
      d.moved = true;
      lastPtr.current = e;
      edgeStart();
      const rect = box.current.getBoundingClientRect();
      setLinkDraw({ from: d.from, x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
    function up(e: PointerEvent) {
      const d = linkDrag.current;
      if (!d) return;
      linkDrag.current = null;
      setLinkDraw(null);
      if (!d.moved) return;
      // Stops the click that ends the drag from opening a Card.
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 0);
      const target = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest(".tl-card")
        ?.getAttribute("data-event");
      if (target && target !== d.from) setLabelling({ from: d.from, to: target });
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && linkDrag.current) {
        e.stopPropagation();
        linkDrag.current = null;
        setLinkDraw(null);
      }
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
    };
  }, []);
  useEffect(() => {
    if (!picking) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setPicking(null);
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [picking]);
  const titleOf = (id: string) => events.find((e) => e.id === id)?.title || "Untitled Event";

  // Zooms in on a bundle so its Events spread out, its middle mid-screen.
  function openBundle(fromY: number, toY: number) {
    const span = toY - fromY;
    const factor = span > 1 ? Math.max(2, (tall * 0.5) / span) : 8;
    const next = Math.min(MAX_ZOOM, zoom * factor);
    const held = shift(m, top, (fromY + toY) / 2, zoom);
    moveTo(shift(m, held, -tall / 2, next), next);
  }

  // How far in to zoom so an Event's Card isn't lost in a bundle: its nearest
  // short neighbour in the same column must be a header's height away.
  function zoomToFree(event: EventRow, y: number): number {
    if (event.ends && event.ends !== "present" && event.full_length !== 0) return zoom;
    const column = columnOf(columns, event).id;
    let near = Infinity;
    for (const p of placed) {
      for (const b of p.bundle ?? (p.endY === null && !p.unended ? [p] : [])) {
        if (b.event.id === event.id || p.column !== column) continue;
        near = Math.min(near, Math.abs(b.y - y));
      }
    }
    if (near >= HEAD_PX + 4) return zoom;
    return near < 0.5 ? MAX_ZOOM : Math.min(MAX_ZOOM, (zoom * (HEAD_PX + 8)) / near);
  }

  // Opens an Event's Card, scrolling (down and sideways) to it if it's out of sight.
  function jumpTo(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event) return;
    setOpened({ id, at: null });
    const slot = slotOf(calendar, event.starts);
    const spot = slot.kind === "date" ? spotOf(slot.date) : null;
    if (spot) {
      const y = screenY(spot);
      const z = zoomToFree(event, y);
      if (z !== zoom || y < 0 || y > tall - 60) moveTo(shift(m, spot, -tall / 4, z), z);
    }
    const column = cols.find((c) => c.id === columnOf(columns, event).id);
    if (column && !column.pinned) {
      const left = lefts.get(column.id)!;
      if (left < RULER_PX + pinsPx || left + column.width > wide) setX(left + x - RULER_PX - pinsPx);
    }
  }

  // ---- Search ----
  const searchBox = useRef<HTMLInputElement>(null);
  // The Event last picked from the search list: its open Card glows briefly.
  const [flash, setFlash] = useState<{ id: string; n: number } | null>(null);
  // Ctrl+F puts the cursor in the search bar.
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== "f") return;
      // Always taken here, so the browser's own find bar never opens.
      e.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      searchBox.current?.focus();
      searchBox.current?.select();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  function pickFound(id: string) {
    jumpTo(id);
    setFlash((f) => ({ id, n: (f?.n ?? 0) + 1 }));
    box.current?.focus();
  }

  // Double-clicking a Card's header opens it, ready to edit, at its top;
  // double-clicking lower down a long Card opens it beside the click.
  function openAt(card: { top: number; event: EventRow }, e: React.MouseEvent, edit = false) {
    const y = e.clientY - box.current!.getBoundingClientRect().top;
    const head = Math.max(card.top, 0) + HEAD_PX;
    setOpened({ id: card.event.id, at: y > head ? shift(m, top, y, zoom) : null, edit });
  }

  // ---- Dragging: the middle moves the Event, the top edge its start, the
  // bottom edge its end. Sideways moves it to another column. ----
  type Drag = {
    id: string;
    mode: "move" | "start" | "end";
    // From the mouse to the date being moved, in pixels.
    offset: number;
    x0: number;
    y0: number;
    moved: boolean;
    starts: DateParts;
    // The end, if it is a date that can be drawn; and how far below the start.
    ends: DateParts | null;
    endGap: number;
    event: EventRow;
  };
  const dragging = useRef<Drag | null>(null);
  // Stops the click that ends a drag from opening the Card.
  const justDragged = useRef(false);
  const dragLatest = useRef<(e: PointerEvent) => void>(() => {});

  // Dragging an Event, or a link, near the edge of the window scrolls the
  // Timeline that way (up and down through time, and sideways), as in
  // Bloodlines; the dragged Event keeps up with the mouse.
  const lastPtr = useRef<PointerEvent | null>(null);
  const edgeStop = useRef<(() => void) | null>(null);
  function edgeStart() {
    if (edgeStop.current) return;
    edgeStop.current = edgeLoop(
      () => {
        const on = !!(dragging.current?.moved || linkDrag.current?.moved);
        if (!on) edgeStop.current = null;
        return on;
      },
      () => ({ x: lastPtr.current?.clientX ?? 0, y: lastPtr.current?.clientY ?? 0 }),
      (dx, dy) => {
        if (dx) sideways(dx);
        if (dy) scroll(dy);
      }
    );
  }
  useEffect(() => () => edgeStop.current?.(), []);
  // After each scroll, the dragged Event is worked out again for where the
  // mouse now is over the Timeline.
  useEffect(() => {
    if (dragging.current?.moved && lastPtr.current) dragLatest.current(lastPtr.current);
  }, [view, rawX]);

  // The date at a point on the screen; null in a Lost Age or a note.
  function dateAtY(y: number): DateParts | null {
    const spot = shift(m, top, y, zoom);
    const p = m.parts[spot.i];
    if (p.band) return null;
    const at = Math.max(0, Math.min(Math.floor(spot.at), p.days - 1));
    return fromCount(calendar, p.age?.id ?? null, at);
  }

  function beginDrag(card: Omit<Placed, "column">, mode: Drag["mode"], e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const starts = dateOf(card.event.starts);
    if (!starts) return;
    const rect = box.current!.getBoundingClientRect();
    const fixedEnd = card.event.ends && card.event.ends !== "present" ? dateOf(card.event.ends) : null;
    const drawn = card.endY !== null && !card.unended;
    dragging.current = {
      id: card.event.id,
      mode,
      offset: e.clientY - rect.top - (mode === "end" ? card.endY! : card.y),
      x0: e.clientX,
      y0: e.clientY,
      moved: false,
      starts,
      ends: drawn ? fixedEnd : null,
      endGap: drawn ? card.endY! - card.y : 0,
      event: card.event,
    };
  }

  const dateOf = (value: string) => {
    const slot = slotOf(calendar, value);
    return slot.kind === "date" ? slot.date : null;
  };

  // Works out the Event as it would be with the mouse here.
  dragLatest.current = (e: PointerEvent) => {
    const d = dragging.current;
    if (!d || !box.current) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setOpened(null);
    }
    const rect = box.current.getBoundingClientRect();
    // Kept inside the Timeline, so an Event dragged to (or past) the window's
    // edge isn't dropped out of sight while the Timeline scrolls.
    const y = Math.max(0, Math.min(rect.height - 24, e.clientY - rect.top - d.offset));
    const snap = snapFor(m, zoom);
    const ev = d.event;
    const present = calendar.presentDay ? fromPresent(calendar, calendar.presentDay) : null;
    const end = ev.ends === "present" ? present : ev.ends ? dateOf(ev.ends) : null;
    let starts = d.starts;
    let ends: string | null = ev.ends;
    let label: DateParts;
    if (d.mode === "end") {
      const at = dateAtY(y);
      if (!at) return;
      let to = snapDate(calendar, at, end ?? d.starts, snap);
      // The end can't come before the start.
      if (compareDates(calendar, to, d.starts) < 0) to = d.starts;
      // Not past the end of its Age.
      if (!spotOf(to)) return;
      ends = storeDate(calendar, to);
      label = to;
    } else {
      const at = dateAtY(y);
      if (!at) return;
      starts = snapDate(calendar, at, d.starts, snap);
      if (!spotOf(starts)) return;
      if (d.mode === "start") {
        // The start can't pass the end.
        if (end && compareDates(calendar, starts, end) > 0) starts = end;
      } else if (d.ends) {
        // The end moves with it, the same way.
        let to = moveDate(calendar, d.ends, d.starts, starts, snap);
        if (!to) {
          const at = dateAtY(y + d.endGap);
          if (!at) return;
          to = snapDate(calendar, at, d.ends, snap);
        }
        if (compareDates(calendar, to, starts) < 0 || !spotOf(to)) return;
        ends = storeDate(calendar, to);
      } else if (end && ev.ends !== "present" && compareDates(calendar, starts, end) > 0) {
        // An end that can't be drawn stays put: the start can't pass it.
        return;
      } else if (ev.ends === "present" && present && compareDates(calendar, starts, present) > 0) {
        return;
      }
      label = starts;
    }
    const column = d.mode === "end" ? undefined : columnAt(e.clientX - rect.left);
    setDraft({
      id: d.id,
      starts: storeDate(calendar, starts),
      ends,
      column_id: column ? column.id : ev.column_id,
      label: shortDate(calendar, label),
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  // Ends a drag: saves what changed, or (Esc) puts it back.
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  useEffect(() => {
    function move(e: PointerEvent) {
      if (!dragging.current) return;
      lastPtr.current = e;
      dragLatest.current(e);
      if (dragging.current?.moved) edgeStart();
    }
    function finish(keep: boolean) {
      const d = dragging.current;
      if (!d) return;
      dragging.current = null;
      const made = latestDraft.current;
      if (d.moved) {
        justDragged.current = true;
        window.setTimeout(() => (justDragged.current = false), 0);
      }
      if (keep && d.moved && made) {
        const change: EventChange = {};
        if (made.starts !== d.event.starts) change.starts = made.starts;
        if (made.ends !== d.event.ends) change.ends = made.ends;
        if (made.column_id !== d.event.column_id) change.column_id = made.column_id;
        changeRef.current(d.id, change);
      }
      setDraft(null);
    }
    const up = () => finish(true);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragging.current) {
        e.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
    };
  }, []);

  // The column under a point, if any (a loose one hidden behind the pins doesn't count).
  function columnAt(px: number): Column | undefined {
    return cols.find((c) => {
      const left = lefts.get(c.id)!;
      if (!c.pinned && px < RULER_PX + pinsPx) return false;
      return px >= left && px < left + c.width;
    });
  }

  // Double-click: a new Event starting on the day under the mouse, in its column.
  function addAt(e: React.MouseEvent) {
    if ((e.target as Element).closest(".tl-card, .tl-open, .tl-divider, .tl-arrow-label")) return;
    const rect = box.current!.getBoundingClientRect();
    const column = (columnAt(e.clientX - rect.left) ?? columns[0]).id;
    const y = e.clientY - rect.top;
    const spot = shift(m, top, y, zoom);
    const p = m.parts[spot.i];
    // A Lost Age or a note has no dates to give.
    if (p.band) return;
    const date = fromCount(calendar, p.age?.id ?? null, Math.floor(spot.at));
    if (date) setAdding({ starts: storeDate(calendar, date), column });
  }

  // Where a date sits in the stack, if it is drawn at all.
  function spotOf(date: DateParts): Spot | null {
    const i = m.parts.findIndex((p) => !p.band && (p.age?.id ?? null) === date.age);
    const at = toCount(calendar, date);
    const p = m.parts[i];
    return p && !p.band && at !== null && at < p.days ? { i, at } : null;
  }

  // How far down the screen a spot is.
  function screenY(spot: Spot): number {
    let y = within(m.parts[spot.i], spot.at, zoom) - within(m.parts[top.i], top.at, zoom);
    for (let i = top.i; i < spot.i; i++) y += height(m.parts[i], zoom);
    for (let i = spot.i; i < top.i; i++) y -= height(m.parts[i], zoom);
    return y;
  }

  function create(title: string, starts: string, ends: string | null) {
    onCreate(title, starts, ends, adding?.column ?? columns[0].id);
    setAdding(null);
    // Brings the new Card into view if it landed off screen.
    const slot = slotOf(calendar, starts);
    const spot = slot.kind === "date" ? spotOf(slot.date) : null;
    if (spot && (screenY(spot) < 0 || screenY(spot) > tall - 40)) {
      moveTo(shift(m, spot, -tall / 3, zoom), zoom);
    }
  }

  function keys(e: React.KeyboardEvent) {
    // Typing on the open Card mustn't move the Timeline.
    if ((e.target as Element).closest(".tl-open")) return;
    const page = latest.current.tall * 0.9;
    if (e.key === "ArrowDown") scroll(40);
    else if (e.key === "ArrowUp") scroll(-40);
    else if (e.key === "PageDown") scroll(page);
    else if (e.key === "PageUp") scroll(-page);
    else if (e.key === "ArrowRight") sideways(60);
    else if (e.key === "ArrowLeft") sideways(-60);
    else if (e.key === "Home") moveTo({ i: 0, at: 0 }, latest.current.zoom);
    else if (e.key === "+" || e.key === "=") zoomBy(1.5, latest.current.tall / 2);
    else if (e.key === "-") zoomBy(1 / 1.5, latest.current.tall / 2);
    else return;
    e.preventDefault();
  }

  // ---- Column actions ----
  function addColumn() {
    const made: Column = { id: crypto.randomUUID(), name: "New column", width: COLUMN_PX, pinned: false };
    onColumns([...columns, made]);
    setRenaming(made.id);
    // Scrolls along to show it.
    setX(loosePx + made.width);
  }
  function changeColumn(id: string, change: Partial<Column>) {
    onColumns(columns.map((c) => (c.id === id ? { ...c, ...change } : c)));
  }
  function finishRenaming() {
    const c = columns.find((c) => c.id === renaming);
    if (c && !c.name.trim()) changeColumn(c.id, { name: "Untitled column" });
    setRenaming(null);
  }
  // Dragging a column's right edge changes its width; it's saved on letting go.
  const drag = useRef<{ id: string; from: number; width: number } | null>(null);
  function startSizing(c: Column & { own: number }, e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: c.id, from: e.clientX, width: c.own };
    setSizing({ id: c.id, width: c.own });
  }
  function sizeTo(e: React.PointerEvent) {
    const d = drag.current;
    if (d) {
      const width = Math.round(d.width + e.clientX - d.from);
      setSizing({ id: d.id, width: Math.max(MIN_COLUMN_PX, Math.min(MAX_COLUMN_PX, width)) });
    }
  }
  function stopSizing() {
    const d = drag.current;
    drag.current = null;
    if (d && sizing && sizing.width !== d.width) changeColumn(d.id, { width: sizing.width });
    setSizing(null);
  }
  const grip = (c: Column & { own: number }) => ({
    title: "Drag to make this column wider or narrower",
    onPointerDown: (e: React.PointerEvent) => startSizing(c, e),
    onPointerMove: sizeTo,
    onPointerUp: stopSizing,
    onPointerCancel: stopSizing,
  });

  const bands: React.ReactNode[] = [];
  const lines: Line[] = [];
  if (now && tall) {
    let y = -within(m.parts[top.i], top.at, zoom);
    for (let i = top.i; i < m.parts.length && y < tall; i++) {
      const p = m.parts[i];
      if (p.band) {
        bands.push(
          <div
            key={p.key}
            className={p.px === LOST_PX ? "tl-band lost" : "tl-band"}
            style={{ top: y, height: p.px }}
          >
            {p.text}
          </div>
        );
      } else {
        lines.push(...linesFor(m, p, y, tall, zoom));
        if (p.age && y > -30) {
          bands.push(
            <div key={p.key} className="tl-age" style={{ top: y }}>
              <span>{p.age.name || "Unnamed Age"}</span>
            </div>
          );
        }
      }
      y += height(p, zoom);
    }
  }

  // The Cards on screen (and the open one), bottom of each stack first.
  const colOf = new Map(cols.map((c) => [c.id, c]));
  const cards = placed
    .filter((p) => (p.top < tall && p.bottom > 0) || p.event.id === opened?.id)
    .map((p) => ({ ...p, column: colOf.get(p.column)! }));
  // Where a Card's left edge is, within its column.
  const indent = (p: { depth: number }) => 18 + Math.min(p.depth, MAX_INDENT) * INDENT_PX;

  // How many links an Event has to others.
  const linkCount = (id: string) => relations.filter((r) => r.from_id === id || r.to_id === id).length;
  // ---- Which links show, and which come to the front ----
  const eventById = new Map(events.map((e) => [e.id, e]));
  // Chains: Events joined by links, whichever way they point.
  const root = new Map<string, string>();
  const find = (id: string): string => {
    let r = id;
    while (root.has(r) && root.get(r) !== r) r = root.get(r)!;
    return r;
  };
  for (const r of relations) {
    const a = find(r.from_id);
    const b = find(r.to_id);
    root.set(a, a);
    if (a !== b) root.set(b, a);
  }
  const chainsShown = new Set(events.filter((e) => e.show_chain).map((e) => find(e.id)));
  const always = (r: EventRelation) =>
    allLinks ||
    !!r.always_show ||
    !!eventById.get(r.from_id)?.show_links ||
    !!eventById.get(r.to_id)?.show_links ||
    chainsShown.has(find(r.from_id));
  // Spotlit Events: a spotlit chain, or a spotlit Event and the ones it links to.
  const spot = new Set<string>();
  // For each spotlit Event, the Events whose Spotlight tick lights it.
  const spotBy = new Map<string, string[]>();
  const light = (id: string, by: string) => {
    spot.add(id);
    const list = spotBy.get(id) ?? [];
    if (!list.includes(by)) spotBy.set(id, [...list, by]);
  };
  for (const e of events) {
    if (!e.spotlight || !(e.show_links || e.show_chain)) continue;
    light(e.id, e.id);
    for (const r of relations) {
      if (e.show_chain ? find(r.from_id) === find(e.id) : r.from_id === e.id || r.to_id === e.id) {
        light(r.from_id, e.id);
        light(r.to_id, e.id);
      }
    }
  }
  // The Card under the mouse and the open or selected one show all their links, in front.
  const lit = new Set([hovered, opened?.id, selected].filter((id): id is string => !!id && !draft && !labelling));
  const arrows: { key: string; path: string; label: string; lx: number; ly: number; front: boolean }[] = [];
  // Where each Card is: its left and right edges, and the middle of its header.
  const where = new Map<string, { left: number; right: number; y: number }>();
  for (const p of placed) {
    const column = colOf.get(p.column);
    if (!column) continue;
    const left = lefts.get(column.id)! + indent(p);
    const right = left + Math.min(CARD_PX, column.own - CARD_ROOM_PX);
    // Links to an Event in a bundle point at the bundle.
    for (const e of p.bundle?.map((b) => b.event) ?? [p.event]) {
      where.set(e.id, { left, right, y: p.top + HEAD_PX / 2 });
    }
  }
  if (tall) {
    for (const r of relations) {
      const touched = lit.has(r.from_id) || lit.has(r.to_id);
      if (!touched && !always(r)) continue;
      const a = where.get(r.from_id);
      const b = where.get(r.to_id);
      if (!a || !b) continue;
      const [sy, ey] = [a.y, b.y];
      let sx: number, ex: number, c1: number, c2: number;
      // Where columns are close but Cards far apart, the ends tilt toward each
      // other, so the line arrives at a slant instead of hooking in at the last
      // moment. The arrowhead follows the line, so it points the way it arrives.
      let tilt = 0;
      if (b.left >= a.right) {
        // To the right: from its right edge to the other's left edge.
        sx = a.right;
        ex = b.left - 2;
        const d = Math.max(30, (ex - sx) / 2);
        c1 = sx + d;
        c2 = ex - d;
        tilt = slant(ex - sx, ey - sy);
      } else if (b.right <= a.left) {
        sx = a.left;
        ex = b.right + 2;
        const d = Math.max(30, (sx - ex) / 2);
        c1 = sx - d;
        c2 = ex + d;
        tilt = slant(sx - ex, ey - sy);
      } else {
        // The same column: a loop out to the right, from one right edge to the other.
        sx = a.right;
        ex = b.right + 2;
        const d = 40 + Math.min(120, Math.abs(b.y - a.y) / 6);
        c1 = Math.max(sx, ex) + d;
        c2 = c1;
      }
      arrows.push({
        key: r.id,
        path: `M ${sx} ${sy} C ${c1} ${sy + tilt}, ${c2} ${ey - tilt}, ${ex} ${ey}`,
        label: r.label.trim(),
        // The middle of the curve.
        lx: 0.125 * sx + 0.375 * c1 + 0.375 * c2 + 0.125 * ex,
        ly: 0.5 * sy + 0.5 * ey,
        // Links always shown lie beneath the Cards, unless hovered or spotlit.
        front: touched || hoverLink === r.id || (spot.has(r.from_id) && spot.has(r.to_id)),
      });
    }
  }
  // Draws the links of one layer: beneath the Cards, or in front of them.
  const drawArrows = (front: boolean) => {
    const list = arrows.filter((a) => a.front === front);
    if (!list.length) return null;
    const hover = (id: string) => ({
      onPointerEnter: () => setHoverLink(id),
      onPointerLeave: () => setHoverLink((h) => (h === id ? null : h)),
    });
    return (
      <>
        <svg className={front ? "tl-arrows front" : "tl-arrows"} width={wide} height={tall} aria-hidden="true">
          <defs>
            <marker
              id={`tl-arrowhead-${front}`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
          </defs>
          {list.map((a) => (
            <g key={a.key} {...hover(a.key)}>
              <path className="hit" d={a.path} />
              <path d={a.path} markerEnd={`url(#tl-arrowhead-${front})`} />
            </g>
          ))}
        </svg>
        {list.map((a) =>
          a.label ? (
            <div
              key={a.key}
              className={front ? "tl-arrow-label front" : "tl-arrow-label"}
              style={{ left: a.lx, top: a.ly }}
              {...hover(a.key)}
            >
              {a.label}
            </div>
          ) : null
        )}
      </>
    );
  };
  const relating: Relating = {
    relations,
    titleOf,
    onRelation,
    onEvent: onChange,
    onUnrelate,
    onStart: (from) => {
      setOpened(null);
      setPicking(from);
    },
    onJump: jumpTo,
    spotBy: (id) => spotBy.get(id) ?? [],
  };

  // The open Card sits below the point it opens from, or above it near the bottom.
  const openEvent = opened ? events.find((e) => e.id === opened.id) : undefined;
  let openStyle: React.CSSProperties = {};
  if (openEvent && tall) {
    const placedHere = cards.find((c) => c.event.id === openEvent.id);
    const left = lefts.get(columnOf(cols, openEvent).id)! + (placedHere ? indent(placedHere) : 18);
    openStyle.left = Math.max(RULER_PX + 10, Math.min(left, wide - 450));
    const y = opened!.at ? screenY(opened!.at) : placedHere ? Math.max(placedHere.top, 0) : 20;
    if (y < tall * 0.55) {
      const from = Math.max(4, y);
      openStyle = { ...openStyle, top: from, maxHeight: tall - from - 8 };
    } else {
      const to = Math.min(tall - 4, y);
      openStyle = { ...openStyle, bottom: tall - to, maxHeight: to - 8 };
    }
  }

  return (
    <div className="tl-view">
      <div className="tl-bar">
        <span className="tl-spacer" />
        {unplaced.length > 0 && (
          <span className="error" title={unplaced.join(", ")}>
            Not shown (date off this calendar): {unplaced.length}
          </span>
        )}
        {picking && (
          <span className="tl-picking-note" role="status">
            Click the Event to link "{titleOf(picking)}" to (Esc cancels){" "}
            <button onClick={() => setPicking(null)}>Cancel</button>
          </span>
        )}
        <label className="tl-all-links" title="Show every link between Events, not just on hover">
          <input type="checkbox" checked={allLinks} onChange={(e) => setAllLinks(e.target.checked)} /> Show all links
        </label>
        <button title="Add an Event (or double-click an empty space)" onClick={() => setAdding({ starts: "", column: columns[0].id })}>New Event</button>
        <button title="Slide back to the start of the Timeline" onClick={() => moveTo({ i: 0, at: 0 }, zoom)}>Go to start</button>
        <button aria-label="Zoom out" title="Zoom out (Ctrl+wheel)" onClick={() => zoomBy(1 / 1.5, tall / 2)}>
          −
        </button>
        <button aria-label="Zoom in" title="Zoom in (Ctrl+wheel)" onClick={() => zoomBy(1.5, tall / 2)}>
          +
        </button>
        {/* Search goes top right, as everywhere in WW. */}
        <EventSearch calendar={calendar} events={events} input={searchBox} onPick={pickFound} />
      </div>
      <div className="tl-heads" onWheel={(e) => sideways(e.deltaX || e.deltaY)}>
        {now && (
          <strong className="tl-where" title={heading(m, top, zoom)}>
            {heading(m, top, zoom)}
          </strong>
        )}
        {[
          { key: "pins", list: pins, left: RULER_PX, width: pinsPx },
          { key: "loose", list: loose, left: RULER_PX + pinsPx, width: undefined },
        ].map((group) => (
          <div key={group.key} className={`tl-clip ${group.key}`} style={{ left: group.left, width: group.width }}>
            {group.list.map((c) => (
              <div
                key={c.id}
                className="tl-head"
                style={{ left: lefts.get(c.id)! - group.left, width: c.width }}
                onDoubleClick={() => setRenaming(c.id)}
              >
                {renaming === c.id ? (
                  <input
                    aria-label="Column name"
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    value={c.name}
                    onChange={(e) => changeColumn(c.id, { name: e.target.value })}
                    onBlur={finishRenaming}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") finishRenaming();
                    }}
                  />
                ) : (
                  <span title="Double-click to rename">{c.name || "Untitled column"}</span>
                )}
                <button
                  className={canPin(c) ? (c.pinned ? "pin on" : "pin") : "pin off"}
                  aria-label={c.pinned ? "Unpin column" : "Pin column"}
                  aria-disabled={!canPin(c)}
                  title={
                    c.pinned
                      ? "Unpin: let this column scroll with the others"
                      : canPin(c)
                        ? "Pin: keep this column beside the ruler"
                        : "No room to pin this column: unpin another, or make the window wider"
                  }
                  onClick={() => {
                    if (canPin(c)) changeColumn(c.id, { pinned: !c.pinned });
                  }}
                >
                  {"\u{1F4CC}"}
                </button>
                {columns.length > 1 && (
                  <button
                    className="remove"
                    aria-label={`Delete column ${c.name || "Untitled column"}`}
                    title="Delete this column"
                    onClick={() => setDeleting(c.id)}
                  >
                    {"\u00d7"}
                  </button>
                )}
                <div className="tl-grip" {...grip(c)} />
              </div>
            ))}
            {group.key === "loose" && (
              <button title="Add a column" className="tl-add" style={{ left: loosePx - x + 8 }} onClick={addColumn}>
                + Column
              </button>
            )}
          </div>
        ))}
      </div>
      <div
        className={picking ? "tl-canvas tl-picking" : "tl-canvas"}
        ref={box}
        tabIndex={0}
        aria-label="Timeline"
        onKeyDown={keys}
        onDoubleClick={(e) => {
          if (!picking) addAt(e);
        }}
        onClick={(e) => {
          // A click on an empty spot lets go of the selected Card.
          if (!(e.target as Element).closest(".tl-card, .tl-open")) setSelected(null);
        }}
      >
        <div className="tl-ruler" />
        {lines.map((l) => (
          <div key={l.key} className={`tl-line ${l.level}`} style={{ top: l.y }}>
            {l.label !== undefined && <span>{l.label}</span>}
          </div>
        ))}
        {bands}
        {cards
          .flatMap((c) => c.bundle ?? [c])
          .map(({ event, y }) =>
            y > -60 && y < tall ? <div key={event.id} className="tl-dot" style={{ top: y }} /> : null
          )}
        {drawArrows(false)}
        {[
          { key: "pins", list: pins, left: RULER_PX, width: pinsPx },
          { key: "loose", list: loose, left: RULER_PX + pinsPx, width: undefined },
        ].map((group) => (
          <div key={group.key} className={`tl-clip ${group.key}`} style={{ left: group.left, width: group.width }}>
            {group.list.map((c) => (
              <div
                key={c.id}
                className="tl-divider"
                style={{ left: lefts.get(c.id)! - group.left + c.width - 8 }}
                {...grip(c)}
              />
            ))}
            {cards
              .filter((card) => card.column.pinned === (group.key === "pins"))
              .map((card, z) => {
                const { event, endY, when, column, unended } = card;
                const left = lefts.get(column.id)! - group.left + indent(card);
                if (card.bundle) {
                  const list = card.bundle;
                  const last = list[list.length - 1];
                  const names = list.slice(0, 8).map((b) => b.event.title || "Untitled Event");
                  if (list.length > 8) names.push(`and ${list.length - 8} more`);
                  const lit = list.some((b) => spot.has(b.event.id));
                  return (
                    <div
                      key={"bundle:" + event.id}
                      className={"tl-card tl-bundle" + (spot.size && !lit ? " muted" : "")}
                      style={{
                        top: card.top,
                        height: HEAD_PX,
                        left,
                        width: Math.min(CARD_PX, column.own - CARD_ROOM_PX),
                        zIndex: z + 1,
                      }}
                      title={names.join("\n") + "\n(Click to zoom in)"}
                      onPointerDown={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openBundle(list[0].y, last.y);
                      }}
                    >
                      <div>
                        <strong>{list.length} Events</strong>
                        <small>{list[0].when === last.when ? when : `${list[0].when} \u2013 ${last.when}`}</small>
                      </div>
                    </div>
                  );
                }
                // A long Card is cut off at the screen's edges, its header kept in view.
                const from = Math.max(card.top, -4);
                const to = Math.min(card.bottom, tall + 4);
                const classes = ["tl-card"];
                if (endY !== null || unended) classes.push("long");
                if (card.cut || card.top < from) classes.push("cut-top");
                if (card.bottom > to) classes.push("cut-bottom");
                else if (unended) classes.push("unended");
                if (event.id === opened?.id || event.id === selected) classes.push("selected");
                if (event.id === draft?.id) classes.push("dragged");
                if (card.nudged) classes.push("nudged");
                // Outside a spotlit chain: faded.
                if (spot.size && !spot.has(event.id)) classes.push("muted");
                return to <= from ? null : (
                  <div
                    key={event.id}
                    className={classes.join(" ")}
                    style={{
                      top: from,
                      height: to - from,
                      left,
                      width: Math.min(CARD_PX, column.own - CARD_ROOM_PX),
                      ...tint(event.colour),
                      zIndex:
                        event.id === draft?.id
                          ? 1001
                          : event.id === opened?.id
                            ? 1000
                            : event.id === selected
                              ? 999
                              : z + 1,
                    }}
                    title={
                      (event.title || "Untitled Event") +
                      (card.compact && event.note.trim() ? "\n" + event.note.trim() : "")
                    }
                    onClick={() => {
                      if (justDragged.current) return;
                      if (picking) {
                        // The Card it starts from can't be linked to itself.
                        if (event.id !== picking) {
                          setLabelling({ from: picking, to: event.id });
                          setPicking(null);
                        }
                        return;
                      }
                      // A single click only selects it.
                      setSelected(event.id);
                    }}
                    onDoubleClick={(e) => {
                      // A double-click opens it ready to edit.
                      if (!picking && !labelling) {
                        setSelected(event.id);
                        openAt(card, e, true);
                      }
                    }}
                    onPointerDown={(e) => beginDrag(card, "move", e)}
                    onPointerEnter={() => setHovered(event.id)}
                    onPointerLeave={() => setHovered((h) => (h === event.id ? null : h))}
                    data-event={event.id}
                  >
                    {!draft && !picking && (hovered === event.id || linkDraw?.from === event.id) && (
                      <div
                        className="tl-link-handle"
                        title="Drag to another Event to link them (or click, then click the other Event)"
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          e.preventDefault();
                          linkDrag.current = { from: event.id, x0: e.clientX, y0: e.clientY, moved: false };
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (justDragged.current) return;
                          setOpened(null);
                          setPicking(event.id);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      />
                    )}
                    {!card.cut && (
                      <div
                        className="tl-edge top"
                        title="Drag to change the start"
                        onPointerDown={(e) => beginDrag(card, "start", e)}
                      />
                    )}
                    {endY !== null && !unended && card.bottom <= to && (
                      <div
                        className="tl-edge bottom"
                        title="Drag to change the end"
                        onPointerDown={(e) => beginDrag(card, "end", e)}
                      />
                    )}
                    <div
                      data-compact={card.compact ? "1" : undefined}
                      ref={(el) => {
                        const old = bodies.current.get(event.id);
                        if (old && old !== el) watcher.current?.unobserve(old);
                        if (el) {
                          bodies.current.set(event.id, el);
                          watcher.current?.observe(el);
                        } else bodies.current.delete(event.id);
                      }}
                    >
                      <strong>{event.title || "Untitled Event"}</strong>
                      <small>
                        {when}
                        {linkCount(event.id) > 0 && (
                          <span className="tl-link-count" title="Links to other Events (hover to see them)">
                            {" \u21c4 "}
                            {linkCount(event.id)}
                          </span>
                        )}
                      </small>
                      {!card.compact && event.note.trim() && <p className="tl-note">{event.note}</p>}
                      {!card.compact && event.image_id && <div className="tl-pic">{pictures.show(event.image_id)}</div>}
                    </div>
                  </div>
                );
              })}
          </div>
        ))}
        {/* The dashed guide from a hovered or open Card back to the ruler. */}
        {cards
          .filter((card) => card.event.id === hovered || card.event.id === opened?.id || card.event.id === selected)
          .map((card) => {
            const { event, y, column } = card;
            const edge = column.pinned ? RULER_PX : RULER_PX + pinsPx;
            const to = Math.max(edge, Math.min(lefts.get(column.id)! + indent(card), column.pinned ? edge + pinsPx : wide));
            return y > -60 && y < tall && to > RULER_PX ? (
              <div key={event.id} className="tl-guide" style={{ top: y - 1, width: to - RULER_PX }} />
            ) : null;
          })}
        {drawArrows(true)}
        {linkDraw &&
          where.get(linkDraw.from) &&
          (() => {
            const a = where.get(linkDraw.from)!;
            return (
              <svg className="tl-arrows front tl-drawing" width={wide} height={tall} aria-hidden="true">
                <path d={`M ${a.right} ${a.y} L ${linkDraw.x} ${linkDraw.y}`} />
              </svg>
            );
          })()}
        {draft && (
          <div className="tl-drag-label" style={{ left: draft.x + 14, top: draft.y + 10 }}>
            {draft.label}
          </div>
        )}
        {openEvent && !opened!.edit && (
          <ViewCard
            key={openEvent.id + (flash?.id === openEvent.id ? `-${flash.n}` : "")}
            found={flash?.id === openEvent.id}
            calendar={calendar}
            event={openEvent}
            style={openStyle}
            linking={linking}
            relating={relating}
            pictures={pictures}
            onEdit={() => setOpened({ ...opened!, edit: true })}
          />
        )}
        {openEvent && opened!.edit && (
          <OpenCard
            key={openEvent.id}
            calendar={calendar}
            event={openEvent}
            style={openStyle}
            linking={linking}
            relating={relating}
            columns={columns}
            pictures={pictures}
            onChange={(change) => onChange(openEvent.id, change)}
            onDelete={() => {
              setOpened(null);
              onDelete(openEvent.id);
            }}
          />
        )}
      </div>
      {labelling && (
        <NewRelation
          from={titleOf(labelling.from)}
          to={titleOf(labelling.to)}
          onCancel={() => setLabelling(null)}
          onLink={(label, always) => {
            onRelate(labelling.from, labelling.to, label, always);
            setLabelling(null);
            // Its Card opens, showing the new arrow.
            setOpened({ id: labelling.from, at: null });
          }}
        />
      )}
      {adding && (
        <NewEvent
          calendar={calendar}
          starts={adding.starts}
          onCreate={create}
          onCancel={() => setAdding(null)}
        />
      )}
      {deleting &&
        (() => {
          // Its Events can move to any other column: the one on its left at first
          // (or right, for the leftmost).
          const order = [...pins, ...loose];
          const i = order.findIndex((c) => c.id === deleting);
          const next = order[i - 1] ?? order[i + 1];
          const others = order.filter((c) => c.id !== deleting);
          return (
            <DeleteColumn
              name={columns.find((c) => c.id === deleting)?.name || "Untitled column"}
              events={events
                .filter((e) => columnOf(columns, e).id === deleting)
                .map((e) => e.title || "Untitled Event")}
              others={others}
              next={next.id}
              onCancel={() => setDeleting(null)}
              onDelete={(move) => {
                onDeleteColumn(deleting, move);
                setDeleting(null);
                setOpened(null);
              }}
            />
          );
        })()}
    </div>
  );
}

// Lists a column's Events when deleting it, if there are no more than this.
const LIST_MAX = 8;

function DeleteColumn({
  name,
  events,
  others,
  next,
  onCancel,
  onDelete,
}: {
  name: string;
  // The titles of the Events in it.
  events: string[];
  // The columns they could move to, left to right, and the one offered first.
  others: Column[];
  next: string;
  onCancel: () => void;
  // The column to move them to, or null to delete them forever.
  onDelete: (move: string | null) => void;
}) {
  const [forever, setForever] = useState(false);
  const [target, setTarget] = useState(next);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  return (
    <dialog ref={showAsModal} onClose={onCancel}>
      <p>Delete the column "{name}"?</p>
      {events.length > 0 &&
        (forever ? (
          <p className="error">
            {events.length === 1 ? "Its Event will be" : `All ${events.length} of its Events will be`} deleted
            forever. This action cannot be undone.
          </p>
        ) : (
          <>
            <p className="error">
              Warning: {events.length === 1 ? "there is 1 Event" : `there are ${events.length} Events`} in this
              column{events.length <= LIST_MAX ? ":" : "."}
            </p>
            {events.length <= LIST_MAX && (
              <ul className="tl-going">
                {events.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            )}
            <p>
              Move {events.length === 1 ? "it" : "them"} to another column, or delete{" "}
              {events.length === 1 ? "it" : "them"} forever?
            </p>
            <label className="tl-move">
              Move to{" "}
              <select aria-label="Move to column" value={target} onChange={(e) => setTarget(e.target.value)}>
                {others.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || "Untitled column"}
                  </option>
                ))}
              </select>
            </label>
          </>
        ))}
      <div className="choices">
        <button autoFocus onClick={onCancel}>
          Cancel
        </button>
        {!events.length ? (
          <button onClick={() => onDelete(null)}>Delete column</button>
        ) : forever ? (
          <button onClick={() => onDelete(null)}>
            Delete column and {events.length === 1 ? "Event" : "Events"} forever
          </button>
        ) : (
          <>
            <button onClick={() => onDelete(target)}>Move and delete column</button>
            <button onClick={() => setForever(true)}>Delete forever…</button>
          </>
        )}
      </div>
    </dialog>
  );
}

// ---- An open Card, to read: everything about an Event ----

// The search bar: finds Events by title and Card text, listed in date order.
// Picking one jumps to it (its Card opens).
function EventSearch({
  calendar,
  events,
  input,
  onPick,
}: {
  calendar: Calendar;
  events: EventRow[];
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
    const out: { event: EventRow; date: DateParts | null; inTitle: [number, number][]; inNote: [number, number][] }[] = [];
    for (const event of events) {
      const title = event.title || "Untitled Event";
      const all = folded(`${title}\n${event.note}`).text;
      if (!words.every((w) => all.includes(w))) continue;
      const slot = slotOf(calendar, event.starts);
      out.push({
        event,
        date: slot.kind === "date" ? slot.date : null,
        inTitle: spans(title, words),
        inNote: spans(event.note, words),
      });
    }
    // Date order; Events off this calendar go last.
    return out.sort((x, y) =>
      x.date && y.date ? compareDates(calendar, x.date, y.date) : x.date ? -1 : y.date ? 1 : 0
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, calendar, words.join(" ")]);

  useEffect(() => setAt(0), [text]);
  // Keeps the chosen row in sight when moving with the arrow keys.
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  function pick(i: number) {
    const f = found[i];
    if (!f) return;
    setShowing(false);
    onPick(f.event.id);
  }

  // A little of the Card text around the first match.
  function snippet(note: string, marks: [number, number][]) {
    const first = marks[0][0];
    const from = first > 30 ? note.lastIndexOf(" ", first - 25) + 1 : 0;
    const shown = note.slice(from).replace(/\s+/g, " ");
    // Marks move with the cut (spaces squeezed only after the cut, so recount).
    const again = spans(shown, words);
    return (
      <span className="tl-find-note">
        {from > 0 && "…"}
        <Marked text={shown} marks={again} />
      </span>
    );
  }

  return (
    <span className="tl-find" role="search">
      <input
        ref={input}
        type="search"
        aria-label="Search Events"
        placeholder="Search Events (Ctrl+F)" title="Search Events (Ctrl+F)"
        value={text}
        role="combobox"
        aria-expanded={showing && !!words.length}
        aria-controls="tl-find-list"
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
        }}
      />
      {showing && words.length > 0 && (
        <ul className="tl-find-list" id="tl-find-list" role="listbox" ref={list}>
          {found.length === 0 && <li className="tl-find-none">No Events match</li>}
          {found.map((f, i) => (
            <li
              key={f.event.id}
              role="option"
              aria-selected={i === at}
              className={i === at ? "chosen" : undefined}
              // Keeps the cursor in the bar, so the list stays until the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onPointerEnter={() => setAt(i)}
            >
              <span className="tl-find-title">
                <Marked text={f.event.title || "Untitled Event"} marks={f.inTitle} />
              </span>
              <span className="tl-find-date">{f.date ? shortDate(calendar, f.date) : "Not on this calendar"}</span>
              {f.inNote.length > 0 && snippet(f.event.note, f.inNote)}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

function ViewCard({
  calendar,
  event,
  style,
  linking,
  relating,
  pictures,
  onEdit,
  found,
}: {
  // Just picked from the search list: glows for a moment.
  found?: boolean;
  calendar: Calendar;
  event: EventRow;
  style: React.CSSProperties;
  linking: Linking;
  relating: Relating;
  pictures: Pictures;
  onEdit: () => void;
}) {
  const dateOf = (value: string) => {
    const slot = slotOf(calendar, value);
    return slot.kind === "date" ? slot.date : null;
  };
  const from = dateOf(event.starts);
  const present = calendar.presentDay ? fromPresent(calendar, calendar.presentDay) : null;
  const ongoing = event.ends === "present";
  const to = ongoing ? present : event.ends ? dateOf(event.ends) : null;
  const length = from && to ? lengthOf(calendar, from, to, ongoing) : null;
  const ids = new Set(linking.eventLinks.filter((l) => l.event_id === event.id).map((l) => l.article_id));
  const linked = linking.articles
    .filter((a) => ids.has(a.id) && !a.deleted_at)
    .sort((x, y) => x.title.localeCompare(y.title));
  // A picture taller than it is wide sits on the left, with the words beside
  // it, so the Card doesn't need scrolling.
  const [tallId, setTallId] = useState<string | null>(null);
  const tall = !!event.image_id && tallId === event.image_id;
  const pic = event.image_id && (
    <div
      className="tl-pic"
      onLoadCapture={(e) => {
        const img = e.target as HTMLImageElement;
        if (img.naturalWidth) setTallId(img.naturalHeight > img.naturalWidth ? event.image_id : null);
      }}
    >
      {pictures.show(event.image_id)}
    </div>
  );

  return (
    // The Card it opens from lies beneath, so a double-click lands here.
    <div
      className={`tl-open tl-read${found ? " tl-found" : ""}${tall ? " tl-tall" : ""}`}
      // The glow takes the Card's colour.
      style={{ ...tint(event.colour ?? null), ...style }}
      role="dialog"
      aria-label="Event"
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest("button")) onEdit();
      }}
    >
      {tall && pic}
      <h3>{event.title || "Untitled Event"}</h3>
      <p className="tl-when">
        {from ? formatDate(calendar, from) : "A date not on the calendar in use"}
        {event.ends && (
          <>
            {" "}
            to {ongoing ? "the present day" : to ? formatDate(calendar, to) : "a date not on the calendar in use"}
          </>
        )}
      </p>
      {length && <p className="tl-when">Lasts {length}</p>}
      {event.note.trim() && <p className="tl-note">{event.note}</p>}
      {!tall && pic}
      {linked.length > 0 && (
        <section className="tl-links" aria-label="Linked articles">
          <h3>Linked articles</h3>
          <ul>
            {linked.map((a) => (
              <li key={a.id}>
                <LinkedArticle event={event.id} a={a} linking={linking} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <RelatedEvents event={event} relating={relating} editing={false} />
      <div className="choices">
        <button title="Link this Event to another Event" onClick={() => relating.onStart(event.id)}>Link to…</button>
        <button title="Edit this Event (or double-click it)" autoFocus onClick={onEdit}>
          Edit
        </button>
      </div>
    </div>
  );
}

// ---- An open Card: everything about an Event, edited in place ----

function OpenCard({
  calendar,
  event,
  style,
  linking,
  relating,
  columns,
  pictures,
  onChange,
  onDelete,
}: {
  calendar: Calendar;
  event: EventRow;
  style: React.CSSProperties;
  linking: Linking;
  relating: Relating;
  columns: Column[];
  pictures: Pictures;
  onChange: (change: EventChange) => void;
  onDelete: () => void;
}) {
  const dateOf = (value: string) => {
    const slot = slotOf(calendar, value);
    return slot.kind === "date" ? slot.date : null;
  };
  const from = dateOf(event.starts);
  const present = calendar.presentDay ? fromPresent(calendar, calendar.presentDay) : null;
  const ongoing = event.ends === "present";
  const to = ongoing ? present : event.ends ? dateOf(event.ends) : null;
  const backwards = !!from && !!to && compareDates(calendar, to, from) < 0;
  const length = from && to ? lengthOf(calendar, from, to, ongoing) : null;

  return (
    <div className="tl-open" style={style} role="dialog" aria-label="Event">
      <input
        className="tl-title"
        aria-label="Title"
        placeholder="Event title"
        value={event.title}
        onChange={(e) => onChange({ title: e.target.value })}
        onBlur={() => {
          if (!event.title.trim()) onChange({ title: "Untitled Event" });
        }}
      />
      <div className="tl-dates">
        <span>Start</span>
        <DateEntry
          cal={calendar}
          value={event.starts}
          role="born"
          what="start date"
          notBefore={null}
          notAfter={null}
          notes={from ? [] : ["This date isn't on the calendar in use."]}
          readOnly={false}
          // Every Event needs a start, so clearing it is ignored.
          onChange={(value) => {
            if (value) onChange({ starts: value });
          }}
        />
        <span>End</span>
        <div>
          {!ongoing && (
            <DateEntry
              cal={calendar}
              value={event.ends ?? ""}
              role="died"
              what="end date"
              earliest="the start"
              notBefore={from}
              notAfter={null}
              notes={backwards ? ["The end is before the start."] : []}
              readOnly={false}
              onChange={(value) => onChange({ ends: value || null })}
            />
          )}
          {(present || ongoing) && (
            <label>
              <input
                type="checkbox"
                checked={ongoing}
                onChange={(e) => onChange({ ends: e.target.checked ? "present" : null })}
              />{" "}
              Until the present day
            </label>
          )}
          {ongoing && backwards && <p className="error">The start is after the present day.</p>}
          {ongoing && !present && <p className="error">The calendar in use has no present day.</p>}
          {event.ends && (
            <label>
              <input
                type="checkbox"
                checked={event.full_length !== 0}
                onChange={(e) => onChange({ full_length: e.target.checked ? 1 : 0 })}
              />{" "}
              Show for its whole length
            </label>
          )}
        </div>
        <span>Colour</span>
        <div className="tl-colours" role="radiogroup" aria-label="Card colour">
          {[null, ...CARD_COLOURS].map((c) => {
            const name = c ? c.name : null;
            const on = (event.colour ?? null) === name;
            return (
              <button
                key={name ?? "plain"}
                role="radio"
                aria-checked={on}
                aria-label={name ?? "plain"}
                title={name ? name[0].toUpperCase() + name.slice(1) : "Plain (no colour)"}
                className={c ? (on ? "on" : "") : on ? "plain on" : "plain"}
                style={c ? { background: c.edge } : undefined}
                onClick={() => onChange({ colour: name })}
              />
            );
          })}
        </div>
        {length && (
          <>
            <span>Lasts</span>
            <span>{length}</span>
          </>
        )}
        {columns.length > 1 && (
          <>
            <span>Column</span>
            <select
              aria-label="Column"
              value={columnOf(columns, event).id}
              onChange={(e) => onChange({ column_id: e.target.value })}
            >
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name || "Untitled column"}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="tl-face">
        <label>
          Shown on the Card{" "}
          <small>
            ({event.note.length}/{NOTE_MAX})
          </small>
          <textarea
            aria-label="Shown on the Card"
            placeholder="A little text for the Card"
            maxLength={NOTE_MAX}
            value={event.note}
            onChange={(e) => onChange({ note: e.target.value.slice(0, NOTE_MAX) })}
          />
        </label>
        <div className="tl-face-pic">
          {event.image_id ? (
            <>
              <div className="tl-pic">{pictures.show(event.image_id)}</div>
              <button title="Take the image off this Event" onClick={() => onChange({ image_id: null })}>Remove image</button>
            </>
          ) : (
            <button title="Show an image on this Event"
              onClick={async () => {
                const id = await pictures.pick();
                if (id) onChange({ image_id: id });
              }}
            >
              Add image
            </button>
          )}
        </div>
      </div>
      <LinkedArticles event={event.id} linking={linking} />
      <RelatedEvents event={event} relating={relating} editing />
      <div className="choices">
        <button title="Link this Event to another Event" onClick={() => relating.onStart(event.id)}>Link to…</button>
        <button title="Move this Event to the Trash (or select it and press Delete)" onClick={onDelete}>Delete</button>
      </div>
    </div>
  );
}

// ---- An Event's linked articles: pick one, or make a title-only one ----

function LinkedArticles({ event, linking }: { event: string; linking: Linking }) {
  const { articles, eventLinks, onLink, onUnlink, onCreateArticle } = linking;
  const [query, setQuery] = useState("");
  // Which choice Enter would pick.
  const [choice, setChoice] = useState(0);
  const box = useRef<HTMLInputElement>(null);

  const ids = new Set(eventLinks.filter((l) => l.event_id === event).map((l) => l.article_id));
  // Articles in the Trash drop out until they're restored.
  const linked = articles
    .filter((a) => ids.has(a.id) && !a.deleted_at)
    .sort((x, y) => x.title.localeCompare(y.title));

  const typed = query.trim();
  const wanted = typed.toLowerCase();
  const isExact = (a: ArticleChoice) => a.names.some((n) => n.trim().toLowerCase() === wanted);
  const matches = typed
    ? articles
        .filter(
          (a) =>
            !a.deleted_at &&
            !ids.has(a.id) &&
            a.names.some((n) => n.trim().toLowerCase().includes(wanted))
        )
        // Exact names first, so Enter picks the one you typed.
        .sort((x, y) => Number(isExact(y)) - Number(isExact(x)))
        .slice(0, 8)
    : [];
  const exact = typed ? articles.filter(isExact) : [];
  // Only offered when no article outside the Trash already has that name.
  const canCreate = !!typed && exact.every((a) => a.deleted_at);
  const choices = matches.map((a) => ({
    key: a.id,
    label: a.title || "Untitled",
    hint: "",
    pick: () => onLink(event, a.id),
  }));
  if (canCreate) {
    choices.push({
      key: "new",
      label: `Create "${typed}" and link`,
      hint: exact.length ? "One by that name is in the Trash" : "",
      pick: () => onLink(event, onCreateArticle(typed)),
    });
  }
  const current = Math.min(choice, choices.length - 1);

  function pick(i: number) {
    choices[i].pick();
    setQuery("");
    setChoice(0);
    box.current?.focus();
  }

  return (
    <section className="related tl-links" aria-label="Linked articles">
      <h3>Linked articles</h3>
      {linked.length > 0 && (
        <ul>
          {linked.map((a) => (
            <li key={a.id}>
              <LinkedArticle event={event} a={a} linking={linking} />
              <button
                className="remove"
                aria-label={`Remove link to ${a.title || "Untitled"}`}
                title="Remove link (the article stays)"
                onClick={() => onUnlink(event, a.id)}
              >
                {"\u00d7"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={box}
        aria-label="Link an article"
        placeholder="Link an article: type a name"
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
          if (!choices.length) return;
          if (e.key === "Enter") {
            e.preventDefault();
            pick(current);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const by = e.key === "ArrowDown" ? 1 : -1;
            setChoice((current + by + choices.length) % choices.length);
          }
        }}
      />
      {choices.length > 0 && (
        <div className="choose">
          {choices.map((c, i) => (
            <button
              key={c.key}
              className={i === current ? "item selected" : "item"}
              data-article={c.key === "new" ? undefined : c.key}
              onClick={() => pick(i)}
            >
              {c.label} <small>{c.hint}</small>
            </button>
          ))}
        </div>
      )}
      {typed && !choices.length && (
        <p>
          <small>Already linked.</small>
        </p>
      )}
    </section>
  );
}

// ---- An Event's links to other Events ----

// Lists them as sentences: "This caused [Battle]", "[Flood] led to this".
// Editing, each label can be changed and each link removed.
function RelatedEvents({ event: ev, relating, editing }: { event: EventRow; relating: Relating; editing: boolean }) {
  const event = ev.id;
  const mine = relating.relations.filter((r) => r.from_id === event || r.to_id === event);
  if (!mine.length) return null;
  const set = (change: EventChange) => relating.onEvent(event, change);
  return (
    <section className="tl-links tl-relations" aria-label="Linked Events">
      <h3>Linked Events</h3>
      <ul>
        {mine.map((r) => {
          const out = r.from_id === event;
          const other = out ? r.to_id : r.from_id;
          const name = (
            <button className="jump" title="Go to this Event" onClick={() => relating.onJump(other)}>
              {relating.titleOf(other)}
            </button>
          );
          const label = editing ? (
            <LabelPicker value={r.label} onChange={(label) => relating.onRelation(r.id, { label })} />
          ) : (
            <span>{labelOf(r)}</span>
          );
          return (
            <li key={r.id}>
              {out ? (
                <>
                  <span>This</span>
                  {label}
                  {name}
                </>
              ) : (
                <>
                  {name}
                  {label}
                  <span>this</span>
                </>
              )}
              {!editing && (
                <button
                  className="remove"
                  aria-label={`Remove link with ${relating.titleOf(other)}`}
                  title="Remove this link (both Events stay)"
                  onClick={() => relating.onUnrelate(r.id)}
                >
                  {"\u00d7"}
                </button>
              )}
              {editing && (
                <>
                  <label title="Show this link all the time, not just on hover">
                    <input
                      type="checkbox"
                      checked={!!r.always_show}
                      onChange={(e) => relating.onRelation(r.id, { always_show: e.target.checked ? 1 : 0 })}
                    />{" "}
                    always show
                  </label>
                  <button
                    className="remove"
                    aria-label={`Remove link with ${relating.titleOf(other)}`}
                    title="Remove this link (both Events stay)"
                    onClick={() => relating.onUnrelate(r.id)}
                  >
                    {"\u00d7"}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="tl-show">
        <label>
          <input
            type="checkbox"
            checked={!!ev.show_links}
            onChange={(e) =>
              set(
                e.target.checked
                  ? { show_links: 1 }
                  : // With nothing left showing, the spotlight goes too.
                    { show_links: 0, ...(ev.show_chain ? {} : { spotlight: 0 }) }
              )
            }
          />{" "}
          Always show this Event's links
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!ev.show_chain}
            onChange={(e) =>
              set(
                e.target.checked
                  ? { show_chain: 1 }
                  : { show_chain: 0, ...(ev.show_links ? {} : { spotlight: 0 }) }
              )
            }
          />{" "}
          Always show its whole chain of links
        </label>
        {(!!ev.show_links || !!ev.show_chain) && (
          <label>
            <input
              type="checkbox"
              checked={!!ev.spotlight}
              onChange={(e) => set({ spotlight: e.target.checked ? 1 : 0 })}
            />{" "}
            Spotlight {ev.show_chain ? "this chain" : "these links"} (fade other Events)
          </label>
        )}
        {(() => {
          // Lit by another Event's Spotlight: it can be turned off from here too.
          const others = relating.spotBy(event).filter((id) => id !== event);
          if (!others.length) return null;
          return (
            <label>
              <input
                type="checkbox"
                checked
                onChange={() => others.forEach((id) => relating.onEvent(id, { spotlight: 0 }))}
              />{" "}
              In the spotlight (from {others.map((id) => relating.titleOf(id)).join(", ")}): untick to turn it off
            </label>
          );
        })()}
      </div>
    </section>
  );
}

// A link's label: one from the list, or "Other…" to type your own.
function LabelPicker({ value, onChange, autoFocus }: { value: string; onChange: (label: string) => void; autoFocus?: boolean }) {
  const [other, setOther] = useState(!!value && !RELATION_LABELS.includes(value));
  // Only a box just asked for takes the typing.
  const [chose, setChose] = useState(false);
  return (
    <span className="tl-label-pick">
      <select
        aria-label="Link label"
        autoFocus={autoFocus}
        value={other ? OTHER : value}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setOther(true);
            setChose(true);
            onChange("");
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
      >
        <option value="">(no label)</option>
        {RELATION_LABELS.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
        <option value={OTHER}>Other…</option>
      </select>
      {other && (
        <input
          aria-label="Your own label"
          placeholder="Type a label"
          autoFocus={chose}
          maxLength={LABEL_MAX}
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, LABEL_MAX))}
        />
      )}
    </span>
  );
}
// The drop-down's choice for typing your own label.
const OTHER = "__other__";

// The box that asks for a new link's label.
function NewRelation({
  from,
  to,
  onLink,
  onCancel,
}: {
  from: string;
  to: string;
  onLink: (label: string, always: boolean) => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState("");
  const [always, setAlways] = useState(false);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  return (
    <dialog className="tl-relate" ref={showAsModal} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onLink(label.trim(), always);
        }}
      >
        <p>Link these Events. The arrow points from the first to the second.</p>
        <p className="tl-relate-line">
          <strong>{from}</strong>
          <LabelPicker value={label} onChange={setLabel} autoFocus />
          <strong>{to}</strong>
        </p>
        <label>
          <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> Always show this
          link on the Timeline
        </label>
        <div className="choices">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit">Link</button>
        </div>
      </form>
    </dialog>
  );
}

// ---- The New Event box ----

function NewEvent({
  calendar,
  starts: first,
  onCreate,
  onCancel,
}: {
  calendar: Calendar;
  starts: string;
  onCreate: (title: string, starts: string, ends: string | null) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [starts, setStarts] = useState(first);
  const [ends, setEnds] = useState("");
  const [ongoing, setOngoing] = useState(false);
  // Drop-downs left open haven't been Set, so Create waits for them.
  const [pickingStart, setPickingStart] = useState(false);
  const [pickingEnd, setPickingEnd] = useState(false);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  const dateOf = (value: string) => {
    const slot = slotOf(calendar, value);
    return slot.kind === "date" ? slot.date : null;
  };
  const from = dateOf(starts);
  const present = calendar.presentDay ? fromPresent(calendar, calendar.presentDay) : null;
  const to = ongoing ? present : dateOf(ends);
  const backwards = !!from && !!to && compareDates(calendar, to, from) < 0;
  const ready = !!title.trim() && !!from && !backwards && !pickingStart && (ongoing || !pickingEnd);

  return (
    <dialog className="tl-new" ref={showAsModal} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onCreate(title.trim(), starts, ongoing ? "present" : ends || null);
        }}
      >
        <input
          className="tl-title"
          aria-label="Title"
          placeholder="Event title"
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {/* Enter in a date box mustn't create the Event, nor a button here submit it. */}
        <div
          className="tl-dates"
          onClickCapture={(e) => {
            if ((e.target as Element).closest("button")) e.preventDefault();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.target as Element).tagName === "INPUT") e.preventDefault();
          }}
        >
          <span>Start</span>
          <DateEntry
            cal={calendar}
            value={starts}
            role="born"
            what="start date"
            notBefore={null}
            notAfter={null}
            notes={[]}
            readOnly={false}
            onChange={setStarts}
            onPicking={setPickingStart}
          />
          <span>End (optional)</span>
          <div>
            {!ongoing && (
              <DateEntry
                cal={calendar}
                value={ends}
                role="died"
                what="end date"
                earliest="the start"
                notBefore={from}
                notAfter={null}
                notes={backwards ? ["The end is before the start."] : []}
                readOnly={false}
                onChange={setEnds}
                onPicking={setPickingEnd}
              />
            )}
            {present && (
              <label>
                <input type="checkbox" checked={ongoing} onChange={(e) => setOngoing(e.target.checked)} />{" "}
                Until the present day
              </label>
            )}
            {ongoing && backwards && <p className="error">The start is after the present day.</p>}
          </div>
        </div>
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

// ---- The page ----

export default function Timelines({
  project,
  timelines,
  setTimelines,
  events,
  setEvents,
  articles,
  eventLinks,
  relations,
  setRelations,
  onLink,
  onUnlink,
  onDates,
  onCreateArticle,
  onOpenArticle,
  onLabelLink,
  focus,
  onFocused,
  calendar,
  save,
  remember,
  chosenId,
  setChosenId,
  pictures,
  trashButton,
}: {
  // The Trash button, at the very bottom of the list.
  trashButton?: React.ReactNode;
  // Pictures on Cards, from this Project's Gallery.
  pictures: Pictures;
  project: string;
  timelines: TimelineRow[];
  setTimelines: (change: (list: TimelineRow[]) => TimelineRow[]) => void;
  events: EventRow[];
  setEvents: (change: (list: EventRow[]) => EventRow[]) => void;
  // This Project's articles, for linking.
  articles: ArticleChoice[];
  eventLinks: EventLink[];
  // Links between Events, in every Project.
  relations: EventRelation[];
  setRelations: (change: (list: EventRelation[]) => EventRelation[]) => void;
  onLink: (event: string, article: string, label?: string) => void;
  onUnlink: (event: string, article: string) => void;
  onLabelLink: (event: string, article: string, text: string) => void;
  // An Event's dates changed here: an article they came from follows.
  onDates: (event: string, starts: string, ends: string | null) => void;
  onCreateArticle: (title: string) => string;
  onOpenArticle: (id: string) => void;
  // An Event to open, chosen from an article.
  focus: string | null;
  onFocused: () => void;
  // The applied data of the calendar in use.
  calendar: string | null;
  save: (sql: string, values: (string | number | null)[]) => void;
  // Saves where you are, which isn't an edit.
  remember: (id: string, view: string) => void;
  // The Timeline shown, kept by the app so it can be reopened next time.
  chosenId: string | null;
  setChosenId: (id: string | null) => void;
}) {
  const mine = timelines.filter((t) => t.project_id === project);
  const row = mine.find((t) => t.id === chosenId) ?? mine[0];
  const cal = useMemo(() => (calendar ? readCalendar(calendar) : null), [calendar]);
  const [renaming, setRenaming] = useState(false);
  // While choosing Timelines to delete: the ticked ones. And whether the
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
    const names = new Set(mine.map((t) => t.name));
    let name = "New Timeline";
    for (let n = 2; names.has(name); n++) name = `New Timeline ${n}`;
    const made: TimelineRow = { id: crypto.randomUUID(), project_id: project, name, view: null, columns: null };
    save("INSERT INTO timelines (id, project_id, name) VALUES ($1, $2, $3)", [made.id, project, name]);
    setTimelines((list) => [...list, made]);
    setChosenId(made.id);
    setRenaming(true);
  }

  function rename(id: string, name: string) {
    setTimelines((list) => list.map((t) => (t.id === id ? { ...t, name } : t)));
    save("UPDATE timelines SET name = $1 WHERE id = $2", [name, id]);
  }

  function finishRenaming() {
    if (row && !row.name.trim()) rename(row.id, "Untitled Timeline");
    setRenaming(false);
  }

  const here = events.filter((e) => e.timeline_id === row?.id && !e.deleted_at);
  // A link to an Event in the Trash is hidden until it's restored.
  const hereIds = new Set(here.map((e) => e.id));
  const shownRelations = relations.filter((r) => hereIds.has(r.from_id) && hereIds.has(r.to_id));

  function relate(from: string, to: string, label: string, always: boolean) {
    // The same link twice would draw one arrow over the other.
    if (relations.some((r) => r.from_id === from && r.to_id === to && r.label === label)) return;
    const id: string = crypto.randomUUID();
    const always_show = always ? 1 : 0;
    save("INSERT INTO event_relations (id, from_id, to_id, label, always_show) VALUES ($1, $2, $3, $4, $5)", [
      id,
      from,
      to,
      label,
      always_show,
    ]);
    setRelations((list) => [...list, { id, from_id: from, to_id: to, label, always_show }]);
  }
  function changeRelation(id: string, change: RelationChange) {
    const keys = Object.keys(change) as (keyof RelationChange)[];
    if (!keys.length) return;
    save(
      `UPDATE event_relations SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => change[k] ?? null), id]
    );
    setRelations((list) => list.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }
  function unrelate(id: string) {
    save("DELETE FROM event_relations WHERE id = $1", [id]);
    setRelations((list) => list.filter((r) => r.id !== id));
  }

  function addEvent(timeline: string, title: string, starts: string, ends: string | null, column: string) {
    const id: string = crypto.randomUUID();
    save(
      "INSERT INTO events (id, project_id, timeline_id, title, starts, ends, column_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [id, project, timeline, title, starts, ends, column]
    );
    setEvents((list) => [
      ...list,
      {
        id,
        project_id: project,
        timeline_id: timeline,
        title,
        starts,
        ends,
        summary: "",
        deleted_at: null,
        column_id: column,
        note: "",
        image_id: null,
        full_length: 1,
        show_links: 0,
        show_chain: 0,
        spotlight: 0,
        colour: null,
        source: null,
      },
    ]);
  }

  const columns = useMemo(() => (row ? columnsOf(row) : []), [row]);

  function saveColumns(id: string, list: Column[]) {
    const json = JSON.stringify(list);
    setTimelines((all) => all.map((t) => (t.id === id ? { ...t, columns: json } : t)));
    save("UPDATE timelines SET columns = $1 WHERE id = $2", [json, id]);
  }

  // A deleted column's Events move to another column, or are deleted forever.
  // Any of them already in the Trash land in the first column if restored.
  function deleteColumn(id: string, moveTo: string | null) {
    if (!row || columns.length < 2) return;
    const going = new Set(here.filter((e) => columnOf(columns, e).id === id).map((e) => e.id));
    if (moveTo) {
      for (const e of going) save("UPDATE events SET column_id = $1 WHERE id = $2", [moveTo, e]);
      setEvents((list) => list.map((e) => (going.has(e.id) ? { ...e, column_id: moveTo } : e)));
    } else {
      // The database drops their links to articles itself.
      for (const e of going) save("DELETE FROM events WHERE id = $1", [e]);
      setEvents((list) => list.filter((e) => !going.has(e.id)));
    }
    saveColumns(
      row.id,
      columns.filter((c) => c.id !== id)
    );
  }

  // Saves each change as it's made.
  function changeEvent(id: string, change: EventChange) {
    const keys = Object.keys(change) as (keyof EventChange)[];
    if (!keys.length) return;
    setEvents((list) => list.map((e) => (e.id === id ? { ...e, ...change } : e)));
    if ("starts" in change || "ends" in change) {
      const was = events.find((e) => e.id === id);
      if (was?.source) {
        onDates(id, change.starts ?? was.starts, "ends" in change ? change.ends ?? null : was.ends);
      }
    }
    save(
      `UPDATE events SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => change[k] ?? null), id]
    );
  }

  // Deleted Events go to the Trash.
  function trashEvent(id: string) {
    const deletedAt = new Date().toISOString();
    save("UPDATE events SET deleted_at = $1 WHERE id = $2", [deletedAt, id]);
    setEvents((list) => list.map((e) => (e.id === id ? { ...e, deleted_at: deletedAt } : e)));
  }

  // "Name (copy)", or "(copy 2)" and so on if that's taken.
  function copyName(name: string) {
    const names = new Set(mine.map((x) => x.name));
    // A copy of a copy is numbered, not "(copy) (copy)".
    const base = `${name.replace(/ \(copy( \d+)?\)$/, "").trim() || "Untitled Timeline"} (copy`;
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

  // Copies the open Timeline: its columns, its Events (not those in the
  // Trash), their links to articles and to each other, then opens the copy.
  function duplicate() {
    if (!row) return;
    const ids = new Map<string, string>();
    const copied = here.map((e) => {
      const id = crypto.randomUUID();
      ids.set(e.id, id);
      return { ...e, id };
    });
    const made: TimelineRow = {
      id: crypto.randomUUID(),
      project_id: project,
      name: copyName(row.name),
      view: remap(row.view, ids),
      columns: row.columns,
    };
    insert("timelines", made);
    const newEvents = copied.map((e) => ({ ...e, timeline_id: made.id }));
    for (const e of newEvents) insert("events", e);
    for (const l of eventLinks) {
      const id = ids.get(l.event_id);
      if (id) onLink(id, l.article_id, l.label);
    }
    const newRelations = relations
      .filter((r) => ids.has(r.from_id) && ids.has(r.to_id))
      .map((r) => ({ ...r, id: crypto.randomUUID(), from_id: ids.get(r.from_id)!, to_id: ids.get(r.to_id)! }));
    for (const r of newRelations) insert("event_relations", r);
    setTimelines((list) => [...list, made]);
    setEvents((list) => [...list, ...newEvents]);
    setRelations((list) => [...list, ...newRelations]);
    setRenaming(false);
    setChosenId(made.id);
  }

  // Deletes the ticked Timelines for good.
  function removeMany(ids: string[]) {
    for (const id of ids) save("DELETE FROM timelines WHERE id = $1", [id]);
    const gone = new Set(ids);
    setTimelines((list) => list.filter((t) => !gone.has(t.id)));
    // The database removes their Events itself.
    setEvents((list) => list.filter((c) => !gone.has(c.timeline_id)));
    if (row && gone.has(row.id)) setChosenId(null);
    setPicking(null);
    setDeleting(false);
  }

  const usable = !!cal && cal.months.some((month) => (month.days ?? 0) > 0);

  return (
    <div className="timelines">
      <div className="tl-list">
        <button title="Start a new, empty Timeline" className="new" disabled={!!picking} onClick={add}>
          New Timeline
        </button>
        {row && (
          <button title="Change this Timeline's name" className="new" disabled={!!picking} onClick={() => setRenaming(true)}>
            Rename Timeline
          </button>
        )}
        {row && (
          <button title="Make a copy of this Timeline" className="new" disabled={!!picking} onClick={duplicate}>
            Duplicate Timeline
          </button>
        )}
        <div className="tl-names">
          {mine.map((t) => {
            const ticked = !!picking?.has(t.id);
            return (
              !picking && renaming && t.id === row?.id ? (
                <input
                  key={t.id}
                  className="tl-name"
                  aria-label="Timeline name"
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  value={t.name}
                  onChange={(e) => rename(t.id, e.target.value)}
                  onBlur={finishRenaming}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") finishRenaming();
                  }}
                />
              ) : (
                <button
                  key={t.id}
                  className={(t.id === row?.id ? "item selected" : "item") + (picking ? " picking" : "")}
                  aria-pressed={picking ? ticked : undefined}
                  onClick={() => {
                    if (picking) {
                      setPicking((set) => {
                        const now = new Set(set);
                        if (now.has(t.id)) now.delete(t.id);
                        else now.add(t.id);
                        return now;
                      });
                      return;
                    }
                    setRenaming(false);
                    setChosenId(t.id);
                  }}
                >
                  {picking && (
                    <input type="checkbox" tabIndex={-1} aria-hidden="true" checked={ticked} readOnly />
                  )}
                  {t.name || "Untitled Timeline"}
                </button>
              )
            );
          })}
        </div>
        {picking ? (
          <div className="list-actions tl-delete">
            <button title="Delete the ticked Timelines (asks first)" className="new" disabled={!picking.size} onClick={() => setDeleting(true)}>
              Delete {picking.size || ""}
            </button>
            <button className="new" onClick={() => setPicking(null)}>
              Cancel
            </button>
          </div>
        ) : (
          row && (
            <button
              className="new tl-delete"
              title="Choose Timelines to delete"
              onClick={() => {
                setRenaming(false);
                setPicking(new Set([row.id]));
              }}
            >
              Delete Timeline
            </button>
          )
        )}
        {trashButton}
      </div>
      {!row ? (
        <p>No Timelines yet.</p>
      ) : !usable ? (
        <p>The calendar in use has no months yet. Add some on the Calendars page.</p>
      ) : (
        <Canvas
          key={row.id}
          calendar={cal!}
          saved={row.view}
          onMove={(view) => remember(row.id, view)}
          events={here}
          onCreate={(title, starts, ends, column) => addEvent(row.id, title, starts, ends, column)}
          columns={columns}
          onColumns={(list) => saveColumns(row.id, list)}
          onDeleteColumn={deleteColumn}
          pictures={pictures}
          relations={shownRelations}
          onRelate={relate}
          onRelation={changeRelation}
          onUnrelate={unrelate}
          onChange={changeEvent}
          onDelete={trashEvent}
          linking={{ articles, eventLinks, onLink, onUnlink, onCreateArticle, onOpenArticle, onLabel: onLabelLink }}
          focus={focus}
          onFocused={onFocused}
        />
      )}
      {deleting && picking && picking.size > 0 && (() => {
        const going = mine.filter((t) => picking.has(t.id));
        const gone = new Set(going.map((t) => t.id));
        const count = events.filter((c) => gone.has(c.timeline_id) && !c.deleted_at).length;
        return (
          <dialog ref={showAsModal} onClose={() => { setDeleting(false); setPicking(null); }}>
            <p>
              {going.length === 1
                ? `Delete the Timeline "${going[0].name || "Untitled Timeline"}"?`
                : `Delete these ${going.length} Timelines?`}
            </p>
            {going.length > 1 && (
              <ul className="tl-going">
                {going.map((t) => (
                  <li key={t.id}>{t.name || "Untitled Timeline"}</li>
                ))}
              </ul>
            )}
            {count > 0 && (
              <p>
                {going.length === 1 ? "Its" : "Their"} Events go with {going.length === 1 ? "it" : "them"} ({count}).
              </p>
            )}
            <p>This action cannot be undone.</p>
            <div className="choices">
              <button autoFocus onClick={() => { setDeleting(false); setPicking(null); }}>
                Cancel
              </button>
              <button onClick={() => removeMany(going.map((t) => t.id))}>
                {going.length === 1 ? "Delete Timeline" : `Delete ${going.length} Timelines`}
              </button>
            </div>
          </dialog>
        );
      })()}
    </div>
  );
}export { folded, spans, Marked } from "./searchText";