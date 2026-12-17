// The special characters grid (the Ω button, or Ctrl+Shift+C). Clicking a
// character types it where the cursor is; the grid stays open until Esc, a
// click elsewhere, or the button again.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CHAR_GROUPS } from "./charData";

// Every group, with each character's name, for the search box.
const GROUPS = CHAR_GROUPS.map((group) => {
  const names = group.names.split("|");
  return {
    name: group.name,
    items: Array.from(group.chars).map((ch, i) => ({ ch, name: names[i] ?? "" })),
  };
});
const NAMES = new Map(GROUPS.flatMap((g) => g.items.map((item) => [item.ch, item.name])));

export const RECENT_MAX = 16;

export default function SpecialChars({
  anchor,
  recent,
  keepOpen,
  onPick,
  onClose,
}: {
  // Where the grid goes: just under this (in window coordinates). Asked
  // again each time the page changes, as the Ω button can move.
  anchor: () => { left: number; bottom: number };
  recent: string[];
  // Clicks inside these don't close the grid (the text, the Ω button).
  keepOpen: () => (Element | null)[];
  onPick: (ch: string) => void;
  // back: the cursor was in the search box, so it goes back to the text.
  onClose: (back: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [place, setPlace] = useState(() => {
    const at = anchor();
    return { left: at.left, top: at.bottom + 4 };
  });

  // Kept inside the window.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const at = anchor();
    const left = Math.max(4, Math.min(at.left, window.innerWidth - el.offsetWidth - 4));
    const top = Math.max(4, Math.min(at.bottom + 4, window.innerHeight - el.offsetHeight - 4));
    if (left !== place.left || top !== place.top) setPlace({ left, top });
  });

  // Esc closes the grid only (not a side panel or the find bar as well).
  // A click somewhere else closes it too.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const keepRef = useRef(keepOpen);
  keepRef.current = keepOpen;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current(!!box.current?.contains(document.activeElement));
      }
    };
    const press = (event: PointerEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target)) return;
      if (keepRef.current().some((el) => el?.contains(target))) return;
      closeRef.current(false);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
    };
  }, []);

  const button = (ch: string, i: number) => (
    <button
      key={ch + i}
      title={NAMES.get(ch) ? `${ch}  ${NAMES.get(ch)}` : ch}
      // Keeps the cursor in the text.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        // Shift-click gives the capital, where there is one.
        if (event.shiftKey) {
          const upper = ch.toUpperCase();
          onPick(upper.length === ch.length ? upper : ch);
        } else onPick(ch);
      }}
    >
      {ch}
    </button>
  );

  // Characters whose names have every word typed (or the character itself).
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length
    ? GROUPS.flatMap((g) =>
        g.items.filter(
          (item) =>
            item.ch === search.trim() ||
            words.every((w) => (" " + item.name + " ").includes(" " + w))
        )
      ).map((item) => item.ch)
    : [];

  return (
    <div
      className="char-picker"
      ref={box}
      role="dialog"
      aria-label="Special characters"
      style={{ left: place.left, top: place.top }}
      onMouseDown={(event) => {
        // Only the search box takes a click; the rest leaves the cursor.
        if (!(event.target as Element).closest("input")) event.preventDefault();
      }}
    >
      <div className="char-head">
        <input
          type="search"
          aria-label="Search characters"
          placeholder="Search, e.g. e acute, thorn"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span>Esc closes</span>
      </div>
      <div className="char-list">
        {words.length ? (
          <section>
            <h4>
              {found.length
                ? `Found ${found.length > 300 ? "300+" : found.length}`
                : "Nothing found"}
            </h4>
            <div className="char-grid">{found.slice(0, 300).map(button)}</div>
          </section>
        ) : (
          <>
            {recent.length > 0 && (
              <section>
                <h4>Recent</h4>
                <div className="char-grid">{recent.map(button)}</div>
              </section>
            )}
            {GROUPS.map((group) => (
              <section key={group.name}>
                <h4>{group.name}</h4>
                <div className="char-grid">
                  {group.items.map((item, i) => button(item.ch, i))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}