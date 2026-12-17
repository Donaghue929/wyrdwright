import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { startErrorLog } from "./errorLog";
import { applyAccent, applyMode, savedAccent, savedMode } from "./theme";

// Keep a short private list of errors, for the Contact page.
startErrorLog();

// The last mode and accent chosen, before anything is drawn.
applyMode(savedMode());
applyAccent(savedAccent());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Splash screen (in index.html): stays at least 1.5 s from opening, then fades out
// once the app has drawn its first screen.
const splash = document.getElementById("splash");
if (splash) {
  requestAnimationFrame(() => {
    const wait = Math.max(0, 1500 - performance.now());
    setTimeout(() => {
      splash.classList.add("gone");
      setTimeout(() => splash.remove(), 450);
    }, wait);
  });
}