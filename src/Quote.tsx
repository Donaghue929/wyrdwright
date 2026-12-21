import { useEffect, useRef } from "react";
import "./Quote.css";

// The startup quote: a wide card in the middle of the screen, from the second
// launch on. Any click or key closes it (the closing click or key does nothing
// else), except a click on its "Show motivational quotes" tick box.
export default function Quote({
  quote,
  author,
  show,
  onShow,
  onClose,
}: {
  quote: string;
  author: string;
  show: boolean;
  onShow: (on: boolean) => void;
  onClose: () => void;
}) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    function key(event: KeyboardEvent) {
      // Shift, Ctrl or Alt on their own (as in Alt+Tab) leave it open.
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  return (
    // The see-through cover catches the closing click, so it can't press
    // anything underneath.
    <div className="quote-cover" onMouseDown={(e) => e.preventDefault()} onClick={onClose}>
      <figure className="quote-card" role="dialog" aria-label="Quote">
        <blockquote>{quote}</blockquote>
        <figcaption>{author}</figcaption>
        <label className="quote-show" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={show} onChange={(e) => onShow(e.target.checked)} />
          Show motivational quotes at startup
        </label>
      </figure>
    </div>
  );
}