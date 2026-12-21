// The thesaurus and dictionary box: right-click a word > Look up, or
// Shift+F7. Meanings and Synonyms tabs; clicking a word puts it in place of
// the one looked up (Ctrl+Z undoes it). Esc or a click elsewhere closes it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { lookUp, type Entry } from "./words";

const POS_NAMES: Record<string, string> = { n: "noun", v: "verb", a: "adjective", r: "adverb" };
const POS_ORDER = ["n", "v", "a", "r"];

// The tab last used, for next time (until Wyrdwright closes).
let lastTab: "meanings" | "synonyms" = "meanings";

export default function Lookup({
  word,
  anchor,
  canReplace,
  onReplace,
  onClose,
}: {
  word: string;
  // The word on screen (window coordinates): the box goes under it, or
  // above it if there's no room below.
  anchor: { left: number; top: number; bottom: number };
  canReplace: boolean;
  onReplace: (word: string) => void;
  // back: the cursor goes back to the text.
  onClose: (back: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(word);
  const [shown, setShown] = useState(word);
  const [entry, setEntry] = useState<Entry | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState(lastTab);
  // Moby's loosest words wait behind "Show all".
  const [allMore, setAllMore] = useState(false);
  const [place, setPlace] = useState({ left: anchor.left, top: anchor.bottom + 4 });

  useEffect(() => {
    let live = true;
    setEntry(undefined);
    setFailed(false);
    setAllMore(false);
    if (!shown.trim()) {
      setEntry(null);
      return;
    }
    lookUp(shown).then(
      (found) => live && setEntry(found),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [shown]);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // Kept inside the window.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const height = el.offsetHeight;
    const left = Math.max(4, Math.min(anchor.left, window.innerWidth - el.offsetWidth - 4));
    let top = anchor.bottom + 4;
    if (top + height > window.innerHeight - 4 && anchor.top - height - 4 >= 4) {
      top = anchor.top - height - 4;
    }
    top = Math.max(4, Math.min(top, window.innerHeight - height - 4));
    if (left !== place.left || top !== place.top) setPlace({ left, top });
  });

  // Esc closes the box only. A click somewhere else closes it too.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current(true);
      }
    };
    const press = (event: PointerEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      closeRef.current(false);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
    };
  }, []);

  function pickTab(next: "meanings" | "synonyms") {
    lastTab = next;
    setTab(next);
  }
  function lookAgain(text: string) {
    setQuery(text);
    setShown(text);
  }

  // The word itself isn't offered as its own synonym.
  const self = (w: string) => !!entry && (entry.found.includes(w.toLowerCase()) || w.toLowerCase() === entry.asked);
  const chip = (w: string, i: number) => (
    <button
      key={w + i}
      className="lookup-word"
      title={canReplace ? "Click to use this word. Right-click to look it up." : "Right-click to look it up"}
      onClick={() => (canReplace ? onReplace(w) : lookAgain(w))}
      onContextMenu={(event) => {
        event.preventDefault();
        lookAgain(w);
      }}
    >
      {w}
    </button>
  );

  let body: React.ReactNode;
  if (failed) body = <p className="lookup-note">The word lists couldn't be loaded.</p>;
  else if (entry === undefined) body = <p className="lookup-note">Looking up…</p>;
  else if (entry === null) {
    body = <p className="lookup-note">{shown.trim() ? `No entry for “${shown.trim()}”.` : "Type a word and press Enter."}</p>;
  } else if (tab === "meanings") {
    body = entry.senses.length ? (
      POS_ORDER.filter((p) => entry.senses.some((s) => s.pos === p)).map((p) => (
        <section key={p}>
          <h4>{POS_NAMES[p]}</h4>
          <ol>
            {entry.senses.filter((s) => s.pos === p).map((s, i) => (
              <li key={i}>
                {s.meaning}
                {s.examples.map((ex, j) => (
                  <span key={j} className="lookup-example"> “{ex}”</span>
                ))}
              </li>
            ))}
          </ol>
        </section>
      ))
    ) : (
      <p className="lookup-note">No meanings for “{entry.asked}”. See Synonyms.</p>
    );
  } else {
    const groups = entry.senses
      .map((s) => ({ s, words: s.words.filter((w) => !self(w)) }))
      .filter((g) => g.words.length);
    const opposites = [...new Set(entry.senses.flatMap((s) => s.opposites))];
    const more = entry.more.filter((w) => !self(w));
    const MORE_SHOWN = 30;
    body = (
      <>
        {groups.map((g, i) => (
          <section key={i}>
            <h4 className="lookup-sense" title={g.s.meaning}>
              <i>{POS_NAMES[g.s.pos]}</i> {g.s.meaning}
            </h4>
            <div className="lookup-words">{g.words.map(chip)}</div>
          </section>
        ))}
        {opposites.length > 0 && (
          <section>
            <h4>Opposites</h4>
            <div className="lookup-words">{opposites.map(chip)}</div>
          </section>
        )}
        {more.length > 0 && (
          <section>
            <h4 title="From the Moby Thesaurus, closest first">More words</h4>
            <div className="lookup-words">
              {(allMore ? more : more.slice(0, MORE_SHOWN)).map(chip)}
              {!allMore && more.length > MORE_SHOWN && (
                <button className="lookup-all" onClick={() => setAllMore(true)}>
                  Show all ({more.length})
                </button>
              )}
            </div>
          </section>
        )}
        {!groups.length && !opposites.length && !more.length && (
          <p className="lookup-note">No synonyms for “{entry.asked}”.</p>
        )}
      </>
    );
  }

  return (
    <div
      className="word-lookup"
      ref={box}
      role="dialog"
      aria-label="Thesaurus and dictionary"
      style={{ left: place.left, top: place.top }}
    >
      <form
        className="lookup-head"
        onSubmit={(event) => {
          event.preventDefault();
          setShown(query);
        }}
      >
        <input
          ref={input}
          type="search"
          aria-label="Word to look up"
          placeholder="Look up a word"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span>Esc closes</span>
      </form>
      <div className="lookup-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "meanings"} className={tab === "meanings" ? "on" : ""} onClick={() => pickTab("meanings")}>
          Meanings
        </button>
        <button role="tab" aria-selected={tab === "synonyms"} className={tab === "synonyms" ? "on" : ""} onClick={() => pickTab("synonyms")}>
          Synonyms
        </button>
        {entry && entry.found.some((w) => w !== entry.asked) && (
          <span className="lookup-found" title="The forms of the word shown here">
            {entry.found.map((w) => `“${w}”`).join(", ")}
          </span>
        )}
      </div>
      <div className="lookup-body">{body}</div>
    </div>
  );
}
