import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ACCENTS } from "./theme";
import { LinkTextBox, RelabelButton } from "./LinkText";
import { folded, spans, Marked } from "./searchText";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { drawMap, type ExportChoice, type MapScene } from "./mapExport";
import "./Maps.css";
import { edgeLoop } from "./edgeScroll";

// A Project's maps. Each is one picture from the Gallery. "view" is where you
// were on it: the scroll and zoom, as JSON.
export type MapRow = {
  id: string;
  project_id: string;
  name: string;
  image_id: string;
  view: string | null;
};
export const MAP_COLUMNS = "id, project_id, name, image_id, view";

// Where the canvas shows: the map's top left corner is (0, 0), at full size.
type View = { x: number; y: number; zoom: number };

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
// However far you pan, this much of the map stays on screen.
const KEEP_PX = 80;

function readView(saved: string | null): View | null {
  if (!saved) return null;
  try {
    const v = JSON.parse(saved);
    if ([v.x, v.y, v.zoom].every((n) => typeof n === "number" && isFinite(n)) && v.zoom > 0) {
      return { x: v.x, y: v.y, zoom: v.zoom };
    }
  } catch {
    // Unreadable: start afresh.
  }
  return null;
}

// A picture's name without its ending: "Westmarch.png" is "Westmarch".
const bareName = (name: string) => name.replace(/\.[a-z0-9]+$/i, "") || name;

// A kind of pin (City, Ruin...), shared by every map in the Project: its
// colour (a name from ACCENTS; null is the accent colour), its symbol, and
// whether its pins are hidden.
export type PinTypeRow = {
  id: string;
  project_id: string;
  name: string;
  colour: string | null;
  symbol: string;
  hidden: number;
};
export type PinTypeChange = Partial<Pick<PinTypeRow, "name" | "colour" | "symbol" | "hidden">>;
export const PIN_TYPE_COLUMNS = "id, project_id, name, colour, symbol, hidden";

// The types a Project starts with.
export const DEFAULT_PIN_TYPES: Pick<PinTypeRow, "name" | "colour" | "symbol">[] = [
  { name: "City", colour: "purple", symbol: "city" },
  { name: "Town", colour: "blue", symbol: "town" },
  { name: "Village", colour: "green", symbol: "village" },
  { name: "Castle", colour: "red", symbol: "castle" },
  { name: "Ruin", colour: "yellow", symbol: "ruin" },
  { name: "Battle", colour: "red", symbol: "battle" },
  { name: "Port", colour: "blue", symbol: "port" },
  { name: "Landmark", colour: "orange", symbol: "landmark" },
];

// The symbols, drawn by the app in a 24 by 24 box. Filled shapes, except those
// listed as lines; "holes" ones have cut-outs (even-odd fill).
export const SYMBOLS: { name: string; label: string; d: string; lines?: boolean; holes?: boolean }[] = [
  { name: "dot", label: "Dot", d: "M12 7a5 5 0 1 0 0.01 0z" },
  { name: "city", label: "City", d: "M3 21V10h4v11zM10 21V3h4v18zM17 21V7h4v14zM2 20h20v2H2z" },
  { name: "town", label: "Town", d: "M3 12 12 4l9 8h-2v9h-5v-5h-4v5H5v-9z" },
  { name: "village", label: "Village", d: "M1 14l5.5-5.5L12 14v7H1zM12 16l5.5-5.5L23 16v5H12z" },
  { name: "castle", label: "Castle", d: "M3 21V7h3v3h2V7h3v3h2V7h3v3h2V7h3v14h-7v-5a2 2 0 0 0-4 0v5z" },
  { name: "ruin", label: "Ruin", d: "M4 21V5l2.5 2.5L8 5.5l2 2V21zM12.5 17.5l8.5-2 .7 3-8.5 2zM2 20h20v2H2z" },
  { name: "battle", label: "Battle", d: "M4 4l14 14M20 4 6 18M3 17l4 4M21 17l-4 4", lines: true },
  { name: "port", label: "Port", d: "M12 7.5a2.3 2.3 0 1 0 0-.01zM12 8v13M8 11h8M4.5 14a7.5 7.5 0 0 0 15 0", lines: true },
  { name: "landmark", label: "Landmark", d: "M12 2l2.9 6.6 7.1.7-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.3l7.1-.7z" },
  { name: "mountain", label: "Mountain", d: "M1 21 9 6l4.5 7 3-4.5L23 21z" },
  { name: "forest", label: "Forest", d: "M12 2 5 11h3l-4 6h7v5h2v-5h7l-4-6h3z" },
  { name: "cave", label: "Cave", d: "M2 21C2 12 6.5 5 12 5s10 7 10 16h-5c0-5-2-9-5-9s-5 4-5 9z" },
  { name: "temple", label: "Temple", d: "M12 2 2 8h20zM3 9.5h18v2H3zM4.5 13H7v6H4.5zM10.75 13h2.5v6h-2.5zM17 13h2.5v6H17zM2 20h20v2H2z" },
  // For smaller maps (towns, buildings), added 17 Dec.
  { name: "shop", label: "Shop / market", d: "M1 3h22l-1 6H2zM2 10c1 2 3 2 4 0 1 2 3 2 4 0 1 2 3 2 4 0 1 2 3 2 4 0 1 2 3 2 4 0v1H2zM3.5 12h2.5v10H3.5zM18 12h2.5v10H18zM3.5 16h17v3h-17z" },
  { name: "inn", label: "Inn / tavern", d: "M3 3h13v4H3zM4 8h11v14H4zM15.5 9h3a3.5 3.5 0 0 1 3.5 3.5v2a3.5 3.5 0 0 1-3.5 3.5h-3v-3h3a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5h-3z" },
  { name: "graveyard", label: "Graveyard", d: "M5 21V9a7 7 0 0 1 14 0v12zM11 6h2v3h3v2h-3v6h-2v-6H8V9h3z", holes: true },
  { name: "tower", label: "Tower", d: "M6 22V10H4V3h3v2h2.5V3h5v2H17V3h3v7h-2v12zM10.5 12h3v4h-3z", holes: true },
  { name: "palace", label: "Palace", d: "M2 18 3 6l5 5 4-8 4 8 5-5 1 12zM2 19.5h20V22H2z" },
  { name: "ship", label: "Ship", d: "M2 14h20l-3.5 7h-13zM11 2h2v11h-2zM14 3.5 21 12h-7zM10 6l-6 6h6z" },
  { name: "monument", label: "Monument", d: "M12 1l3 4v13H9V5zM5 19h14v3H5z" },
  { name: "healer", label: "Healer", d: "M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5z" },
  { name: "flag", label: "Meeting point", d: "M4 1h2.5v22H4zM8 2h14l-3.5 5L22 12H8z" },
  { name: "mystery", label: "Mystery", d: "M7.5 8a4.5 4.5 0 1 1 6.8 3.9C12.8 12.8 12 13.8 12 15.5M12 20.5v.3", lines: true },
];

// A type's colour, for CSS.
export function colourOf(colour: string | null) {
  const a = ACCENTS.find((x) => x.name === colour);
  return a ? `light-dark(${a.light}, ${a.dark})` : "var(--accent)";
}

// A symbol, centred on (cx, cy), "size" across.
function Symbol({ name, cx, cy, size }: { name: string; cx: number; cy: number; size: number }) {
  const s = SYMBOLS.find((x) => x.name === name);
  if (!s) return null;
  const k = size / 24;
  return (
    <path
      className={s.lines ? "map-sym lines" : "map-sym"}
      d={s.d}
      fillRule={s.holes ? "evenodd" : undefined}
      transform={`translate(${cx - 12 * k} ${cy - 12 * k}) scale(${k})`}
    />
  );
}

// A pin on a map: x and y are the spot it points at, in the map's own pixels.
export type PinRow = {
  id: string;
  project_id: string;
  map_id: string;
  name: string;
  x: number;
  y: number;
  // Its type; null is a plain pin.
  type_id: string | null;
  // The article it's linked to, and the map it opens, if any.
  article_id: string | null;
  link_map: string | null;
  // The text the article link shows instead of its title (21 Dec 2026).
  article_label: string;
};
export type PinChange = Partial<Pick<PinRow, "name" | "x" | "y" | "type_id" | "article_id" | "link_map" | "article_label">>;
export const PIN_COLUMNS = "id, project_id, map_id, name, x, y, type_id, article_id, link_map, article_label";
const PIN_VALUES = "$1, $2, $3, $4, $5, $6, $7, $8, $9, $10";

// A text label on a map: x and y are its middle, in the map's own pixels.
// Size is one of LABEL_SIZES; angle in degrees, clockwise. Labels are white
// with a black edge, like subtitles (Don, 16 Dec): "colour" is no longer used.
export type LabelRow = {
  id: string;
  project_id: string;
  map_id: string;
  text: string;
  x: number;
  y: number;
  size: string;
  bold: number;
  italic: number;
  colour: string | null;
  angle: number;
};
export type LabelChange = Partial<Pick<LabelRow, "text" | "x" | "y" | "size" | "bold" | "italic" | "colour" | "angle">>;
export const LABEL_COLUMNS = "id, project_id, map_id, text, x, y, size, bold, italic, colour, angle";
const LABEL_VALUES = "$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11";
// How tall a label's letters are, as a share of the map's longer side, so a
// label is the same part of any map, and grows and shrinks with it.
const LABEL_SIZES = [
  { size: "s", name: "Small", share: 0.01 },
  { size: "m", name: "Medium", share: 0.016 },
  { size: "l", name: "Large", share: 0.026 },
  { size: "h", name: "Huge", share: 0.042 },
];
export const shareOf = (size: string) => (LABEL_SIZES.find((x) => x.size === size) ?? LABEL_SIZES[1]).share;
const HIDE_LABELS_KEY = "wyrdwright.mapHideLabels";
// A label's box is taller than a pin's.
const LABEL_BOX_TALL = 230;

// Names show beside every pin from this zoom up; below it, on hover.
const NAMES_ZOOM = 0.5;
// About how much room a pin's box takes.
const BOX_WIDE = 270;
const BOX_TALL = 170;
const HIDE_NAMES_KEY = "wyrdwright.mapHideNames";
// The last choices in the Export picture box.
const EXPORT_KEY = "wyrdwright.mapExport";
// A press that moves less than this is a click, not a drag.
const DRAG_PX = 4;
const UNDO_STEPS = 50;

// What Ctrl+Z takes back, latest last.
type Undo =
  | { created: string }
  | { moved: string; from: { x: number; y: number } }
  | { deleted: PinRow }
  | { labelMade: string }
  | { labelMoved: string; from: { x: number; y: number } }
  | { labelGone: LabelRow };

// An article, as a pin's link sees it.
export type MapArticle = { id: string; title: string; deleted_at: string | null; names: string[] };

// Typing a name: the articles that match, then a new article by that name.
function ArticlePicker({ articles, onPick }: { articles: MapArticle[]; onPick: (pick: { id: string } | { create: string }) => void }) {
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState(0);
  const wanted = query.trim().toLowerCase();
  const isExact = (a: MapArticle) => a.names.some((n) => n.trim().toLowerCase() === wanted);
  const found = wanted
    ? articles
        .filter((a) => !a.deleted_at && a.names.some((n) => n.toLowerCase().includes(wanted)))
        .sort((x, y) => Number(isExact(y)) - Number(isExact(x)))
        .slice(0, 8)
    : [];
  const choices: { key: string; label: string; id: string | null }[] = found.map((a) => ({
    key: a.id,
    label: a.title || "Untitled",
    id: a.id,
  }));
  if (wanted && !articles.some((a) => !a.deleted_at && isExact(a))) {
    choices.push({ key: "new", label: `New article "${query.trim()}"`, id: null });
  }
  const current = Math.min(choice, choices.length - 1);
  function pick(c: { id: string | null }) {
    onPick(c.id ? { id: c.id } : { create: query.trim() });
    setQuery("");
    setChoice(0);
  }
  return (
    <div className="map-linker">
      <input
        aria-label="Link to an article"
        placeholder="Link to an article: type a name"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setChoice(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            setQuery("");
          } else if (e.key === "Enter" && choices.length) {
            e.preventDefault();
            e.stopPropagation();
            pick(choices[Math.max(0, current)]);
          } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && choices.length) {
            e.preventDefault();
            const by = e.key === "ArrowDown" ? 1 : -1;
            setChoice((current + by + choices.length) % choices.length);
          }
        }}
      />
      {choices.length > 0 && (
        <div className="choose map-choose">
          {choices.map((c, i) => (
            <button
              type="button"
              key={c.key}
              className={i === current ? "item selected" : "item"}
              data-article={c.id ?? undefined}
              onClick={() => pick(c)}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// A pin's outline, in its 28 by 38 box; the tip is at (14, 37).
export const PIN_BODY = "M14 37C14 37 2 22.5 2 14A12 12 0 0 1 26 14C26 22.5 14 37 14 37Z";

// The pin itself, drawn by the app: its tip is the spot it marks. A typed
// pin has its type's colour and symbol; a plain one, the accent and a dot.
function PinMark({ type }: { type?: PinTypeRow }) {
  return (
    <svg
      className="map-pin-mark"
      width="28"
      height="38"
      viewBox="0 0 28 38"
      aria-hidden="true"
      style={{ "--pin": colourOf(type?.colour ?? null) } as React.CSSProperties}
    >
      <path className="map-pin-body" d={PIN_BODY} />
      <circle className="map-pin-disc" cx="14" cy="14" r={type ? 9.5 : 4.5} />
      {type && <Symbol name={type.symbol} cx={14} cy={14} size={14} />}
    </svg>
  );
}

// One map, filling the room it has. Scroll to zoom at the mouse; drag to pan.
// Double-click an empty spot to make a pin; click a pin to select it, drag to
// move it, double-click to name it; Delete deletes it; Ctrl+Z takes it back.
function Canvas({
  saved,
  onMove,
  picture,
  pins,
  types,
  hideNames,
  articles,
  maps,
  onOpenArticle,
  onCreateArticle,
  onOpenMap,
  focus,
  flash,
  onFocused,
  command,
  onCreate,
  onChange,
  onDelete,
  onRestore,
  labels,
  onCreateLabel,
  onChangeLabel,
  onDeleteLabel,
  onRestoreLabel,
  scene,
}: {
  // Filled in by the map: what it looks like now, for Export picture.
  scene: React.MutableRefObject<(() => MapScene | null) | null>;
  // This map's labels (none while labels are hidden).
  labels: LabelRow[];
  // Makes a label there and gives back its ID.
  onCreateLabel: (x: number, y: number) => string;
  onChangeLabel: (id: string, change: LabelChange) => void;
  onDeleteLabel: (id: string) => void;
  onRestoreLabel: (label: LabelRow) => void;
  // This Project's pin types.
  types: PinTypeRow[];
  // Names show only on hover.
  hideNames: boolean;
  // This Project's articles, and its other maps (for links).
  articles: MapArticle[];
  maps: MapRow[];
  onOpenArticle: (id: string) => void;
  // Makes a title-only article and gives back its ID.
  onCreateArticle: (title: string) => string;
  onOpenMap: (id: string) => void;
  // A pin to show, chosen from its article.
  focus: string | null;
  // The pin to show was picked from the search list: it glows for a moment.
  flash: boolean;
  onFocused: () => void;
  // From the buttons over the map: "n" counts presses.
  command: { kind: "centre" | "fit" | "label"; n: number } | null;
  saved: string | null;
  onMove: (view: string) => void;
  picture: React.ReactNode;
  pins: PinRow[];
  // Makes a pin there and gives back its ID.
  onCreate: (x: number, y: number) => string;
  onChange: (id: string, change: PinChange) => void;
  onDelete: (id: string) => void;
  // Puts a deleted pin back (for Ctrl+Z).
  onRestore: (pin: PinRow) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ wide: 0, tall: 0 });
  // The map's own size, once its picture has loaded.
  const [map, setMap] = useState({ wide: 0, tall: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const inner = world.current!;
    const measure = () => {
      setSize({ wide: el.clientWidth, tall: el.clientHeight });
      setMap({ wide: inner.offsetWidth, tall: inner.offsetHeight });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    watch.observe(inner);
    return () => watch.disconnect();
  }, []);

  const [view, setView] = useState<View | null>(() => readView(saved));
  // Whether the open pin's article link is having its shown text changed.
  const [relabelling, setRelabelling] = useState(false);
  // The first time a map opens: all of it, in the middle of the screen.
  useLayoutEffect(() => {
    if (view || !size.wide || !map.wide) return;
    const zoom = Math.max(MIN_ZOOM, Math.min(1, (size.wide * 0.95) / map.wide, (size.tall * 0.95) / map.tall));
    setView({ x: map.wide / 2 - size.wide / 2 / zoom, y: map.tall / 2 - size.tall / 2 / zoom, zoom });
  }, [view, size.wide, size.tall, map.wide, map.tall]);

  // Keeps part of the map on screen, however far you pan or zoom.
  const limits = useRef({ size, map });
  limits.current = { size, map };
  function keep(v: View): View {
    const { size, map } = limits.current;
    if (!map.wide || !size.wide) return v;
    const keepW = Math.min(KEEP_PX, (map.wide * v.zoom) / 2) / v.zoom;
    const keepH = Math.min(KEEP_PX, (map.tall * v.zoom) / 2) / v.zoom;
    const x = Math.min(map.wide - keepW, Math.max(keepW - size.wide / v.zoom, v.x));
    const y = Math.min(map.tall - keepH, Math.max(keepH - size.tall / v.zoom, v.y));
    return { x, y, zoom: v.zoom };
  }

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
    pending.current = JSON.stringify(view);
    const timer = window.setTimeout(flush, 500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  function flush() {
    if (pending.current !== null) report.current(pending.current);
    pending.current = null;
  }
  useEffect(() => flush, []);

  // The wheel zooms, keeping the spot under the mouse where it is. Added by
  // hand: React's own wheel events can't stop the window zooming.
  useEffect(() => {
    const el = box.current!;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : 1;
      const rect = el.getBoundingClientRect();
      setView((old) => {
        if (!old) return old;
        const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, old.zoom * Math.exp((-e.deltaY * unit) / 400)));
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const wx = old.x + mx / old.zoom;
        const wy = old.y + my / old.zoom;
        return keep({ x: wx - mx / zoom, y: wy - my / zoom, zoom });
      });
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const v = view ?? { x: 0, y: 0, zoom: 1 };
  // The view as last drawn, for the edge-scroll loop (which outlives renders).
  const viewRef = useRef(v);
  viewRef.current = v;
  // Where a point on the screen is on the map, kept on the map.
  function mapPoint(clientX: number, clientY: number) {
    const rect = box.current!.getBoundingClientRect();
    const x = v.x + (clientX - rect.left) / v.zoom;
    const y = v.y + (clientY - rect.top) / v.zoom;
    return { x: Math.max(0, Math.min(map.wide, x)), y: Math.max(0, Math.min(map.tall, y)) };
  }

  const [selected, setSelected] = useState<string | null>(null);
  // The pin whose name box is open, and whether it was just made.
  const [opened, setOpened] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const undo = useRef<Undo[]>([]);
  function remember(step: Undo) {
    undo.current = [...undo.current, step].slice(-UNDO_STEPS);
  }

  // Dragging empty space pans; a press that doesn't move lets go of the pin.
  const pan = useRef<{ x: number; y: number; from: View; moved: boolean } | null>(null);
  const [panning, setPanning] = useState(false);
  function down(e: React.PointerEvent) {
    if (e.button !== 0 || !view) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pan.current = { x: e.clientX, y: e.clientY, from: view, moved: false };
  }
  function move(e: React.PointerEvent) {
    const d = pan.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
    if (!d.moved) setPanning(true);
    d.moved = true;
    setView(keep({ ...d.from, x: d.from.x - (e.clientX - d.x) / d.from.zoom, y: d.from.y - (e.clientY - d.y) / d.from.zoom }));
  }
  function up() {
    if (pan.current && !pan.current.moved) setSelected(null);
    pan.current = null;
    setPanning(false);
  }
  // Just after a map opens, a double-click is the tail of the click that
  // opened it (on Open map, say), not a new pin.
  const openedAt = useRef(performance.now());
  function create(e: React.MouseEvent) {
    if ((e.target as Element).closest(".map-pin, .map-pin-box, .map-label") || !map.wide) return;
    if (performance.now() - openedAt.current < 800) return;
    const at = mapPoint(e.clientX, e.clientY);
    const id = onCreate(at.x, at.y);
    remember({ created: id });
    setSelected(id);
    setOpened(id);
    setFresh(id);
  }

  // Pressing a pin selects it; moving while pressed drags it.
  // Labels are pressed and dragged the same way.
  // "view": where the map was when the drag began (edge scrolling moves it).
  const drag = useRef<{ id: string; label: boolean; x: number; y: number; from: { x: number; y: number }; moved: boolean; view: View } | null>(null);
  const [dragAt, setDragAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const dragPtr = useRef({ x: 0, y: 0 });
  const edgeStop = useRef<(() => void) | null>(null);
  useEffect(() => () => edgeStop.current?.(), []);
  function pinDown(pin: { id: string; x: number; y: number }, e: React.PointerEvent, label = false) {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(pin.id);
    if (opened && opened !== pin.id) closeBox();
    if (openLabel && openLabel !== pin.id) closeLabel();
    drag.current = { id: pin.id, label, x: e.clientX, y: e.clientY, from: { x: pin.x, y: pin.y }, moved: false, view: v };
  }
  function pinMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
    d.moved = true;
    dragPtr.current = { x: e.clientX, y: e.clientY };
    setDragAt(dragSpot(d, viewRef.current));
    if (!edgeStop.current) {
      // Near the edge of the window the map scrolls that way, as in
      // Bloodlines; the dragged pin or label keeps up with the mouse.
      edgeStop.current = edgeLoop(
        () => {
          const on = !!drag.current?.moved;
          if (!on) edgeStop.current = null;
          return on;
        },
        () => dragPtr.current,
        (dx, dy) => {
          const d = drag.current;
          if (!d) return;
          const old = viewRef.current;
          const nv = keep({ ...old, x: old.x + dx / old.zoom, y: old.y + dy / old.zoom });
          viewRef.current = nv;
          setView(nv);
          setDragAt(dragSpot(d, nv));
        }
      );
    }
  }
  // Where the dragged pin or label is, for the mouse where it is now.
  function dragSpot(d: NonNullable<typeof drag.current>, at: View) {
    const x = Math.max(0, Math.min(map.wide, d.from.x + (dragPtr.current.x - d.x) / at.zoom + (at.x - d.view.x)));
    const y = Math.max(0, Math.min(map.tall, d.from.y + (dragPtr.current.y - d.y) / at.zoom + (at.y - d.view.y)));
    return { id: d.id, x, y };
  }
  function pinUp() {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && dragAt) {
      if (d.label) {
        onChangeLabel(d.id, { x: dragAt.x, y: dragAt.y });
        remember({ labelMoved: d.id, from: d.from });
      } else {
        onChange(d.id, { x: dragAt.x, y: dragAt.y });
        remember({ moved: d.id, from: d.from });
      }
    }
    setDragAt(null);
  }

  // Closing a name box. A pin just made and left without a name by Esc is
  // taken away again.
  function closeBox(cancel = false) {
    const id = opened;
    setOpened(null);
    setFresh(null);
    if (cancel && id && id === fresh && !pins.find((p) => p.id === id)?.name.trim()) {
      onDelete(id);
      undo.current = undo.current.filter((u) => !("created" in u && u.created === id));
      setSelected(null);
    }
    box.current?.focus();
  }
  // A press anywhere else closes the name box.
  useEffect(() => {
    if (!opened) return;
    function press(e: PointerEvent) {
      if (!(e.target as Element).closest(".map-pin-box")) closeBox();
    }
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  // The label whose box is open, whether it was just made, and how it was
  // when the box opened (so a label emptied and closed can come back).
  const [openLabel, setOpenLabel] = useState<string | null>(null);
  const freshLabel = useRef<string | null>(null);
  const labelBefore = useRef<LabelRow | null>(null);
  function editLabel(id: string) {
    setSelected(id);
    setOpenLabel(id);
    labelBefore.current = labels.find((l) => l.id === id) ?? null;
  }
  // Closing a label's box. A label left with no words goes: one just made
  // quietly; another so that Ctrl+Z brings it back as it was.
  function closeLabel() {
    const id = openLabel;
    setOpenLabel(null);
    const label = labels.find((l) => l.id === id);
    if (id && label && !label.text.trim()) {
      onDeleteLabel(id);
      setSelected(null);
      if (freshLabel.current === id) undo.current = undo.current.filter((u) => !("labelMade" in u && u.labelMade === id));
      else if (labelBefore.current) remember({ labelGone: labelBefore.current });
    }
    freshLabel.current = null;
    labelBefore.current = null;
    box.current?.focus();
  }
  useEffect(() => {
    if (!openLabel) return;
    function press(e: PointerEvent) {
      if (!(e.target as Element).closest(".map-label-box")) closeLabel();
    }
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openLabel, labels]);

  // Delete, Esc and Ctrl+Z, while this map is on screen and nothing is being typed.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!box.current?.offsetParent || document.querySelector("dialog[open]")) return;
    const t = e.target as Element | null;
    if (t?.closest?.("input, textarea, select, [contenteditable='true']")) return;
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") {
      const step = undo.current.pop();
      if (!step) return;
      e.preventDefault();
      if ("created" in step) onDelete(step.created);
      else if ("moved" in step) onChange(step.moved, step.from);
      else if ("deleted" in step) {
        onRestore(step.deleted);
        setSelected(step.deleted.id);
      } else if ("labelMade" in step) onDeleteLabel(step.labelMade);
      else if ("labelMoved" in step) onChangeLabel(step.labelMoved, step.from);
      else {
        onRestoreLabel(step.labelGone);
        setSelected(step.labelGone.id);
      }
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Escape" && selected) setSelected(null);
    else if (e.key === "Delete" && selected) {
      const pin = pins.find((p) => p.id === selected);
      const label = labels.find((l) => l.id === selected);
      if (!pin && !label) return;
      e.preventDefault();
      setSelected(null);
      if (pin) {
        onDelete(pin.id);
        remember({ deleted: pin });
      } else if (label) {
        onDeleteLabel(label.id);
        remember({ labelGone: label });
      }
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // A selected pin that's gone is let go.
  useEffect(() => {
    if (selected && !pins.some((p) => p.id === selected) && !labels.some((l) => l.id === selected)) setSelected(null);
    if (opened && !pins.some((p) => p.id === opened)) setOpened(null);
    if (openLabel && !labels.some((l) => l.id === openLabel)) setOpenLabel(null);
  }, [pins, labels, selected, opened, openLabel]);

  // Centre map: the middle of the map in the middle of the screen, at this
  // zoom. Fit to window: the same, zoomed so the whole map just fits (with a
  // narrow margin, as when a map first opens).
  // A press from before this map opened doesn't count.
  const firstCommand = useRef(command?.n);
  useEffect(() => {
    if (!command || command.n === firstCommand.current || !view || !size.wide || !map.wide) return;
    // Add label: a new one in the middle of the screen, its box open.
    if (command.kind === "label") {
      const x = Math.max(0, Math.min(map.wide, view.x + size.wide / 2 / view.zoom));
      const y = Math.max(0, Math.min(map.tall, view.y + size.tall / 2 / view.zoom));
      if (opened) closeBox();
      const id = onCreateLabel(x, y);
      remember({ labelMade: id });
      freshLabel.current = id;
      labelBefore.current = null;
      setSelected(id);
      setOpenLabel(id);
      return;
    }
    const zoom =
      command.kind === "fit"
        ? Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, (size.wide * 0.95) / map.wide, (size.tall * 0.95) / map.tall))
        : view.zoom;
    setView({ x: map.wide / 2 - size.wide / 2 / zoom, y: map.tall / 2 - size.tall / 2 / zoom, zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n]);

  // A pin chosen from its article: in the middle of the screen, selected.
  useEffect(() => {
    if (!focus || !view || !size.wide) return;
    const pin = pins.find((p) => p.id === focus) ?? labels.find((l) => l.id === focus);
    onFocused();
    if (!pin) return;
    setView(keep({ x: pin.x - size.wide / 2 / view.zoom, y: pin.y - size.tall / 2 / view.zoom, zoom: view.zoom }));
    setSelected(pin.id);
    if (flash) setGlow({ id: pin.id, n: (glow?.n ?? 0) + 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, !!view, size.wide]);
  // A pin picked from the search list glows, as Cards do.
  const [glow, setGlow] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (!glow) return;
    const t = setTimeout(() => setGlow(null), 8100);
    return () => clearTimeout(t);
  }, [glow]);

  // Linking an article. A pin with no name takes the article's.
  function link(pin: PinRow, pick: { id: string } | { create: string }) {
    const id = "id" in pick ? pick.id : onCreateArticle(pick.create);
    const title = "id" in pick ? articles.find((a) => a.id === pick.id)?.title ?? "" : pick.create;
    onChange(pin.id, pin.name.trim() ? { article_id: id } : { article_id: id, name: title });
  }

  // The name box sits to the right of its pin, or to the left (and above)
  // when there's no room, so none of it is cut off at the map's edge.
  function boxPlace(px: number, py: number, tall = BOX_TALL): React.CSSProperties {
    const across = px + 18 + BOX_WIDE > size.wide ? { right: size.wide - px + 18 } : { left: px + 18 };
    const down = py - 40 + tall > size.tall ? { bottom: Math.max(4, size.tall - py) } : { top: Math.max(4, py - 40) };
    return { ...across, ...down };
  }

  const names = !hideNames && v.zoom >= NAMES_ZOOM;
  const openPin = pins.find((p) => p.id === opened);
  const linked = openPin?.article_id ? articles.find((a) => a.id === openPin.article_id) : undefined;
  const linkedMap = openPin?.link_map ? maps.find((m) => m.id === openPin.link_map) : undefined;
  const placeOf = (p: { id: string; x: number; y: number }) => (dragAt?.id === p.id ? dragAt : p);
  const editing = labels.find((l) => l.id === openLabel);
  const longSide = Math.max(map.wide, map.tall);
  const typeOf = (p: PinRow) => types.find((t) => t.id === p.type_id);
  scene.current = () => {
    const image = world.current?.querySelector("img");
    if (!view || !image || !box.current || !map.wide || !size.wide) return null;
    return { image, map, screen: size, view, pins, labels, types, hideNames, namesNow: names, host: box.current };
  };
  return (
    <div
      ref={box}
      tabIndex={-1}
      className={panning ? "map-canvas panning" : "map-canvas"}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={create}
    >
      <div
        ref={world}
        className="map-world"
        style={{
          transform: `scale(${v.zoom}) translate(${-v.x}px, ${-v.y}px)`,
          // Hidden until it's placed, so it doesn't jump.
          visibility: view ? "visible" : "hidden",
        }}
      >
        {picture}
      </div>
      {view && (
        <div className={"map-pins" + (names ? " names" : "") + (hideNames ? " hover-only" : "")}>
          {labels.map((l) => {
            const at = placeOf(l);
            return (
              <div
                key={l.id === glow?.id ? `${l.id} ${glow.n}` : l.id}
                className={
                  "map-label" +
                  (l.id === selected ? " selected" : "") +
                  (l.id === glow?.id ? " found" : "") +
                  (dragAt?.id === l.id ? " dragging" : "")
                }
                style={
                  {
                    left: (at.x - v.x) * v.zoom,
                    top: (at.y - v.y) * v.zoom,
                    fontSize: longSide * shareOf(l.size) * v.zoom,
                    fontWeight: l.bold ? 700 : 400,
                    fontStyle: l.italic ? "italic" : "normal",
                    transform: `translate(-50%, -50%) rotate(${l.angle}deg)`,
                  } as React.CSSProperties
                }
                onPointerDown={(e) => pinDown(l, e, true)}
                onPointerMove={pinMove}
                onPointerUp={pinUp}
                onPointerCancel={pinUp}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (opened) closeBox();
                  editLabel(l.id);
                }}
              >
                {l.text.trim() ? l.text : "\u00a0"}
              </div>
            );
          })}
          {pins.map((p) => {
            const at = placeOf(p);
            return (
              <div
                key={p.id === glow?.id ? `${p.id} ${glow.n}` : p.id}
                className={
                  "map-pin" +
                  (p.id === selected ? " selected" : "") +
                  (p.id === glow?.id ? " found" : "") +
                  (dragAt?.id === p.id ? " dragging" : "")
                }
                style={{ left: (at.x - v.x) * v.zoom, top: (at.y - v.y) * v.zoom }}
                onPointerDown={(e) => pinDown(p, e)}
                onPointerMove={pinMove}
                onPointerUp={pinUp}
                onPointerCancel={pinUp}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setSelected(p.id);
                  setOpened(p.id);
                }}
              >
                <PinMark type={typeOf(p)} />
                {p.name.trim() && p.id !== opened && <span className="map-pin-name">{p.name}</span>}
              </div>
            );
          })}
          {openPin && (
            <div
              className="map-pin-box"
              style={boxPlace((openPin.x - v.x) * v.zoom, (openPin.y - v.y) * v.zoom)}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <input
                aria-label="Pin name"
                placeholder="Name"
                autoFocus
                value={openPin.name}
                onChange={(e) => onChange(openPin.id, { name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") closeBox();
                  else if (e.key === "Escape") {
                    e.stopPropagation();
                    closeBox(true);
                  }
                }}
              />
              <select
                aria-label="Pin type"
                value={openPin.type_id ?? ""}
                onChange={(e) => onChange(openPin.id, { type_id: e.target.value || null })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") closeBox();
                }}
              >
                <option value="">Plain pin</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name || "Untitled type"}
                  </option>
                ))}
              </select>
              {openPin.article_id ? (
                <p className="map-link">
                  Article:{" "}
                  {!linked ? (
                    <em>gone</em>
                  ) : linked.deleted_at ? (
                    <>
                      {linked.title || "Untitled"} <small>(in Trash)</small>
                    </>
                  ) : relabelling ? (
                    <LinkTextBox
                      title={linked.title || "Untitled"}
                      shown={openPin.article_label ?? ""}
                      onDone={(text) => {
                        setRelabelling(false);
                        if (text !== null && text !== (openPin.article_label ?? ""))
                          onChange(openPin.id, { article_label: text });
                      }}
                    />
                  ) : (
                    <>
                      <button className="jump" data-article={linked.id} title="Open the article" onClick={() => onOpenArticle(linked.id)}>
                        {openPin.article_label || linked.title || "Untitled"}
                      </button>
                      <RelabelButton title={linked.title || "Untitled"} onClick={() => setRelabelling(true)} />
                    </>
                  )}{" "}
                  <button title="Stop linking this pin to the article" onClick={() => onChange(openPin.id, { article_id: null, article_label: "" })}>Unlink</button>
                </p>
              ) : (
                <ArticlePicker articles={articles} onPick={(pick) => link(openPin, pick)} />
              )}
              <div className="map-link">
                <select
                  aria-label="Map this pin opens"
                  value={linkedMap ? linkedMap.id : ""}
                  onChange={(e) => onChange(openPin.id, { link_map: e.target.value || null })}
                >
                  <option value="">Opens no map</option>
                  {maps
                    .filter((m) => m.id !== openPin.map_id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        Opens {m.name || "Untitled Map"}
                      </option>
                    ))}
                </select>
                {linkedMap && (
                  <button className="jump" title="Open that map" onClick={() => onOpenMap(linkedMap.id)}>
                    Open map
                  </button>
                )}
              </div>
            </div>
          )}
          {editing && (
            <div
              className="map-pin-box map-label-box"
              style={boxPlace((editing.x - v.x) * v.zoom, (editing.y - v.y) * v.zoom, LABEL_BOX_TALL)}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                // Esc, or Ctrl+Enter, closes the box.
                if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) {
                  e.preventDefault();
                  e.stopPropagation();
                  closeLabel();
                }
              }}
            >
              <textarea
                aria-label="Label text"
                placeholder="Label"
                autoFocus
                rows={2}
                value={editing.text}
                onChange={(e) => onChangeLabel(editing.id, { text: e.target.value })}
              />
              <div className="map-label-sizes" role="radiogroup" aria-label="Size">
                {LABEL_SIZES.map((x) => (
                  <button
                    key={x.size}
                    role="radio"
                    aria-checked={editing.size === x.size}
                    className={editing.size === x.size ? "on" : ""}
                    onClick={() => onChangeLabel(editing.id, { size: x.size })}
                  >
                    {x.name}
                  </button>
                ))}
              </div>
              <div className="map-label-styles">
                <button
                  className={editing.bold ? "on" : ""}
                  aria-pressed={!!editing.bold}
                  title="Bold"
                  style={{ fontWeight: 700 }}
                  onClick={() => onChangeLabel(editing.id, { bold: editing.bold ? 0 : 1 })}
                >
                  B
                </button>
                <button
                  className={editing.italic ? "on" : ""}
                  aria-pressed={!!editing.italic}
                  title="Italic"
                  style={{ fontStyle: "italic" }}
                  onClick={() => onChangeLabel(editing.id, { italic: editing.italic ? 0 : 1 })}
                >
                  I
                </button>
              </div>
              <label className="map-label-turn">
                Turn
                <input
                  type="range"
                  min={-90}
                  max={90}
                  value={editing.angle}
                  onChange={(e) => onChangeLabel(editing.id, { angle: Number(e.target.value) })}
                  onDoubleClick={() => onChangeLabel(editing.id, { angle: 0 })}
                  title="Double-click to straighten"
                />
                <span>{editing.angle}°</span>
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// The search bar, top right as everywhere: finds this Project's pins by name,
// and its labels by their words, on every map (this map's first). Picking one
// shows it, opening its map if need be. Pins of a hidden type aren't found,
// nor labels while they're hidden.
function PinSearch({
  pins,
  labels,
  maps,
  types,
  current,
  input,
  onPick,
}: {
  pins: PinRow[];
  labels: LabelRow[];
  maps: MapRow[];
  types: PinTypeRow[];
  // The map on screen.
  current: string;
  input: React.RefObject<HTMLInputElement | null>;
  onPick: (pin: { id: string; map_id: string }) => void;
}) {
  const [text, setText] = useState("");
  const [showing, setShowing] = useState(false);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const words = folded(text).text.split(/\s+/).filter(Boolean);
  const mapName = (id: string) => maps.find((m) => m.id === id)?.name || "Untitled Map";

  const found = useMemo(() => {
    if (!words.length) return [];
    const out: {
      pin: { id: string; map_id: string; name: string };
      type: PinTypeRow | undefined;
      label: boolean;
      marks: [number, number][];
    }[] = [];
    for (const pin of pins) {
      const type = types.find((t) => t.id === pin.type_id);
      if (type?.hidden || !pin.name.trim()) continue;
      if (!words.every((w) => folded(pin.name).text.includes(w))) continue;
      out.push({ pin, type, label: false, marks: spans(pin.name, words) });
    }
    for (const l of labels) {
      const name = l.text.replace(/\s+/g, " ").trim();
      if (!name || !words.every((w) => folded(name).text.includes(w))) continue;
      out.push({ pin: { id: l.id, map_id: l.map_id, name }, type: undefined, label: true, marks: spans(name, words) });
    }
    // This map's pins first, then by map, then by name.
    return out.sort(
      (x, y) =>
        Number(y.pin.map_id === current) - Number(x.pin.map_id === current) ||
        mapName(x.pin.map_id).localeCompare(mapName(y.pin.map_id)) ||
        x.pin.name.localeCompare(y.pin.name)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, labels, maps, types, current, words.join(" ")]);

  useEffect(() => setAt(0), [text]);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  function pick(i: number) {
    const f = found[i];
    if (!f) return;
    setShowing(false);
    onPick(f.pin);
  }

  return (
    <span className="map-find" role="search">
      <input
        ref={input}
        type="search"
        aria-label="Search pins and labels"
        placeholder="Search pins and labels (Ctrl+F)" title="Search pins and labels (Ctrl+F)"
        value={text}
        role="combobox"
        aria-expanded={showing && !!words.length}
        aria-controls="map-find-list"
        onChange={(e) => {
          setText(e.target.value);
          setShowing(true);
        }}
        onFocus={() => setShowing(true)}
        onBlur={() => setShowing(false)}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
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
        <ul
          className="map-find-list"
          id="map-find-list"
          role="listbox"
          ref={list}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {found.length === 0 && <li className="map-find-none">Nothing matches</li>}
          {found.map((f, i) => (
            <li
              key={f.pin.id}
              role="option"
              aria-selected={i === at}
              className={i === at ? "chosen" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onPointerEnter={() => setAt(i)}
            >
              <span className="map-find-mark">
                {f.label ? <span className="map-find-text">T</span> : <PinMark type={f.type} />}
              </span>
              <span className="map-find-title">
                <Marked text={f.pin.name} marks={f.marks} />
              </span>
              <span className="map-find-where">
                {f.pin.map_id !== current ? mapName(f.pin.map_id) : f.label ? "Label" : f.type?.name || ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// The pin types, in a small list over the map's top left corner: tick to show
// or hide a type's pins; click its pin to change its colour and symbol.
function PinTypes({
  types,
  used,
  onAdd,
  onRestore,
  onChange,
  onDelete,
  hideNames,
  onHideNames,
  onCentre,
  onFit,
  showLabels,
  onShowLabels,
  onAddLabel,
  onExport,
}: {
  onExport: () => void;
  showLabels: boolean;
  onShowLabels: (show: boolean) => void;
  onAddLabel: () => void;
  onCentre: () => void;
  onFit: () => void;
  hideNames: boolean;
  onHideNames: (hide: boolean) => void;
  types: PinTypeRow[];
  // How many pins (on every map) are of a type.
  used: (id: string) => number;
  onAdd: () => string;
  // Puts back any starting types that are missing (by name).
  onRestore: () => void;
  onChange: (id: string, change: PinTypeChange) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const missing = DEFAULT_PIN_TYPES.filter((d) => !types.some((t) => t.name === d.name)).length;
  // The type whose colour and symbol are being chosen.
  const [editing, setEditing] = useState<string | null>(null);
  const [named, setNamed] = useState<string | null>(null);
  const [asking, setAsking] = useState<PinTypeRow | null>(null);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  function remove(t: PinTypeRow) {
    if (used(t.id)) setAsking(t);
    else onDelete(t.id);
  }
  return (
    <div className="map-types" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="map-types-bar">
        <button title="Change pin colours and symbols, or add types" className={open ? "map-types-button on" : "map-types-button"} aria-expanded={open} onClick={() => setOpen(!open)}>
          Pin types
        </button>
        <button
          className={hideNames ? "map-types-button on" : "map-types-button"}
          aria-pressed={hideNames}
          title="Pin names show only when you hover over a pin"
          onClick={() => onHideNames(!hideNames)}
        >
          Hide names
        </button>
        <label className="map-types-button map-labels-tick" title="Show the map's text labels">
          <input type="checkbox" checked={showLabels} onChange={(e) => onShowLabels(e.target.checked)} />
          Labels
        </label>
        <button className="map-types-button" title="Put a text label in the middle of the screen" onClick={onAddLabel}>
          Add label
        </button>
        {/* Centre map and Fit to window sit midway; Export picture at the right, by the search bar (Don, 17 Dec). */}
        <span className="map-types-gap" />
        <button className="map-types-button" title="Put the middle of the map in the middle, at this zoom" onClick={onCentre}>
          Centre map
        </button>
        <button className="map-types-button" title="Show the whole map" onClick={onFit}>
          Fit to window
        </button>
        <span className="map-types-gap" />
        <button className="map-types-button" title="Save the map as a picture, with its pins and labels" onClick={onExport}>
          Export picture
        </button>
      </div>
      {open && (
        <div className="map-types-list">
          {types.map((t) => (
            <div key={t.id} className="map-type">
              <div className="map-type-row">
                <input
                  type="checkbox"
                  title={t.hidden ? "Show these pins" : "Hide these pins"}
                  checked={!t.hidden}
                  onChange={(e) => onChange(t.id, { hidden: e.target.checked ? 0 : 1 })}
                />
                <button
                  className={editing === t.id ? "map-type-mark on" : "map-type-mark"}
                  title="Colour and symbol"
                  aria-expanded={editing === t.id}
                  onClick={() => setEditing(editing === t.id ? null : t.id)}
                >
                  <PinMark type={t} />
                </button>
                <input
                  className="map-type-name"
                  aria-label="Type name"
                  autoFocus={named === t.id}
                  onFocus={(e) => named === t.id && e.target.select()}
                  value={t.name}
                  onChange={(e) => onChange(t.id, { name: e.target.value })}
                  onBlur={() => {
                    if (!t.name.trim()) onChange(t.id, { name: "Untitled type" });
                    setNamed(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                <button className="map-type-delete" title="Delete this type" onClick={() => remove(t)}>
                  ×
                </button>
              </div>
              {editing === t.id && (
                <div className="map-type-edit">
                  <div className="map-type-colours" role="radiogroup" aria-label="Colour">
                    {[null, ...ACCENTS.map((a) => a.name)].map((c) => (
                      <button
                        key={c ?? "accent"}
                        role="radio"
                        aria-checked={t.colour === c}
                        className={(t.colour === c ? "on" : "") + (c ? "" : " accent")}
                        title={c ? c[0].toUpperCase() + c.slice(1) : "Accent colour"}
                        style={{ background: colourOf(c) }}
                        onClick={() => onChange(t.id, { colour: c })}
                      />
                    ))}
                  </div>
                  <div className="map-type-symbols" role="radiogroup" aria-label="Symbol">
                    {SYMBOLS.map((s) => (
                      <button
                        key={s.name}
                        role="radio"
                        aria-checked={t.symbol === s.name}
                        className={t.symbol === s.name ? "on" : ""}
                        title={s.label}
                        style={{ "--pin": colourOf(t.colour) } as React.CSSProperties}
                        onClick={() => onChange(t.id, { symbol: s.name })}
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                          <Symbol name={s.name} cx={12} cy={12} size={22} />
                        </svg>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
          <button title="Add a pin type"
            className="map-type-new"
            onClick={() => {
              const id = onAdd();
              setNamed(id);
              setEditing(id);
            }}
          >
            New type
          </button>
          {missing > 0 && (
            <button className="map-type-new" title="Put back the starting types that have been deleted" onClick={onRestore}>
              Restore starting types ({missing})
            </button>
          )}
        </div>
      )}
      {asking && (
        <dialog ref={showAsModal} onClose={() => setAsking(null)}>
          <p>
            {used(asking.id) === 1 ? "1 pin is" : `${used(asking.id)} pins are`} of the type "{asking.name}".{" "}
            {used(asking.id) === 1 ? "It becomes a plain pin." : "They become plain pins."}
          </p>
          <div className="choices">
            <button autoFocus onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button
              onClick={() => {
                onDelete(asking.id);
                setAsking(null);
              }}
            >
              Delete type
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

// The box for choosing a map's picture: one from the Gallery, or a new one.
function PicturePicker({
  title,
  gallery,
  photo,
  onImport,
  onPick,
  onCancel,
}: {
  title: string;
  gallery: { id: string; name: string }[];
  photo: (id: string) => React.ReactNode;
  onImport: () => void;
  onPick: (id: string) => void;
  onCancel: () => void;
}) {
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  return (
    <dialog className="viewer map-picker" aria-label={title} ref={showAsModal} onClose={onCancel}>
      <p>{title}</p>
      {gallery.length ? (
        <ul>
          {gallery.map((p) => (
            <li key={p.id}>
              <button className="thumb" title={p.name} onClick={() => onPick(p.id)}>
                {photo(p.id)}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="map-note">The Gallery has no pictures yet.</p>
      )}
      <div className="choices">
        <button title="Choose a picture file for this map" onClick={onImport}>Import a picture...</button>
        <button autoFocus onClick={onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

// Export picture: the whole map or what's on screen, and a key or not. Then
// Windows asks where to save it, as a PNG or JPEG.
function ExportBox({
  name,
  scene,
  onClose,
}: {
  name: string;
  scene: React.MutableRefObject<(() => MapScene | null) | null>;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<{ whole: boolean; key: boolean }>(() => {
    try {
      const c = JSON.parse(localStorage.getItem(EXPORT_KEY) ?? "{}");
      return { whole: c.whole !== false, key: c.key === true };
    } catch {
      return { whole: true, key: false };
    }
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  function choose(change: Partial<typeof choice>) {
    const now = { ...choice, ...change };
    setChoice(now);
    localStorage.setItem(EXPORT_KEY, JSON.stringify(now));
  }
  async function go() {
    setProblem("");
    // Windows won't take these in a file name.
    const safe = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim() || "Map";
    const path = await saveDialog({
      title: "Export picture",
      defaultPath: `${safe}.png`,
      filters: [
        { name: "PNG picture", extensions: ["png"] },
        { name: "JPEG picture", extensions: ["jpg", "jpeg"] },
      ],
    }).catch(() => null);
    if (!path) return;
    const jpeg = /\.jpe?g$/i.test(path);
    const file = jpeg || /\.png$/i.test(path) ? path : `${path}.png`;
    const now = scene.current?.();
    if (!now) {
      setProblem("The map isn't ready yet. Try again in a moment.");
      return;
    }
    setBusy(true);
    // A moment for "Exporting..." to show before the drawing starts.
    await new Promise((done) => setTimeout(done, 30));
    try {
      const full: ExportChoice = { ...choice, jpeg };
      const picture = drawMap(now, full);
      const blob = await new Promise<Blob | null>((done) =>
        picture.toBlob(done, jpeg ? "image/jpeg" : "image/png", 0.92)
      );
      if (!blob) throw new Error("the picture couldn't be made");
      await invoke("save_picture", new Uint8Array(await blob.arrayBuffer()), {
        headers: { path: encodeURIComponent(file) },
      });
      onClose();
    } catch (e) {
      setProblem(`Couldn't save the picture: ${e instanceof Error ? e.message : String(e)}`);
      setBusy(false);
    }
  }
  return (
    <dialog ref={showAsModal} className="map-export" onClose={onClose} onCancel={(e) => busy && e.preventDefault()}>
      <p>Export "{name}" as a picture</p>
      <label>
        <input type="radio" name="map-export-what" checked={choice.whole} disabled={busy} onChange={() => choose({ whole: true })} />
        The whole map
      </label>
      <label>
        <input type="radio" name="map-export-what" checked={!choice.whole} disabled={busy} onChange={() => choose({ whole: false })} />
        Just what's on screen now
      </label>
      <label>
        <input type="checkbox" checked={choice.key} disabled={busy} onChange={(e) => choose({ key: e.target.checked })} />
        Add a key of pin types (bottom left)
      </label>
      {problem && <p className="map-export-problem">{problem}</p>}
      <div className="map-export-buttons">
        <button title="Save the picture" disabled={busy} onClick={go}>
          {busy ? "Exporting..." : "Export..."}
        </button>
        <button disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

export default function Maps({
  project,
  maps,
  setMaps,
  pins,
  setPins,
  pinTypes,
  setPinTypes,
  labels,
  setLabels,
  ensureTypes,
  articles,
  onOpenArticle,
  onCreateArticle,
  focusPin,
  onFocused,
  save,
  remember,
  chosenId,
  setChosenId,
  gallery,
  photo,
  pictureOf,
  importPicture,
  trashButton,
}: {
  project: string;
  maps: MapRow[];
  setMaps: (change: (list: MapRow[]) => MapRow[]) => void;
  pins: PinRow[];
  setPins: (change: (list: PinRow[]) => PinRow[]) => void;
  pinTypes: PinTypeRow[];
  setPinTypes: (change: (list: PinTypeRow[]) => PinTypeRow[]) => void;
  labels: LabelRow[];
  setLabels: (change: (list: LabelRow[]) => LabelRow[]) => void;
  // Gives a Project its starting pin types, the first time.
  ensureTypes: (project: string) => void;
  // This Project's articles.
  articles: MapArticle[];
  onOpenArticle: (id: string) => void;
  onCreateArticle: (title: string) => string;
  // A pin to show, chosen from its article (its map is already chosen).
  focusPin: string | null;
  onFocused: () => void;
  save: (sql: string, values: (string | number | null)[]) => void;
  // Saves where you are, which isn't an edit.
  remember: (id: string, view: string) => void;
  // The map shown, kept by the app so it can be reopened next time.
  chosenId: string | null;
  setChosenId: (id: string | null) => void;
  // This Project's pictures (not those in the Trash), newest first.
  gallery: { id: string; name: string }[];
  // A small picture, for choosing.
  photo: (id: string) => React.ReactNode;
  // A map's picture at full size; null if it's in the Trash or gone.
  pictureOf: (id: string) => React.ReactNode | null;
  // Asks for a picture file, adds it to the Gallery and gives back its ID and name.
  importPicture: () => Promise<{ id: string; name: string } | null>;
  // The Trash button, at the very bottom of the list.
  trashButton?: React.ReactNode;
}) {
  const mine = maps.filter((m) => m.project_id === project);
  const row = mine.find((m) => m.id === chosenId) ?? mine[0];
  const [renaming, setRenaming] = useState(false);
  const types = pinTypes.filter((t) => t.project_id === project);
  // Pin names only on hover: on every map, remembered.
  const [hideNames, setHideNames] = useState(() => localStorage.getItem(HIDE_NAMES_KEY) === "1");
  function changeHideNames(hide: boolean) {
    setHideNames(hide);
    localStorage.setItem(HIDE_NAMES_KEY, hide ? "1" : "0");
  }
  // Text labels shown or not: on every map, remembered.
  const [showLabels, setShowLabels] = useState(() => localStorage.getItem(HIDE_LABELS_KEY) !== "1");
  function changeShowLabels(show: boolean) {
    setShowLabels(show);
    localStorage.setItem(HIDE_LABELS_KEY, show ? "0" : "1");
  }
  useEffect(() => ensureTypes(project), [project, ensureTypes]);
  // Opening a map from a pin. The app-wide Back button goes back to the last one.
  function openMap(id: string) {
    setRenaming(false);
    setChosenId(id);
  }
  // A pin picked from the search list, to show (and make glow).
  const [seek, setSeek] = useState<string | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  function seekPin(pin: { id: string; map_id: string }) {
    if (row && pin.map_id !== row.id) openMap(pin.map_id);
    setSeek(pin.id);
  }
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
  // Centre map and Fit to window, passed to the map.
  const [command, setCommand] = useState<{ kind: "centre" | "fit" | "label"; n: number } | null>(null);
  // Export picture: its box, and what the map looks like now.
  const scene = useRef<(() => MapScene | null) | null>(null);
  const [exporting, setExporting] = useState(false);
  // A new pin takes the type last given to a pin.
  const lastType = useRef<string | null>(null);
  // The picture box: for a new map, or a new picture for the open one.
  const [choosing, setChoosing] = useState<"new" | "change" | null>(null);
  // While choosing maps to delete: the ticked ones. And whether the box
  // asking to confirm is up.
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

  function add(image: string, named?: string) {
    const names = new Set(mine.map((m) => m.name));
    const picture = named ?? gallery.find((p) => p.id === image)?.name;
    const base = picture ? bareName(picture) : "New Map";
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    const made: MapRow = { id: crypto.randomUUID(), project_id: project, name, image_id: image, view: null };
    save("INSERT INTO maps (id, project_id, name, image_id) VALUES ($1, $2, $3, $4)", [
      made.id,
      project,
      name,
      image,
    ]);
    setMaps((list) => [...list, made]);
    setChosenId(made.id);
    setRenaming(true);
  }

  // A new picture for the open map: it opens afresh, showing all of it.
  function changePicture(image: string) {
    if (!row) return;
    setMaps((list) => list.map((m) => (m.id === row.id ? { ...m, image_id: image, view: null } : m)));
    save("UPDATE maps SET image_id = $1, view = NULL WHERE id = $2", [image, row.id]);
  }

  function chosen(image: string, named?: string) {
    if (choosing === "new") add(image, named);
    else changePicture(image);
    setChoosing(null);
  }

  async function importNew() {
    const picked = await importPicture();
    if (picked) chosen(picked.id, picked.name);
  }

  function rename(id: string, name: string) {
    setMaps((list) => list.map((m) => (m.id === id ? { ...m, name } : m)));
    save("UPDATE maps SET name = $1 WHERE id = $2", [name, id]);
  }

  function finishRenaming() {
    if (row && !row.name.trim()) rename(row.id, "Untitled Map");
    setRenaming(false);
  }

  function addPin(map: string, x: number, y: number) {
    // Not one that's hidden, or the new pin would vanish.
    const type = types.find((t) => t.id === lastType.current && !t.hidden) ? lastType.current : null;
    const made: PinRow = {
      id: crypto.randomUUID(),
      project_id: project,
      map_id: map,
      name: "",
      x,
      y,
      type_id: type,
      article_id: null,
      link_map: null,
      article_label: "",
    };
    insertPin(made);
    setPins((list) => [...list, made]);
    return made.id;
  }

  function insertPin(p: PinRow) {
    save(`INSERT INTO pins (${PIN_COLUMNS}) VALUES (${PIN_VALUES})`, [
      p.id,
      p.project_id,
      p.map_id,
      p.name,
      p.x,
      p.y,
      p.type_id,
      p.article_id,
      p.link_map,
      p.article_label ?? "",
    ]);
  }

  function changePin(id: string, change: PinChange) {
    if (change.type_id !== undefined) lastType.current = change.type_id;
    setPins((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)));
    const keys = Object.keys(change) as (keyof PinChange)[];
    if (!keys.length) return;
    save(
      `UPDATE pins SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => change[k] ?? null), id]
    );
  }

  function deletePin(id: string) {
    save("DELETE FROM pins WHERE id = $1", [id]);
    setPins((list) => list.filter((p) => p.id !== id));
  }

  function restorePin(pin: PinRow) {
    // Its type may have been deleted since.
    const type_id = types.some((t) => t.id === pin.type_id) ? pin.type_id : null;
    // And its map.
    const link_map = mine.some((m) => m.id === pin.link_map) ? pin.link_map : null;
    pin = { ...pin, type_id, link_map };
    insertPin(pin);
    setPins((list) => [...list, pin]);
  }

  function addLabel(map: string, x: number, y: number) {
    const made: LabelRow = {
      id: crypto.randomUUID(),
      project_id: project,
      map_id: map,
      text: "",
      x,
      y,
      size: "m",
      bold: 0,
      italic: 0,
      colour: null,
      angle: 0,
    };
    insertLabel(made);
    setLabels((list) => [...list, made]);
    return made.id;
  }

  function insertLabel(l: LabelRow) {
    save(`INSERT INTO map_labels (${LABEL_COLUMNS}) VALUES (${LABEL_VALUES})`, [
      l.id,
      l.project_id,
      l.map_id,
      l.text,
      l.x,
      l.y,
      l.size,
      l.bold,
      l.italic,
      l.colour,
      l.angle,
    ]);
  }

  function changeLabel(id: string, change: LabelChange) {
    setLabels((list) => list.map((l) => (l.id === id ? { ...l, ...change } : l)));
    const keys = Object.keys(change) as (keyof LabelChange)[];
    if (!keys.length) return;
    save(
      `UPDATE map_labels SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => change[k] ?? null), id]
    );
  }

  function deleteLabel(id: string) {
    save("DELETE FROM map_labels WHERE id = $1", [id]);
    setLabels((list) => list.filter((l) => l.id !== id));
  }

  function restoreLabel(label: LabelRow) {
    insertLabel(label);
    setLabels((list) => [...list, label]);
  }

  function addType() {
    const names = new Set(types.map((t) => t.name));
    let name = "New type";
    for (let n = 2; names.has(name); n++) name = `New type ${n}`;
    const made: PinTypeRow = { id: crypto.randomUUID(), project_id: project, name, colour: null, symbol: "dot", hidden: 0 };
    save(`INSERT INTO pin_types (${PIN_TYPE_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6)`, [
      made.id,
      made.project_id,
      made.name,
      made.colour,
      made.symbol,
      made.hidden,
    ]);
    setPinTypes((list) => [...list, made]);
    return made.id;
  }

  // The starting types that have been deleted (or renamed), back again.
  function restoreTypes() {
    const made: PinTypeRow[] = DEFAULT_PIN_TYPES.filter((d) => !types.some((t) => t.name === d.name)).map((d) => ({
      ...d,
      id: crypto.randomUUID(),
      project_id: project,
      hidden: 0,
    }));
    for (const t of made)
      save(`INSERT INTO pin_types (${PIN_TYPE_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6)`, [
        t.id,
        t.project_id,
        t.name,
        t.colour,
        t.symbol,
        t.hidden,
      ]);
    setPinTypes((list) => [...list, ...made]);
  }

  function changeType(id: string, change: PinTypeChange) {
    setPinTypes((list) => list.map((t) => (t.id === id ? { ...t, ...change } : t)));
    const keys = Object.keys(change) as (keyof PinTypeChange)[];
    if (!keys.length) return;
    save(
      `UPDATE pin_types SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => change[k] ?? null), id]
    );
  }

  // Its pins become plain pins.
  function deleteType(id: string) {
    save("UPDATE pins SET type_id = NULL WHERE type_id = $1", [id]);
    save("DELETE FROM pin_types WHERE id = $1", [id]);
    setPins((list) => list.map((p) => (p.type_id === id ? { ...p, type_id: null } : p)));
    setPinTypes((list) => list.filter((t) => t.id !== id));
    if (lastType.current === id) lastType.current = null;
  }

  // Cancelling the warning stops choosing altogether.
  function stopDeleting() {
    setDeleting(false);
    setPicking(null);
  }

  // Deletes the ticked maps for good. Their pictures stay in the Gallery.
  function removeMany(ids: string[]) {
    for (const id of ids) {
      save("DELETE FROM maps WHERE id = $1", [id]);
      save("UPDATE pins SET link_map = NULL WHERE link_map = $1", [id]);
    }
    const gone = new Set(ids);
    setMaps((list) => list.filter((m) => !gone.has(m.id)));
    // The database removes their pins itself.
    setPins((list) =>
      list
        .filter((p) => !gone.has(p.map_id))
        .map((p) => (p.link_map && gone.has(p.link_map) ? { ...p, link_map: null } : p))
    );
    setLabels((list) => list.filter((l) => !gone.has(l.map_id)));
    if (row && gone.has(row.id)) setChosenId(null);
    setPicking(null);
    setDeleting(false);
  }

  const shown = row ? pictureOf(row.image_id) : null;
  return (
    <div className="maps">
      <div className="map-list">
        <button title="Add a new map" className="new" disabled={!!picking} onClick={() => setChoosing("new")}>
          New Map
        </button>
        {row && (
          <button title="Change this map's name" className="new" disabled={!!picking} onClick={() => setRenaming(true)}>
            Rename Map
          </button>
        )}
        <div className="map-names">
          {mine.map((m) => {
            const ticked = !!picking?.has(m.id);
            return !picking && renaming && m.id === row?.id ? (
              <input
                key={m.id}
                className="map-name"
                aria-label="Map name"
                autoFocus
                onFocus={(e) => e.target.select()}
                value={m.name}
                onChange={(e) => rename(m.id, e.target.value)}
                onBlur={finishRenaming}
                onKeyDown={(e) => {
                  if (e.key === "Enter") finishRenaming();
                }}
              />
            ) : (
              <button
                key={m.id}
                className={(m.id === row?.id ? "item selected" : "item") + (picking ? " picking" : "")}
                aria-pressed={picking ? ticked : undefined}
                onClick={() => {
                  if (picking) {
                    setPicking((set) => {
                      const now = new Set(set);
                      if (now.has(m.id)) now.delete(m.id);
                      else now.add(m.id);
                      return now;
                    });
                    return;
                  }
                  setRenaming(false);
                  setChosenId(m.id);
                }}
              >
                {picking && (
                  <input type="checkbox" tabIndex={-1} aria-hidden="true" checked={ticked} readOnly />
                )}
                {m.name || "Untitled Map"}
              </button>
            );
          })}
        </div>
        {picking ? (
          <div className="list-actions map-delete">
            <button title="Delete the ticked maps (asks first)" className="new" disabled={!picking.size} onClick={() => setDeleting(true)}>
              Delete {picking.size || ""}
            </button>
            <button className="new" onClick={() => setPicking(null)}>
              Cancel
            </button>
          </div>
        ) : (
          row && (
            <button
              className="new map-delete"
              title="Choose maps to delete"
              onClick={() => {
                setRenaming(false);
                setPicking(new Set([row.id]));
              }}
            >
              Delete Map
            </button>
          )
        )}
        {trashButton}
      </div>
      {!row ? (
        <p>No maps yet. Make your maps in any map-maker, then add them here with New Map.</p>
      ) : shown ? (
        <div className="map-view">
          <Canvas
            key={`${row.id} ${row.image_id}`}
            saved={row.view}
            onMove={(view) => remember(row.id, view)}
            picture={shown}
            types={types}
            hideNames={hideNames}
            articles={articles}
            maps={mine}
            onOpenArticle={onOpenArticle}
            onCreateArticle={onCreateArticle}
            onOpenMap={openMap}
            focus={seek ?? focusPin}
            flash={!!seek}
            onFocused={() => {
              if (seek) setSeek(null);
              else onFocused();
            }}
            command={command}
            // Pins of a hidden type aren't shown.
            pins={pins.filter((p) => p.map_id === row.id && !types.find((t) => t.id === p.type_id)?.hidden)}
            onCreate={(x, y) => addPin(row.id, x, y)}
            onChange={changePin}
            onDelete={deletePin}
            onRestore={restorePin}
            labels={showLabels ? labels.filter((l) => l.map_id === row.id) : []}
            onCreateLabel={(x, y) => addLabel(row.id, x, y)}
            onChangeLabel={changeLabel}
            onDeleteLabel={deleteLabel}
            onRestoreLabel={restoreLabel}
            scene={scene}
          />
          <PinTypes
            types={types}
            used={(id) => pins.filter((p) => p.type_id === id).length}
            onAdd={addType}
            onRestore={restoreTypes}
            onChange={changeType}
            onDelete={deleteType}
            hideNames={hideNames}
            onHideNames={changeHideNames}
            onCentre={() => setCommand((c) => ({ kind: "centre", n: (c?.n ?? 0) + 1 }))}
            onFit={() => setCommand((c) => ({ kind: "fit", n: (c?.n ?? 0) + 1 }))}
            showLabels={showLabels}
            onShowLabels={changeShowLabels}
            onAddLabel={() => {
              if (!showLabels) changeShowLabels(true);
              setCommand((c) => ({ kind: "label", n: (c?.n ?? 0) + 1 }));
            }}
            onExport={() => setExporting(true)}
          />
          <PinSearch
            pins={pins.filter((p) => mine.some((m) => m.id === p.map_id))}
            labels={showLabels ? labels.filter((l) => mine.some((m) => m.id === l.map_id)) : []}
            maps={mine}
            types={types}
            current={row.id}
            input={searchBox}
            onPick={seekPin}
          />
        </div>
      ) : (
        <div className="map-missing">
          <p>This map's picture is in the Trash or can't be found.</p>
          <button title="Use a different picture for this map" onClick={() => setChoosing("change")}>Choose another picture</button>
        </div>
      )}
      {exporting && row && (
        <ExportBox name={row.name || "Untitled Map"} scene={scene} onClose={() => setExporting(false)} />
      )}
      {choosing && (
        <PicturePicker
          title={choosing === "new" ? "Choose the picture for the new map:" : "Choose a new picture for this map:"}
          gallery={gallery}
          photo={photo}
          onImport={importNew}
          onPick={chosen}
          onCancel={() => setChoosing(null)}
        />
      )}
      {deleting && picking && picking.size > 0 && (() => {
        const going = mine.filter((m) => picking.has(m.id));
        const gone = new Set(going.map((m) => m.id));
        const count = pins.filter((p) => gone.has(p.map_id)).length;
        return (
          <dialog ref={showAsModal} onClose={stopDeleting}>
            <p>
              {going.length === 1
                ? `Delete the map "${going[0].name || "Untitled Map"}"?`
                : `Delete these ${going.length} maps?`}
            </p>
            {going.length > 1 && (
              <ul className="map-going">
                {going.map((m) => (
                  <li key={m.id}>{m.name || "Untitled Map"}</li>
                ))}
              </ul>
            )}
            {count > 0 && (
              <p>
                {going.length === 1 ? "Its" : "Their"} pins go with {going.length === 1 ? "it" : "them"} ({count}).
              </p>
            )}
            <p>{going.length === 1 ? "Its picture stays" : "Their pictures stay"} in the Gallery. This action cannot be undone.</p>
            <div className="choices">
              <button autoFocus onClick={stopDeleting}>
                Cancel
              </button>
              <button onClick={() => removeMany(going.map((m) => m.id))}>
                {going.length === 1 ? "Delete Map" : `Delete ${going.length} Maps`}
              </button>
            </div>
          </dialog>
        );
      })()}
    </div>
  );
}