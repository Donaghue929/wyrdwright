import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type LoggedError, errorLog, clearErrorLog } from "./errorLog";

// "Contact and feedback", a page of the Help panel. It writes an email to Don
// and opens it in the user's own email app, ready to send. Nothing is sent from
// Wyrdwright itself, so it works offline (the email app sends it later). For
// people with no email app, Copy message puts it all on the clipboard.
export const CONTACT_ADDRESS = "wyrdwright-app@proton.me";

export type ContactKind = "Problem" | "Idea" | "Question";
const KINDS: ContactKind[] = ["Problem", "Idea", "Question"];

// Kept by the Help panel, so a half-written message survives closing it.
export type ContactDraft = { kind: ContactKind; subject: string; text: string; errors: boolean };
export const EMPTY_DRAFT: ContactDraft = { kind: "Problem", subject: "", text: "", errors: false };

// How many of the newest errors go in a message, and how much of each.
const SEND_ERRORS = 10;
const ERROR_LENGTH = 200;
const errorLine = (e: LoggedError) =>
  `${e.at}${e.times > 1 ? ` (x${e.times})` : ""}: ${e.text.slice(0, ERROR_LENGTH)}`;

// Some email apps cut longer links short.
const LONG_LINK = 2000;

// "Windows 11" or "Windows 10". WebView2 says which through its platform version
// (13 and up is Windows 11); the ordinary browser text says 10 for both.
async function windowsName(): Promise<string> {
  try {
    const data = (navigator as any).userAgentData;
    if (data?.getHighEntropyValues) {
      const v = await data.getHighEntropyValues(["platformVersion"]);
      const major = parseInt(v.platformVersion ?? "", 10);
      if (major >= 13) return "Windows 11";
      if (major >= 1) return "Windows 10";
    }
  } catch {
    // Fall through to the plain answer.
  }
  return /Windows/.test(navigator.userAgent) ? "Windows" : "Unknown system";
}

export default function Contact({
  draft,
  setDraft,
  pageName,
}: {
  draft: ContactDraft;
  setDraft: (d: ContactDraft) => void;
  // The page the user was on when they opened Help.
  pageName: string;
}) {
  const [version, setVersion] = useState("");
  const [system, setSystem] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<LoggedError[]>(errorLog);
  const [showErrors, setShowErrors] = useState(false);
  useEffect(() => {
    const update = () => setErrors(errorLog());
    window.addEventListener("ww-error-log", update);
    return () => window.removeEventListener("ww-error-log", update);
  }, []);
  useEffect(() => {
    getVersion().then(setVersion, () => setVersion("unknown"));
    windowsName().then(setSystem);
  }, []);
  // A new message starts with no old note under it.
  useEffect(() => setNote(""), [pageName]);

  const details = [
    `Wyrdwright ${version || "unknown"}`,
    system || "Unknown system",
    `Page: ${pageName}`,
  ];
  const typed = draft.text.trim();
  const short = draft.subject.trim() || typed.split("\n")[0].slice(0, 60);
  const subject = `Wyrdwright ${draft.kind.toLowerCase()}${short ? ": " + short : ""}`;
  const sending = draft.errors ? errors.slice(-SEND_ERRORS) : [];
  const body =
    `${typed}\n\n----\n${details.join("\n")}` +
    (sending.length ? `\n\nRecent errors:\n${sending.map(errorLine).join("\n")}` : "");

  async function send() {
    // Email apps on Windows expect \r\n between lines.
    const enc = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, "\r\n"));
    const link = `mailto:${CONTACT_ADDRESS}?subject=${enc(subject)}&body=${enc(body)}`;
    try {
      await openUrl(link);
      setNote(
        "Your email app should now open with the message ready to send." +
          (link.length > LONG_LINK
            ? " This message is long, and some email apps cut long messages short. If yours is cut off, use Copy message instead."
            : " If nothing opens, use Copy message instead.")
      );
    } catch {
      setNote(`No email app opened. Use Copy message, then paste it into an email to ${CONTACT_ADDRESS}.`);
    }
  }

  async function copy(what: "message" | "address") {
    const text =
      what === "address" ? CONTACT_ADDRESS : `To: ${CONTACT_ADDRESS}\nSubject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(text.replace(/\r?\n/g, "\r\n"));
      setNote(
        what === "address"
          ? "Address copied."
          : `Message copied. Paste it (Ctrl+V) into an email to ${CONTACT_ADDRESS}.`
      );
    } catch {
      setNote("Couldn't copy. Please try again.");
    }
  }

  return (
    <div className="contact">
      <h2>Contact and feedback</h2>
      <p>
        Found a problem, have an idea, or a question? Write it here. <strong>Send by email</strong> opens your email app
        with the message ready to send.
      </p>
      <div className="contact-kinds" role="radiogroup" aria-label="What is it?">
        {KINDS.map((k) => (
          <label key={k}>
            <input
              type="radio"
              name="contact-kind"
              checked={draft.kind === k}
              onChange={() => setDraft({ ...draft, kind: k })}
            />
            {k}
          </label>
        ))}
      </div>
      <label className="contact-field">
        <span>Subject (optional)</span>
        <input
          value={draft.subject}
          maxLength={100}
          placeholder="A few words about it"
          onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
        />
      </label>
      <label className="contact-field">
        <span>Message</span>
        <textarea
          rows={8}
          value={draft.text}
          placeholder={
            draft.kind === "Problem"
              ? "What happened, and what were you doing just before?"
              : draft.kind === "Idea"
                ? "What would you like Wyrdwright to do?"
                : "What would you like to know?"
          }
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        />
      </label>
      <div className="contact-details">
        <span>Added to the end of your message:</span>
        {details.map((d) => (
          <span key={d}>{d}</span>
        ))}
        <span>Nothing from your Projects is ever included.</span>
      </div>
      <label className="contact-errors">
        <input
          type="checkbox"
          checked={draft.errors && errors.length > 0}
          disabled={errors.length === 0}
          onChange={(e) => setDraft({ ...draft, errors: e.target.checked })}
        />
        {errors.length
          ? `Include recent errors (${Math.min(errors.length, SEND_ERRORS)})`
          : "Include recent errors (none so far)"}
      </label>
      {errors.length > 0 && (
        <p className="contact-error-tools">
          <button className="link" onClick={() => setShowErrors(!showErrors)}>
            {showErrors ? "Hide errors" : "Show errors"}
          </button>
          {" · "}
          <button className="link" title="Empty the error list kept on this PC" onClick={clearErrorLog}>
            Clear error list
          </button>
        </p>
      )}
      {showErrors && errors.length > 0 && (
        <ul className="contact-error-list">
          {errors
            .slice(-SEND_ERRORS)
            .reverse()
            .map((e, i) => (
              <li key={i}>{errorLine(e)}</li>
            ))}
        </ul>
      )}
      <p className="contact-buttons">
        <button
          className="help-tour"
          disabled={!typed}
          title={typed ? "Open your email app with this message ready to send" : "Write a message first"}
          onClick={send}
        >
          Send by email
        </button>
        <button
          disabled={!typed}
          title={typed ? "Copy the whole message, to paste into any email" : "Write a message first"}
          onClick={() => copy("message")}
        >
          Copy message
        </button>
      </p>
      {note && (
        <p className="contact-note" role="status">
          {note}
        </p>
      )}
      <p className="contact-to">
        To: <strong>{CONTACT_ADDRESS}</strong>{" "}
        <button className="link" title="Copy the email address" onClick={() => copy("address")}>
          Copy address
        </button>
      </p>
      <h3>Screenshots</h3>
      <p>
        A picture often explains a problem best. Press Win+Shift+S to take a screenshot, then paste it (Ctrl+V) into
        your email, or attach it there.
      </p>
      <p className="help-more">
        <button className="link" onClick={() => setDraft(EMPTY_DRAFT)} disabled={!draft.text && !draft.subject}>
          Clear the message
        </button>
      </p>
    </div>
  );
}