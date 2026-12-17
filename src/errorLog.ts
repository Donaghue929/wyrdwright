// A short private list of recent errors, kept on this PC only (in the app's own
// storage). Nothing is sent anywhere: the user can choose to add it to a
// message on the Contact page, where they see it first.
const KEY = "ww-error-log";
const KEEP = 30;
const LONGEST = 300;

export type LoggedError = { at: string; text: string; times: number };

export function errorLog(): LoggedError[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function clearErrorLog() {
  localStorage.removeItem(KEY);
  window.dispatchEvent(new Event("ww-error-log"));
}

export function logError(what: unknown) {
  try {
    let text =
      what instanceof Error ? `${what.name}: ${what.message}` : typeof what === "string" ? what : JSON.stringify(what);
    text = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, LONGEST);
    if (!text) return;
    const list = errorLog();
    const last = list[list.length - 1];
    // Local time, as the user knows it.
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    const at = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
    // The same error again only counts up.
    if (last && last.text === text) {
      last.times += 1;
      last.at = at;
    } else list.push({ at, text, times: 1 });
    localStorage.setItem(KEY, JSON.stringify(list.slice(-KEEP)));
    window.dispatchEvent(new Event("ww-error-log"));
  } catch {
    // Logging must never cause trouble of its own.
  }
}

// Catches errors from anywhere in the app. Called once, at start.
export function startErrorLog() {
  window.addEventListener("error", (e) => logError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => logError(e.reason));
  const plain = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    plain(...args);
    logError(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(" "));
  };
}