import { useEffect, useMemo, useRef, useState } from "react";
import { folded, Marked, spans } from "./searchText";

// One article, as the search bar sees it.
export type Searchable = {
  id: string;
  title: string;
  type: string | null;
  // Summary, field values, other names, tags and body, in that order.
  texts: string[];
};

// Search words from what's typed: small letters, accents dropped.
export const searchWords = (text: string) => folded(text).text.split(/\s+/).filter(Boolean);

// The Articles search bar, at the right of the article toolbar. Finds articles
// by title, summary, fields and text; every word must be somewhere in the
// article. Picking one opens it, with the first match selected.
export default function ArticleSearch({
  articles,
  active,
  onPick,
}: {
  articles: Searchable[];
  // Ctrl+F only works while the Articles page shows.
  active: boolean;
  onPick: (id: string, words: string[]) => void;
}) {
  const [text, setText] = useState("");
  const [showing, setShowing] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const words = searchWords(text);

  const found = useMemo(() => {
    if (!words.length) return [];
    const out: { a: Searchable; inTitle: [number, number][]; note: string; inNote: [number, number][] }[] = [];
    for (const a of articles) {
      const title = a.title || "Untitled";
      const all = folded([title, ...a.texts].join("\n")).text;
      if (!words.every((w) => all.includes(w))) continue;
      // The first other text with a match gives the snippet.
      let note = "";
      let inNote: [number, number][] = [];
      for (const t of a.texts) {
        const marks = spans(t, words);
        if (marks.length) {
          note = t;
          inNote = marks;
          break;
        }
      }
      out.push({ a, inTitle: spans(title, words), note, inNote });
    }
    // Titles that match first, then A to Z.
    return out.sort(
      (x, y) =>
        Number(!x.inTitle.length) - Number(!y.inTitle.length) ||
        (x.a.title || "Untitled").localeCompare(y.a.title || "Untitled")
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articles, words.join(" ")]);

  useEffect(() => setAt(0), [text]);
  // Keeps the chosen row in sight when moving with the arrow keys.
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  // Ctrl+F puts the cursor in the bar.
  const now = useRef(active);
  now.current = active;
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!now.current || event.altKey || event.metaKey || event.shiftKey) return;
      if (!event.ctrlKey || event.key.toLowerCase() !== "f") return;
      if (document.querySelector("dialog[open]")) return;
      // Typing a Note: not for the page.
      if (document.activeElement?.closest(".scratchpad")) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  function pick(i: number) {
    const f = found[i];
    if (!f) return;
    setShowing(false);
    onPick(f.a.id, words);
  }

  // A little of the text around the first match, on one line.
  function snippet(note: string, marks: [number, number][]) {
    const first = marks[0][0];
    const from = first > 30 ? note.lastIndexOf(" ", first - 25) + 1 : 0;
    const shown = note.slice(from, from + 200).replace(/\s+/g, " ");
    return (
      <span className="art-find-note">
        {from > 0 && "…"}
        <Marked text={shown} marks={spans(shown, words)} />
      </span>
    );
  }

  return (
    <span className="art-find" role="search">
      <input
        ref={input}
        type="search"
        aria-label="Search articles"
        placeholder="Search articles (Ctrl+F)" title="Search articles (Ctrl+F)"
        value={text}
        role="combobox"
        aria-expanded={showing && !!words.length}
        aria-controls="art-find-list"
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
        <ul className="art-find-list" id="art-find-list" role="listbox" ref={list}>
          {found.length === 0 && <li className="art-find-none">No articles match</li>}
          {found.map((f, i) => (
            <li
              key={f.a.id}
              role="option"
              aria-selected={i === at}
              className={i === at ? "chosen" : undefined}
              // Keeps the cursor in the bar, so the list stays until the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onPointerEnter={() => setAt(i)}
            >
              <span className="art-find-title">
                <Marked text={f.a.title || "Untitled"} marks={f.inTitle} />
              </span>
              {f.inNote.length > 0 && snippet(f.note, f.inNote)}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// Selects the first match in the page's boxes (title, summary, fields, then
// text) and scrolls it into view, below the toolbar.
export function revealMatch(page: HTMLElement, words: string[]) {
  const boxes = page.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=checkbox]):not([type=search]), textarea"
  );
  for (const box of boxes) {
    const marks = spans(box.value, words);
    if (!marks.length) continue;
    const [start, end] = marks[0];
    box.focus({ preventScroll: true });
    box.setSelectionRange(start, end);
    // Where the match sits inside the box, measured on a copy of it.
    let y = 0;
    if (box instanceof HTMLTextAreaElement) {
      const copy = document.createElement("div");
      const style = getComputedStyle(box);
      for (const p of ["font", "lineHeight", "letterSpacing", "padding", "border", "boxSizing", "whiteSpace", "wordWrap", "overflowWrap", "tabSize"] as const) {
        copy.style[p] = style[p];
      }
      copy.style.whiteSpace = "pre-wrap";
      copy.style.width = box.clientWidth + "px";
      copy.style.position = "absolute";
      copy.style.visibility = "hidden";
      copy.textContent = box.value.slice(0, start) + "​";
      document.body.appendChild(copy);
      y = copy.scrollHeight - parseFloat(style.lineHeight || "20");
      copy.remove();
      // A box that scrolls on its own brings the match into its middle.
      if (box.scrollHeight > box.clientHeight) {
        box.scrollTop = Math.max(0, y - box.clientHeight / 2);
        y -= box.scrollTop;
      }
    }
    const boxTop = box.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
    page.scrollTo({ top: Math.max(0, boxTop + y - page.clientHeight / 2) });
    return;
  }
}