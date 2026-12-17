import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./Tour.css";
import type { TourStep } from "./tours";

// A guided tour: an accent-coloured ring round one thing at a time, with a
// small note beside it. It only points; clicks go through to the page. Esc or
// End tour finishes it.
const WIDTH = 300;

// **Bold** parts of the text are button names.
function rich(text: string) {
  return text.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}
const GAP = 14;

// The first matching thing that is actually showing.
export function find(selector: string): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") return el;
  }
  return null;
}

export default function Tour({
  name,
  steps,
  index,
  setIndex,
  onStep,
  onEnd,
}: {
  name: string;
  steps: TourStep[];
  index: number;
  setIndex: (i: number) => void;
  // Called when a step is shown, so the app can open or close the Feature Panel.
  onStep: (step: TourStep) => void;
  onEnd: () => void;
}) {
  const step = steps[index];
  const note = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<{ ring: DOMRect | null; left: number; top: number }>({
    ring: null,
    left: 0,
    top: 0,
  });
  const latest = useRef({ onStep, onEnd });
  latest.current = { onStep, onEnd };

  // Each step: set the app up for it, and put the focus on Next.
  useEffect(() => {
    latest.current.onStep(step);
    next.current?.focus({ preventScroll: true });
  }, [step]);

  // Esc ends the tour, before anything else sees it.
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current.onEnd();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  // Follows the thing, as panels slide and windows change size.
  useLayoutEffect(() => {
    let frame = 0;
    function place() {
      const el = find(step.target);
      const h = note.current?.offsetHeight ?? 140;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let ring: DOMRect | null = null;
      let left = (vw - WIDTH) / 2;
      let top = vh - h - 40;
      if (el) {
        const r = el.getBoundingClientRect();
        ring = r;
        const big = r.width > vw * 0.5 || r.height > vh * 0.7 && r.width > vw * 0.3;
        if (!big) {
          if (r.right + GAP + WIDTH <= vw) {
            left = r.right + GAP;
            top = Math.min(Math.max(8, r.top), vh - h - 8);
          } else if (r.left - GAP - WIDTH >= 0) {
            left = r.left - GAP - WIDTH;
            top = Math.min(Math.max(8, r.top), vh - h - 8);
          } else {
            left = Math.min(Math.max(8, r.left), vw - WIDTH - 8);
            top = Math.min(r.bottom + GAP, vh - h - 8);
          }
        }
      }
      setBox((old) =>
        old.left === left &&
        old.top === top &&
        old.ring?.left === ring?.left &&
        old.ring?.top === ring?.top &&
        old.ring?.width === ring?.width &&
        old.ring?.height === ring?.height
          ? old
          : { ring, left, top }
      );
      frame = requestAnimationFrame(place);
    }
    place();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  const last = index === steps.length - 1;
  return (
    <>
      {box.ring && (
        // A new key each step, so the pulse starts afresh.
        <div
          key={index}
          className="tour-ring"
          style={{
            left: box.ring.left - 4,
            top: box.ring.top - 4,
            width: box.ring.width + 8,
            height: box.ring.height + 8,
          }}
        />
      )}
      <div
        ref={note}
        className="tour-note"
        role="dialog"
        aria-label={name + " tour"}
        style={{ left: box.left, top: box.top, width: WIDTH }}
      >
        <div className="tour-count">
          {name} · {index + 1} of {steps.length}
        </div>
        <h3>{step.title}</h3>
        <p>{rich(step.text)}</p>
        <div className="tour-buttons">
          <button onClick={onEnd} title="Stop the tour (Esc)">
            End tour
          </button>
          <span />
          <button disabled={index === 0} onClick={() => setIndex(index - 1)}>
            Back
          </button>
          <button ref={next} className="tour-next" onClick={() => (last ? onEnd() : setIndex(index + 1))}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </>
  );
}