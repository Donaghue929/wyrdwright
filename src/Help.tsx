import { useEffect, useRef, useState } from "react";
import "./Help.css";
import {
  type HelpPageId,
  type HelpTopicId,
  HELP_TOPICS,
  TOURS_BLURB,
  EXAMPLE_BLURB,
  GENERAL_KEYS,
  TIPS,
  ABOUT_TEXT,
} from "./helpContent";
import { TOURS } from "./tours";
import Contact, { type ContactDraft, EMPTY_DRAFT } from "./Contact";

// The Help panel: slides in from the right edge. F1 or its tab opens and closes
// it; Esc closes it. It opens at the page you are on. On the Writer's Desk it
// fills only the right margin, so it never covers the page. In Worldbuilding it
// may slide over the page (and over the Scratchpad).
// **Bold** parts of the text are button names.
function rich(text: string) {
  return text.split("**").map((part, i) =>
    i % 2 ? <strong key={i}>{part}</strong> : part
  );
}

// Opens the Help panel at one of its pages, from anywhere in the app.
export function openHelpAt(page: HelpPageId) {
  window.dispatchEvent(new CustomEvent("ww-help-page", { detail: page }));
}

export default function Help({
  open,
  setOpen,
  onDesk,
  disabled,
  here,
  onTour,
  onExample,
  onWelcome,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onDesk: boolean;
  disabled: boolean;
  // The page you are on, where Help opens.
  here: HelpTopicId;
  // Starts a tour (and closes Help).
  onTour: (id: string) => void;
  // Makes a fresh copy of the example Project and opens it.
  onExample: () => void;
  // Shows the Welcome card again.
  onWelcome: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<HelpPageId>(here);
  const now = useRef({ open, disabled });
  now.current = { open, disabled };
  // A half-written message to Don, kept while Help is closed.
  const [draft, setDraft] = useState<ContactDraft>(EMPTY_DRAFT);

  // Each time it opens, it shows the page you are on (or the page asked for).
  const wasOpen = useRef(false);
  const asked = useRef<HelpPageId | null>(null);
  useEffect(() => {
    if (open && !wasOpen.current) setPage(asked.current ?? here);
    asked.current = null;
    wasOpen.current = open;
  }, [open, here]);
  // Elsewhere in the app can open Help at a page: openHelpAt("contact").
  useEffect(() => {
    function go(event: Event) {
      const want = (event as CustomEvent<HelpPageId>).detail;
      if (now.current.open) setPage(want);
      else {
        asked.current = want;
        setOpen(true);
      }
    }
    window.addEventListener("ww-help-page", go);
    return () => window.removeEventListener("ww-help-page", go);
  }, [setOpen]);
  // Back to the top when the page changes.
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [page, open]);

  // Where the Desk's scroll bar leaves room for the tab (as the Scratchpad does).
  const [deskBar, setDeskBar] = useState(false);
  useEffect(() => {
    if (!onDesk) {
      setDeskBar(false);
      return;
    }
    const check = () => {
      const p = document.querySelector(".desk-page");
      setDeskBar(!!p && p.scrollHeight > p.clientHeight);
    };
    check();
    const timer = setInterval(check, 500);
    return () => clearInterval(timer);
  }, [onDesk]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      const { open, disabled } = now.current;
      if (
        event.key === "F1" &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (document.querySelector("dialog[open]")) return;
        if (open || !disabled) setOpen(!open);
      } else if (
        event.key === "Escape" &&
        open &&
        !event.defaultPrevented &&
        !document.querySelector(".char-picker, .word-lookup") &&
        !document.querySelector("dialog[open]") &&
        !document.activeElement?.closest("[role=search]")
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [setOpen]);

  const topic = HELP_TOPICS.find((t) => t.id === page);
  const keyRows = (rows: [string, string][]) => (
    <table className="help-keys">
      <tbody>
        {rows.map(([k, what]) => (
          <tr key={k + what}>
            <th scope="row">{k}</th>
            <td>{what}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div
      ref={panel}
      className={
        "help-panel" + (open ? " open" : "") + (onDesk ? " on-desk" : "") + (deskBar ? "" : " no-bar")
      }
    >
      <div className="help-inner" role="complementary" aria-label="Help" inert={!open}>
        <div className="help-head">
          <select
            aria-label="Help topic"
            title="Choose what to read about"
            value={page}
            onChange={(e) => setPage(e.target.value as HelpPageId)}
          >
            <optgroup label="Pages">
              {HELP_TOPICS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id === here ? t.name + " (you are here)" : t.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="More">
              <option value="start">Getting started</option>
              <option value="shortcuts">All shortcuts</option>
              <option value="tips">Tips</option>
              <option value="contact">Contact and feedback</option>
              <option value="about">About Wyrdwright</option>
            </optgroup>
          </select>
          <button className="help-close" title="Close Help (F1 or Esc)" aria-label="Close Help" onClick={() => setOpen(false)}>
            ×
          </button>
        </div>
        <div className="help-body" ref={body}>
          {topic && (
            <>
              <h2>{topic.name}</h2>
              <p>{rich(topic.about)}</p>
              <h3>How to…</h3>
              <ul>
                {topic.how.map((h) => (
                  <li key={h}>{rich(h)}</li>
                ))}
              </ul>
              {topic.keys.length > 0 && (
                <>
                  <h3>Shortcuts here</h3>
                  {keyRows(topic.keys)}
                </>
              )}
              {TOURS.some((t) => t.id === topic.id) && (
                <p>
                  <button className="help-tour" onClick={() => onTour(topic.id)}>
                    Take the tour
                  </button>
                </p>
              )}
              <p className="help-more">
                <button className="link" onClick={() => setPage("shortcuts")}>All shortcuts</button>
                {" · "}
                <button className="link" onClick={() => setPage("tips")}>Tips</button>
                {" · "}
                <button className="link" onClick={() => setPage("contact")}>Contact and feedback</button>
                {" · "}
                <button className="link" onClick={() => setPage("about")}>About</button>
              </p>
            </>
          )}
          {page === "start" && (
            <>
              <h2>Getting started</h2>
              {TOURS_BLURB.map((t) => (
                <p key={t}>{rich(t)}</p>
              ))}
              <p>
                <button className="help-tour" onClick={() => onTour("start")}>
                  Take the Getting started tour
                </button>
              </p>
              <h3>Example Project</h3>
              <p>{rich(EXAMPLE_BLURB)}</p>
              <p>
                <button className="help-tour" onClick={onExample}>
                  Open the example Project
                </button>
              </p>
              <p className="help-more">
                <button className="link" onClick={onWelcome}>Show welcome</button>
              </p>
            </>
          )}
          {page === "shortcuts" && (
            <>
              <h2>All shortcuts</h2>
              <h3>Everywhere</h3>
              {keyRows(GENERAL_KEYS)}
              {HELP_TOPICS.filter((t) => t.keys.length > 0).map((t) => (
                <div key={t.id}>
                  <h3>{t.name}</h3>
                  {keyRows(t.keys)}
                </div>
              ))}
            </>
          )}
          {page === "contact" && (
            <Contact
              draft={draft}
              setDraft={setDraft}
              pageName={HELP_TOPICS.find((t) => t.id === here)?.name ?? ""}
            />
          )}
          {page === "about" && (
            <>
              <h2>About Wyrdwright</h2>
              {ABOUT_TEXT.map((t) => (
                <p key={t}>{rich(t)}</p>
              ))}
            </>
          )}
          {page === "tips" && (
            <>
              <h2>Tips</h2>
              {TIPS.map((t) => (
                <div key={t.head}>
                  <h3>{t.head}</h3>
                  <p>{rich(t.text)}</p>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      <button
        className="help-tab"
        title="Help (F1)"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Help
      </button>
    </div>
  );
}