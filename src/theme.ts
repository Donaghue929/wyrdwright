import { getCurrentWindow } from "@tauri-apps/api/window";

// Light, Dark, or Windows (follows the Windows setting, and changes with it).
export type Mode = "windows" | "light" | "dark";

// Kept in the WebView's own storage too, so the right mode shows from the
// first moment, before the database has opened.
const KEY = "wyrdwright.mode";

export function savedMode(): Mode {
  const m = localStorage.getItem(KEY);
  return m === "light" || m === "dark" ? m : "windows";
}

let current: Mode = "windows";

// Windows' own light/dark setting, as the app window reports it. The page's
// own "prefers dark" signal doesn't change until a restart, so the window's
// report comes first; the page's signal is only a fallback (test pages).
const pageDark = window.matchMedia("(prefers-color-scheme: dark)");
let windowsTheme: "light" | "dark" | null = null;
const win = (() => {
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
})();

// Puts the mode in effect on the page: its colours, and <html data-theme=
// "dark|light"> for colours that need a different shade in dark mode.
function refresh() {
  const dark =
    current === "dark" ||
    (current === "windows" && (windowsTheme ? windowsTheme === "dark" : pageDark.matches));
  const root = document.documentElement;
  root.style.colorScheme =
    current === "windows" && !windowsTheme ? "light dark" : dark ? "dark" : "light";
  root.dataset.theme = dark ? "dark" : "light";
}
pageDark.addEventListener("change", refresh);

// Asks the window which theme Windows is using now.
function askWindows() {
  win
    ?.theme()
    .then((t) => {
      if (t) {
        windowsTheme = t;
        refresh();
      }
    })
    .catch(() => {});
}
askWindows();
win
  ?.onThemeChanged(({ payload }) => {
    windowsTheme = payload;
    refresh();
  })
  .catch(() => {});

// Puts a mode into effect: the page's colours and the window's title bar.
export function applyMode(mode: Mode) {
  current = mode;
  localStorage.setItem(KEY, mode);
  refresh();
  win
    ?.setTheme(mode === "windows" ? null : mode)
    // Back on Windows' setting: check what that is now.
    .then(() => mode === "windows" && askWindows())
    .catch(() => {
      // Not in the app window (a test page): the page's colours still change.
    });
}


// The accent colour: the same six as Timelines Cards (names match
// CARD_COLOURS), each with a slightly lighter shade for dark mode.
export const ACCENTS: { name: string; light: string; dark: string }[] = [
  { name: "blue", light: "#3a8fd0", dark: "#4c9de0" },
  { name: "red", light: "#d64545", dark: "#e86060" },
  { name: "yellow", light: "#d4a91c", dark: "#e0b83a" },
  { name: "green", light: "#3aa35a", dark: "#4cbf6e" },
  { name: "orange", light: "#e07b28", dark: "#ec8d42" },
  { name: "purple", light: "#8e5bc9", dark: "#a57ad8" },
];
const ACCENT_KEY = "wyrdwright.accent";

export function savedAccent(): string {
  const a = localStorage.getItem(ACCENT_KEY);
  return ACCENTS.some((x) => x.name === a) ? (a as string) : "blue";
}

// Puts an accent into effect everywhere that uses var(--accent).
export function applyAccent(name: string) {
  const a = ACCENTS.find((x) => x.name === name) ?? ACCENTS[0];
  localStorage.setItem(ACCENT_KEY, a.name);
  document.documentElement.style.setProperty("--accent", `light-dark(${a.light}, ${a.dark})`);
}