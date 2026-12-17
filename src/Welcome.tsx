import { useEffect, useRef } from "react";
import "./Welcome.css";

// The Welcome card: shows by itself once, on the very first start, even over
// the Writer's Desk (Don's one exception). Help's Getting started page can
// show it again. It
// says where help is, offers the Getting started tour and the example Project,
// and lists the few keys a new writer will use all the time.
// **Bold** parts are button or key names.
const ESSENTIALS: [string, string][] = [
  ["F1", "Help for the page you are on, with guided tours."],
  ["Ctrl+Tab", "Switch between the Writer's Desk and Worldbuilding."],
  ["Ctrl+[", "Or the **Features** tab on the left edge: every module, from Articles and Calendars to Maps and the Gallery."],
  ["Ctrl+]", "The Scratchpad, for quick Notes beside your writing."],
  ["Ctrl+Shift+F", "Search the whole Project."],
];

function rich(text: string) {
  return text.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

export default function Welcome({
  onClose,
  onTour,
  onExample,
  onWrite,
}: {
  onClose: () => void;
  onTour: () => void;
  onExample: () => void;
  onWrite: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    card.current?.focus();
    // Esc closes it, unless Help, a tour or a box is open and Esc is theirs.
    function key(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector(".help-panel.open, .tour-note, dialog[open]")
      )
        return;
      event.preventDefault();
      close.current();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <div className="welcome" role="dialog" aria-label="Welcome to Wyrdwright" ref={card} tabIndex={-1}>
      <button className="welcome-close" title="Close (Esc)" aria-label="Close" onClick={onClose}>
        ×
      </button>
      <h2>Welcome to Wyrdwright</h2>
      <p className="welcome-help">
        Press <kbd>F1</kbd> any time for help.
      </p>
      <div className="welcome-buttons">
        <button className="welcome-main" onClick={onTour}>
          Take the Getting started tour
        </button>
        <button className="welcome-main" onClick={onExample}>
          Open the example Project
        </button>
      </div>
      <h3>Keys you will use all the time</h3>
      <table className="welcome-keys">
        <tbody>
          {ESSENTIALS.map(([k, what]) => (
            <tr key={k}>
              <th scope="row">
                <kbd>{k}</kbd>
              </th>
              <td>{rich(what)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="welcome-foot">
        <span>
          To see this again: <strong>Help</strong>, then <strong>Getting started</strong>.
        </span>
        <button onClick={onWrite}>Start writing</button>
      </div>
    </div>
  );
}