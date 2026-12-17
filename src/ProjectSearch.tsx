import { useEffect, useMemo, useRef } from "react";
import { folded, Marked, spans } from "./searchText";
import type { CalendarFocus } from "./Calendars";

// The Project search: one search over every part of WW, including the Trash.
// The first screen lists each part with its number of matches; picking one
// shows its matches, and Back returns to the list.

export type SearchModule =
  | "Desk"
  | "Scratchpad"
  | "Articles"
  | "Gallery"
  | "Calendars"
  | "Timelines"
  | "Bloodlines"
  | "Trash";

export const SEARCH_MODULES: SearchModule[] = [
  "Desk",
  "Scratchpad",
  "Articles",
  "Gallery",
  "Calendars",
  "Timelines",
  "Bloodlines",
  "Trash",
];

// Where a result takes you.
export type SearchTarget =
  | { kind: "desk"; pos: number }
  | { kind: "note"; id: string }
  | { kind: "article"; id: string; trashed: boolean }
  | { kind: "picture"; id: string; trashed: boolean }
  | { kind: "calendar"; focus: Omit<CalendarFocus, "n"> }
  | { kind: "event"; id: string; trashed: boolean }
  | { kind: "card"; id: string; trashed: boolean };

export type SearchItem = {
  module: SearchModule;
  key: string;
  title: string;
  // A line saying where it is, like "Characters" or "Timeline: The Long War".
  where: string;
  // The text looked through, besides the title.
  texts: string[];
  target: SearchTarget;
};

// What the page remembers between visits.
export type SearchState = { query: string; module: SearchModule | null };

export const searchWords = (text: string) => folded(text).text.split(/\s+/).filter(Boolean);

// The most results shown for one part, so a short word doesn't fill the page.
const LIMIT = 300;

export default function ProjectSearch({
  items,
  state,
  setState,
  onOpen,
}: {
  items: SearchItem[];
  state: SearchState;
  setState: (change: (old: SearchState) => SearchState) => void;
  onOpen: (target: SearchTarget, words: string[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const words = searchWords(state.query);

  const found = useMemo(() => {
    const out = new Map<SearchModule, { item: SearchItem; inTitle: [number, number][]; note: string; inNote: [number, number][] }[]>();
    if (!words.length) return out;
    for (const item of items) {
      const all = folded([item.title, ...item.texts].join("\n")).text;
      if (!words.every((w) => all.includes(w))) continue;
      let note = "";
      let inNote: [number, number][] = [];
      for (const t of item.texts) {
        const marks = spans(t, words);
        if (marks.length) {
          note = t;
          inNote = marks;
          break;
        }
      }
      const list = out.get(item.module) ?? [];
      list.push({ item, inTitle: spans(item.title, words), note, inNote });
      out.set(item.module, list);
    }
    // Titles that match come first, otherwise the order they came in.
    for (const list of out.values()) {
      list.sort((x, y) => Number(!x.inTitle.length) - Number(!y.inTitle.length));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, words.join(" ")]);

  const counts = SEARCH_MODULES.map((m) => [m, found.get(m)?.length ?? 0] as const).filter(
    ([, n]) => n > 0
  );
  // A part with no matches any more (the words changed) can't be shown.
  const module = state.module && found.get(state.module) ? state.module : null;
  const list = module ? found.get(module)! : [];

  // The cursor starts in the box, and Ctrl+F or Ctrl+Shift+F come back to it.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
    function key(e: KeyboardEvent) {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      input.current?.focus();
      input.current?.select();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  // Esc outside the box goes back to the list of parts.
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || !module) return;
      if (document.querySelector("dialog[open]")) return;
      if (document.activeElement?.closest("[role=search]")) return;
      e.preventDefault();
      setState((s) => ({ ...s, module: null }));
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [module, setState]);

  function snippet(note: string, marks: [number, number][]) {
    const first = marks[0][0];
    const from = first > 40 ? note.lastIndexOf(" ", first - 30) + 1 : 0;
    const shown = note.slice(from, from + 260).replace(/\s+/g, " ");
    return (
      <span className="ps-snippet">
        {from > 0 && "…"}
        <Marked text={shown} marks={spans(shown, words)} />
      </span>
    );
  }

  return (
    <section className="psearch" aria-label="Project search">
      <div className="ps-top">
        <h1>Search Project</h1>
        <span className="art-find ps-find" role="search">
          <input
            ref={input}
            type="search"
            aria-label="Search the whole Project"
            placeholder="Search the whole Project (Ctrl+Shift+F)" title="Search the whole Project (Ctrl+Shift+F)"
            value={state.query}
            // A new search starts at the full list again.
            onChange={(e) => setState(() => ({ query: e.target.value, module: null }))}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              // First Esc clears the words; the next leaves the box.
              if (state.query) setState((s) => ({ ...s, query: "" }));
              else input.current?.blur();
            }}
          />
        </span>
      </div>
      {!words.length ? (
        <p className="ps-hint">
          Type a word to search the Desk, Scratchpad, articles, Gallery, Calendars, Timelines,
          Bloodlines and the Trash.
        </p>
      ) : !module ? (
        counts.length === 0 ? (
          <p className="ps-hint">Nothing matches.</p>
        ) : (
          <ul className="ps-modules">
            {counts.map(([m, n]) => (
              <li key={m}>
                <button onClick={() => setState((s) => ({ ...s, module: m }))}>
                  <span>{m}</span>
                  <span className="ps-count">{n}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          <div className="ps-bar">
            <strong>
              {module}: {list.length} {list.length === 1 ? "match" : "matches"}
            </strong>
          </div>
          <ul className="ps-results">
            {list.slice(0, LIMIT).map((f) => (
              <li key={f.item.key}>
                <button onClick={() => onOpen(f.item.target, words)}>
                  <span className="ps-title">
                    <Marked text={f.item.title} marks={f.inTitle} />
                  </span>
                  {f.item.where && <span className="ps-where">{f.item.where}</span>}
                  {f.inNote.length > 0 && snippet(f.note, f.inNote)}
                </button>
              </li>
            ))}
          </ul>
          {list.length > LIMIT && (
            <p className="ps-hint">Showing the first {LIMIT}. Add a word to narrow it down.</p>
          )}
        </>
      )}
    </section>
  );
}