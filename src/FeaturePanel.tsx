import { type ReactNode, useEffect, useRef } from "react";
import "./FeaturePanel.css";

// One button in the panel: its name, whether you're in it now, and where it
// takes you. gap leaves a space above it; bottom sends it to the foot of the
// panel.
export type Feature = {
  label: string;
  on: boolean;
  go: () => void;
  gap?: boolean;
  bottom?: boolean;
  // The tooltip, with any shortcut.
  title?: string;
};

// The Feature Panel: slides in from the left edge, with a button for each part
// of WW. Ctrl+[ or its tab opens and closes it; Esc or a click elsewhere
// closes it. Picking a feature closes it too. On the Writer's Desk it fills
// only the left margin, so it never covers the page.
export default function FeaturePanel({
  open,
  setOpen,
  onDesk,
  disabled,
  projectName,
  features,
  top,
  footer,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onDesk: boolean;
  disabled: boolean;
  // The open Project, named at the top.
  projectName: string;
  features: Feature[];
  // Project and backup buttons, at the top. These leave the panel open unless
  // they say otherwise.
  top?: ReactNode;
  // Mode and accent, at the bottom, above any bottom features.
  footer?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // The listeners always see the latest values.
  const now = useRef({ open, disabled });
  now.current = { open, disabled };

  useEffect(() => {
    function key(event: KeyboardEvent) {
      const { open, disabled } = now.current;
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.metaKey &&
        event.code === "BracketLeft"
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        // Not while a box is up.
        if (document.querySelector("dialog[open]")) return;
        if (open || !disabled) setOpen(!open);
      } else if (
        event.key === "Escape" &&
        open &&
        !event.defaultPrevented &&
        // Esc closes the special characters grid first, and Help before this.
        !document.querySelector(".char-picker, .word-lookup") &&
        !document.querySelector(".help-panel.open") &&
        !document.querySelector(".tour-note") &&
        // Esc in a find bar closes only that.
        !document.activeElement?.closest("[role=search]")
      ) {
        // Closes the panel only, not the find bar as well.
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
      }
    }
    function press(event: PointerEvent) {
      if (!now.current.open) return;
      if (panel.current?.contains(event.target as Node)) return;
      // Help can stay open beside it.
      if ((event.target as Element | null)?.closest?.(".help-panel, .tour-note")) return;
      setOpen(false);
    }
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
    };
  }, [setOpen]);

  const button = (f: Feature) => (
    <button
      key={f.label}
      title={f.title}
      className={"new feature-btn" + (f.on ? " selected" : "") + (f.gap ? " gap" : "")}
      disabled={disabled}
      onClick={() => {
        setOpen(false);
        f.go();
      }}
    >
      {f.label}
    </button>
  );

  return (
    <div
      ref={panel}
      className={
        "feature-panel" + (open ? " open" : "") + (onDesk ? " on-desk" : "")
      }
    >
      <div
        className="feature-list"
        role="navigation"
        aria-label="Features"
        // Out of reach by Tab while it's tucked away.
        inert={!open}
      >
        <div className="feature-project">{projectName}</div>
        <div className="feature-top">{top}</div>
        {features.filter((f) => !f.bottom).map(button)}
        <div className="feature-footer">
          {footer}
          {features.filter((f) => f.bottom).map(button)}
        </div>
      </div>
      <button
        className="feature-tab"
        title="Features (Ctrl+[)"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Features
      </button>
    </div>
  );
}