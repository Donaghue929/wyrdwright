import { useRef } from "react";

// Custom display text for links (21 Dec 2026): a link can read "Avalonian"
// while it opens Avalon. Shared by every list of linked items.

// The box for changing the text a link shows. Enter or leaving it saves; Esc
// cancels. Emptied, or set back to the title, the link shows the title again.
export function LinkTextBox({
  title,
  shown,
  onDone,
}: {
  title: string; // the linked article's title
  shown: string; // the text the link shows now, if not the title
  onDone: (text: string | null) => void; // null: cancelled
}) {
  const done = useRef(false);
  function finish(text: string | null) {
    if (done.current) return;
    done.current = true;
    const t = text === null ? null : text.replace(/\s+/g, " ").trim();
    onDone(t === title ? "" : t);
  }
  return (
    <input
      className="link-text"
      aria-label={`Text the link to ${title} shows`}
      placeholder={title}
      defaultValue={shown || title}
      size={Math.max(8, (shown || title).length + 2)}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        }
      }}
    />
  );
}

// The pencil beside a link's ×, shown while the mouse is over the link.
export function RelabelButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      className="relabel"
      aria-label={`Change the text the link to ${title} shows`}
      title="Change the text this link shows (the article keeps its name)"
      onClick={onClick}
    >
      {"\u270e"}
    </button>
  );
}