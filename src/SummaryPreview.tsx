import { useEffect, useLayoutEffect, useRef, useState } from "react";

// The Summary hover preview. Anything carrying data-article="<id>" (a link
// to an article, or an article in a pick list) shows that article's title
// and Summary after the mouse rests on it for half a second. It goes as soon
// as the mouse moves off, or on a click, scroll or key press, and doesn't
// come back until the mouse leaves and returns. No Summary: nothing shows.

const DELAY = 500;
const GAP = 6;

type Article = { id: string; title: string; summary: string };

export default function SummaryPreview({ articles }: { articles: Article[] }) {
  const [shown, setShown] = useState<{ id: string; rect: DOMRect } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer = 0;
    // What the mouse is on now (kept after a hide, so it stays hidden until
    // the mouse moves to something else).
    let over: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      setShown(null);
    };
    const onOver = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-article]") ?? null;
      if (el === over) return;
      over = el;
      hide();
      if (!el) return;
      timer = window.setTimeout(() => {
        if (!el.isConnected) return;
        setShown({ id: el.getAttribute("data-article")!, rect: el.getBoundingClientRect() });
      }, DELAY);
    };
    const onLeave = (e: MouseEvent) => {
      // Leaving the window.
      if (!e.relatedTarget) {
        over = null;
        hide();
      }
    };
    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onLeave);
    document.addEventListener("mousedown", hide, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("wheel", hide, { capture: true, passive: true });
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onLeave);
      document.removeEventListener("mousedown", hide, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("wheel", hide, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  const article = shown && articles.find((a) => a.id === shown.id);
  const summary = article?.summary.trim();

  // Below the name; above it if there's no room below. Kept inside the window.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !shown) return;
    // In the top layer, so it shows over open dialogs (such as a new
    // Bloodlines Card) too; shown afresh each time to sit above them.
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
    const { rect } = shown;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let top = rect.bottom + GAP;
    if (top + h > window.innerHeight - GAP && rect.top - GAP - h >= GAP) top = rect.top - GAP - h;
    const left = Math.max(GAP, Math.min(rect.left, window.innerWidth - w - GAP));
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    el.style.visibility = "visible";
  }, [shown, summary]);

  if (!shown || !article || !summary) return null;
  return (
    <div ref={box} className="summary-preview" role="tooltip" popover="manual" style={{ visibility: "hidden" }}>
      <strong>{article.title || "Untitled"}</strong>
      <p>{summary}</p>
    </div>
  );
}