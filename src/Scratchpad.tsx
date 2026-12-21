import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./Scratchpad.css";

// One Note on the Scratchpad. x is how far across the free space it sits
// (0 = left edge, 1 = right edge), so it stays put when the panel's width
// changes. y is how far down the canvas, in pixels.
// pid: the hidden ID of the Desk paragraph it's attached to, if any. It then
// sits level with that paragraph, at the panel's left edge.
// prev: paragraphs it was on before a join, an erase or a cut, oldest first.
// If one comes back (Ctrl+Z on the Desk, or pasting), it goes back there.
export type Note = {
  id: string;
  x: number;
  y: number;
  text: string;
  pid?: string;
  prev?: string[];
};

// Where each attached Note last showed, measured down the canvas, so a Note
// that comes loose stays where it was.
const shownAt = new Map<string, number>();
// How far down the Desk page each attached paragraph is, in pixels, for the
// markers beside the Scratchpad's scroll bar.
const pageAt = new Map<string, number>();

// Where a Note that was attached goes when it comes loose.
export function freedPlace(id: string) {
  return { x: 0, y: Math.max(0, Math.round(shownAt.get(id) ?? 0)) };
}

// Told when the Desk's text changes, so attached Notes keep level with it.
let onDeskChange: () => void = () => {};
export function deskChanged() {
  onDeskChange();
}

// The gap at each edge of the panel. Notes are half the room left, so two
// fit side by side.
const EDGE = 8;
// About one line of a Note, with its padding: the least an attached Note
// shrinks to.
const LINE = 32;

// What Ctrl+Z undoes, for each Project, newest last: Notes deleted (it brings
// them back) and jumps from a marker (it goes back to where you were).
// Forgotten when WW closes.
type Undo =
  | { kind: "delete"; note: Note }
  | { kind: "jump"; padTop: number; deskTop?: number; picked: string | null };
const deleted = new Map<string, Undo[]>();
// The text of the last Note copied with Ctrl+C, for Ctrl+V.
let copied: string | null = null;

// The Scratchpad: slides in from the right edge, the same in every part of
// WW. Ctrl+] or its tab opens and closes it; Esc closes it. It stays open
// until closed. On the Writer's Desk it fills only the right margin, so it
// never covers the page. Double-click an empty spot to start a Note; click
// elsewhere to finish it. Click a Note to pick it out (Delete removes it); double-click
// it to type in it. Drag a Note to move it. Ctrl+C on a Note, then Ctrl+V with the
// pointer over an empty spot, makes a copy there. Ctrl+Z brings back deleted
// Notes. The box at the top finds Notes.
export default function Scratchpad({
  project,
  open,
  setOpen,
  onDesk,
  disabled,
  notes,
  setNotes,
  show,
}: {
  // From the Project search: a Note to go to once the panel is open.
  show?: { id: string; n: number } | null;
  project: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  onDesk: boolean;
  disabled: boolean;
  notes: Note[];
  setNotes: (notes: Note[]) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  // The Note being typed in, if any.
  const [editing, setEditing] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  // How long the Writer's Desk page is: the canvas is as long as that.
  const [pageHeight, setPageHeight] = useState(0);
  // The Note being dragged, where it is now.
  // (An attached Note is measured from the top of the panel's visible part.)
  const [drag, setDrag] = useState<{ id: string; left: number; top: number } | null>(
    null
  );
  // The Desk paragraph a dragged Note would attach to, and where it shows.
  const [target, setTarget] = useState<{ pid: string; box: DOMRect } | null>(null);
  // How far down the panel's visible part each attached paragraph is.
  // (And how tall it is: attached Notes shrink to fit beside it.)
  const [levels, setLevels] = useState<Record<string, { top: number; height: number }>>({});
  // The paragraph whose bundle of Notes is opened out, if any.
  const [openBundle, setOpenBundle] = useState<string | null>(null);
  // How far the panel is scrolled, so free Notes can slide out from under
  // attached ones.
  const [padScroll, setPadScroll] = useState(0);
  // How tall each Note is in full, so several on one paragraph stack and
  // free Notes know when they're covered.
  const [heights, setHeights] = useState<Record<string, number>>({});
  // The Note picked out (or being typed in), or a bundle: its marker glows.
  const [picked, setPicked] = useState<string | null>(null);
  function notePicked() {
    requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null;
      const box = el && panel.current?.contains(el)
        ? (el.closest("[data-note], [data-group]") as HTMLElement | null)
        : null;
      setPicked(box ? box.dataset.note ?? "group:" + box.dataset.group : null);
    });
  }
  // How wide the panel's scroll bar is, so the Note markers sit beside it.
  const [bar, setBar] = useState(0);
  // Bumped when paragraphs are measured again, so the markers follow.
  const [, setMarks] = useState(0);
  // A press on a Note: becomes a drag once the pointer moves a little.
  const press = useRef<{
    id: string;
    x: number;
    y: number;
    // Where on the Note it was grabbed.
    grabX: number;
    grabY: number;
    moved: boolean;
    // The pointer's latest place, for scrolling near the edges.
    lastX: number;
    lastY: number;
    // Where the Note is now, while dragged.
    left?: number;
    top?: number;
    // It was attached to a paragraph when picked up.
    attached: boolean;
    // The paragraph it's over on the Desk, if any.
    target?: string;
  } | null>(null);
  // A drag just ended: the click that follows isn't for editing.
  const dragged = useRef(false);
  // Where the pointer is over an empty spot of the canvas, for Ctrl+V.
  const hover = useRef<{ x: number; y: number } | null>(null);
  // The search box's text, and which match Enter went to last.
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState(-1);

  const noteWidth = Math.max(60, Math.floor((width - EDGE * 3) / 2));
  const room = Math.max(0, width - noteWidth - EDGE * 2);
  const free = notes.filter((n) => !n.pid);
  const attached = notes.filter((n) => n.pid);
  const lowest = Math.max(0, ...free.map((n) => n.y + 200));
  const height = Math.max(pageHeight, lowest);
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? notes.filter((n) => n.text.toLowerCase().includes(needle))
    : [];

  // The listeners always see the latest values.
  // Whether the Desk's scroll bar is showing. Only then does the tucked-away
  // tab leave room for it; elsewhere (and on a short Desk) it sits flush with
  // the window's edge.
  const [deskBar, setDeskBar] = useState(false);
  useEffect(() => {
    if (!onDesk) {
      setDeskBar(false);
      return;
    }
    const check = () => {
      const page = document.querySelector(".desk-page");
      setDeskBar(!!page && page.scrollHeight > page.clientHeight);
    };
    check();
    const timer = setInterval(check, 500);
    return () => clearInterval(timer);
  }, [onDesk]);
  const now = useRef({ open, disabled, editing, notes, project, room, height, onDesk });
  now.current = { open, disabled, editing, notes, project, room, height, onDesk };

  useEffect(() => {
    function key(event: KeyboardEvent) {
      const { open, disabled, editing } = now.current;
      const plainCtrl =
        event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
      if (open && plainCtrl && event.code === "KeyC") {
        copyKey(event);
        return;
      }
      if (open && plainCtrl && event.code === "KeyV") {
        pasteKey(event);
        return;
      }
      if (open && plainCtrl && event.code === "KeyZ") {
        undoKey(event);
        return;
      }
      if (open && plainCtrl && event.code === "KeyF") {
        // Ctrl+F in the Scratchpad goes to its search box.
        if (!panel.current?.contains(document.activeElement)) return;
        if (document.querySelector("dialog[open]")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        finish();
        searchBox.current?.focus();
        searchBox.current?.select();
        return;
      }
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.metaKey &&
        event.code === "BracketRight"
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        // Not while a box is up.
        if (document.querySelector("dialog[open]")) return;
        if (open) {
          finish();
          setOpen(false);
        } else if (!disabled) {
          setOpen(true);
        }
      } else if (event.key === "Escape" && open) {
        // Already used for something else (the find bar, say).
        if (event.defaultPrevented) return;
        // Esc closes the special characters grid first, and Help before this.
        if (document.querySelector(".char-picker, .word-lookup")) return;
        if (document.querySelector(".help-panel.open") || document.querySelector(".tour-note")) return;
        if (document.querySelector("dialog[open]")) return;
        // Esc in a find bar closes only that.
        if (document.activeElement?.closest("[role=search]")) return;
        const inPad = panel.current?.contains(document.activeElement);
        // Esc in a Note finishes it; the next Esc closes the panel.
        if (editing && inPad) {
          event.preventDefault();
          event.stopImmediatePropagation();
          finish();
          // Once it's shown as a finished Note, so Delete can remove it.
          requestAnimationFrame(() =>
            (
              panel.current?.querySelector(
                `[data-note="${editing}"]`
              ) as HTMLElement | null
            )?.focus()
          );
          return;
        }
        // Esc in a box you're typing in is for that, not the panel.
        const active = document.activeElement;
        if (!inPad && active instanceof HTMLInputElement) return;
        // An opened bundle closes first.
        if (openNow.current) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setOpenBundle(null);
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [setOpen]);

  // Keeps track of the panel's width and the Desk page's length.
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => {
      if (canvas.current) setWidth(canvas.current.clientWidth);
      const l = list.current;
      if (l) setBar(Math.max(0, l.offsetWidth - l.clientWidth - l.clientLeft));
      const sheet = document.querySelector(".desk-page .sheet");
      // A hidden Desk measures 0: keep the length it had.
      if (sheet && sheet.scrollHeight > 0) setPageHeight(sheet.scrollHeight);
    });
    if (canvas.current) watch.observe(canvas.current);
    const sheet = document.querySelector(".desk-page .sheet");
    if (sheet) watch.observe(sheet);
    return () => watch.disconnect();
  }, []);

  // Keeps attached Notes level with their paragraphs: measured again when the
  // Desk scrolls, changes size or its text changes. Away from the Desk they
  // stay where they were.
  const frame = useRef(0);
  function measure() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const { open, onDesk, notes } = now.current;
      if (!open || !onDesk || !body.current) return;
      const top = body.current.getBoundingClientRect().top;
      const sheet = document.querySelector(".desk-page .sheet");
      const sheetTop = sheet ? sheet.getBoundingClientRect().top : 0;
      let moved = false;
      const next: Record<string, { top: number; height: number }> = {};
      for (const n of notes) {
        if (!n.pid || n.pid in next) continue;
        const shown = document.querySelector(`.desk-page .sheet [data-pid="${n.pid}"]`);
        if (shown) {
          const box = shown.getBoundingClientRect();
          next[n.pid] = { top: Math.round(box.top - top), height: Math.round(box.height) };
          const at = Math.round(box.top - sheetTop);
          if (sheet && pageAt.get(n.pid) !== at) {
            pageAt.set(n.pid, at);
            moved = true;
          }
        }
      }
      if (moved) setMarks((m) => m + 1);
      setLevels((old) => {
        const merged = { ...old, ...next };
        const same =
          Object.keys(merged).length === Object.keys(old).length &&
          Object.keys(merged).every(
            (k) => merged[k].top === old[k]?.top && merged[k].height === old[k]?.height
          );
        return same ? old : merged;
      });
    });
  }
  useEffect(() => {
    onDeskChange = measure;
    const page = document.querySelector(".desk-page");
    page?.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const watch = new ResizeObserver(measure);
    const sheet = document.querySelector(".desk-page .sheet");
    if (sheet) watch.observe(sheet);
    return () => {
      if (onDeskChange === measure) onDeskChange = () => {};
      page?.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      watch.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, []);
  useEffect(measure, [notes, open, onDesk]);

  // Measures Notes' full heights (a shrunk one's hidden text included).
  useLayoutEffect(() => {
    const next: Record<string, number> = {};
    for (const n of notes) {
      const el = panel.current?.querySelector(`[data-note="${n.id}"]`) as HTMLElement | null;
      if (!el) continue;
      const text = el.querySelector(".note-text") as HTMLElement | null;
      const hidden = text ? text.scrollHeight - text.clientHeight : 0;
      next[n.id] = el.offsetHeight + Math.max(0, hidden);
    }
    const same =
      Object.keys(next).length === Object.keys(heights).length &&
      Object.keys(next).every((k) => next[k] === heights[k]);
    if (!same) setHeights(next);
  });

  // Attached Notes, by paragraph. Several on one paragraph make a bundle.
  const groups = new Map<string, Note[]>();
  for (const n of attached) groups.set(n.pid!, [...(groups.get(n.pid!) ?? []), n]);
  // How tall an attached Note (or bundle) may be: down to the bottom of its
  // paragraph, but never less than one line.
  const fitOf = (pid: string) => Math.max(LINE, levels[pid]?.height ?? LINE);
  // Where each attached Note sits: level with its paragraph (in an opened
  // bundle, under the ones before it). And the stretches of the panel's
  // left side they cover.
  const stacked: Record<string, number> = {};
  const covered: { top: number; bottom: number }[] = [];
  // Paragraphs not measured yet (the Desk not shown with the panel open since
  // WW started): their Notes line up from the top of the panel, one under
  // another, and stay there.
  let unmeasured = 0;
  for (const [pid, group] of groups) {
    let level = onDesk ? levels[pid]?.top : pageAt.get(pid);
    if (level === undefined) {
      level = unmeasured;
      unmeasured += fitOf(pid) + 4;
    }
    // Away from the Desk, attached Notes sit at their paragraph's place down
    // the page and scroll with the free ones, until you're back on the Desk.
    if (!onDesk) level -= padScroll;
    const fit = fitOf(pid);
    if (group.length > 1 && openBundle === pid) {
      let below = level;
      for (const n of group) {
        stacked[n.id] = below;
        below += (heights[n.id] ?? LINE) + 4;
      }
      covered.push({ top: level, bottom: below });
    } else {
      for (const n of group) stacked[n.id] = level;
      const tall = group.length > 1 ? fit : Math.min(fit, heights[group[0].id] ?? fit);
      covered.push({ top: level, bottom: level + tall });
    }
  }
  // A free Note on the left that an attached one would cover slides to the
  // right, and back once there's room.
  function slid(n: Note) {
    if (drag?.id === n.id) return false;
    if (EDGE + n.x * room >= EDGE + noteWidth + 4) return false;
    const top = n.y - padScroll;
    const bottom = top + (heights[n.id] ?? LINE);
    return covered.some((c) => c.top < bottom + 4 && c.bottom + 4 > top);
  }
  // Remembered down the canvas, for when it comes loose.
  const scrolled = list.current?.scrollTop ?? 0;
  for (const n of attached) shownAt.set(n.id, stacked[n.id] + scrolled);
  // How long the canvas is, for the markers (at least the panel's own height).
  const markHeight = Math.max(height, list.current?.clientHeight ?? 0);

  // Closing the panel finishes the Note being typed.
  useEffect(() => {
    if (!open) finish();
  }, [open]);

  // A new search starts from the first match.
  useEffect(() => setCurrent(-1), [needle]);

  // Done typing: an empty Note goes.
  function finish() {
    const { editing, notes } = now.current;
    if (!editing) return;
    setEditing(null);
    const note = notes.find((n) => n.id === editing);
    if (note && !note.text.trim()) {
      setNotes(notes.filter((n) => n.id !== editing));
    }
  }

  function remove(id: string) {
    const { notes, project } = now.current;
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    if (now.current.editing === id) setEditing(null);
    // Kept, so Ctrl+Z can bring it back (not if it's empty).
    if (note.text.trim()) {
      deleted.set(project, [...(deleted.get(project) ?? []), { kind: "delete", note }]);
    }
    setNotes(notes.filter((n) => n.id !== id));
    // Focus stays in the Scratchpad, so Ctrl+Z works straight away.
    if (panel.current?.contains(document.activeElement) || document.activeElement === document.body) {
      list.current?.focus({ preventScroll: true });
    }
  }

  // Puts the focus on a Note, once it shows.
  function focusNote(id: string) {
    requestAnimationFrame(() =>
      (
        panel.current?.querySelector(`[data-note="${id}"]`) as HTMLElement | null
      )?.focus({ preventScroll: true })
    );
  }

  function noteText(id: string) {
    return now.current.notes.find((n) => n.id === id)?.text ?? "";
  }

  // Ctrl+C on a Note (or in one, with nothing picked out) copies all of it.
  function copyKey(event: KeyboardEvent) {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !panel.current?.contains(active)) return;
    let text: string | null = null;
    if (active.dataset.note) {
      text = noteText(active.dataset.note);
    } else if (
      active instanceof HTMLTextAreaElement &&
      active.classList.contains("note-edit") &&
      active.selectionStart === active.selectionEnd &&
      now.current.editing
    ) {
      text = active.value;
    }
    if (text === null || !text.trim()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    copied = text;
    // Also for pasting in other places.
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  // Ctrl+V with the pointer over an empty spot: a copy of the copied Note.
  function pasteKey(event: KeyboardEvent) {
    const active = document.activeElement as HTMLElement | null;
    // Typing somewhere: that's for the text.
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active?.isContentEditable
    ) {
      return;
    }
    if (active && active !== document.body && !panel.current?.contains(active)) return;
    if (copied === null || !hover.current) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const note = newNote(hover.current.x, hover.current.y, copied);
    if (!note) return;
    setNotes([...now.current.notes, note]);
    focusNote(note.id);
  }

  // Ctrl+Z brings back the last Note deleted.
  function undoKey(event: KeyboardEvent) {
    const active = document.activeElement as HTMLElement | null;
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active?.isContentEditable
    ) {
      return;
    }
    if (active && active !== document.body && !panel.current?.contains(active)) return;
    const { project } = now.current;
    const gone = deleted.get(project) ?? [];
    event.preventDefault();
    event.stopImmediatePropagation();
    const last = gone.pop();
    if (!last) return;
    finish();
    if (last.kind === "jump") {
      // Back to where you were before jumping to a Note.
      setOpenBundle(null);
      if (list.current) list.current.scrollTop = last.padTop;
      const page = document.querySelector(".desk-page") as HTMLElement | null;
      if (page && last.deskTop !== undefined) page.scrollTop = last.deskTop;
      if (last.picked && now.current.notes.some((n) => n.id === last.picked)) {
        focusNote(last.picked);
      } else {
        list.current?.focus({ preventScroll: true });
      }
      return;
    }
    const note = last.note;
    setNotes([...now.current.notes.filter((n) => n.id !== note.id), note]);
    focusNote(note.id);
  }

  function change(id: string, text: string) {
    setNotes(now.current.notes.map((n) => (n.id === id ? { ...n, text } : n)));
  }

  // A Note at a spot on the screen (its top left corner a little above and
  // left of it).
  function newNote(clientX: number, clientY: number, text: string): Note | null {
    if (!canvas.current) return null;
    const { room, height } = now.current;
    const box = canvas.current.getBoundingClientRect();
    const left = clientX - box.left - EDGE - 12;
    const top = clientY - box.top - 12;
    return {
      id: crypto.randomUUID(),
      x: room ? Math.min(1, Math.max(0, left / room)) : 0,
      // Not below the end of the page.
      y: Math.round(Math.max(0, Math.min(top, Math.max(height, 200) - 40))),
      text,
    };
  }

  // A click on an empty spot: finishes any Note being typed, and lets go of
  // a selected Note.
  function pressCanvas(event: React.PointerEvent) {
    if (event.target !== canvas.current || event.button !== 0) return;
    event.preventDefault();
    if (now.current.editing) {
      finish();
      return;
    }
    list.current?.focus({ preventScroll: true });
  }

  // A double click on an empty spot starts a Note there.
  function doubleClickCanvas(event: React.MouseEvent) {
    if (event.target !== canvas.current || event.button !== 0) return;
    event.preventDefault();
    finish();
    const note = newNote(event.clientX, event.clientY, "");
    if (!note) return;
    setNotes([...now.current.notes, note]);
    setEditing(note.id);
  }

  // Moves the Note being dragged to follow the pointer.
  function dragTo(clientX: number, clientY: number) {
    const p = press.current;
    if (!p || !canvas.current || !body.current) return;
    const { room, height } = now.current;
    // An attached Note moves over the panel's visible part; a free one over
    // the canvas.
    const box = (p.attached ? body.current : canvas.current).getBoundingClientRect();
    const lowest = p.attached ? box.height - 30 : Math.max(height, 200) - 40;
    const left = Math.min(EDGE + room, Math.max(EDGE, clientX - box.left - p.grabX));
    const top = Math.min(lowest, Math.max(0, clientY - box.top - p.grabY));
    p.left = left;
    p.top = top;
    setDrag({ id: p.id, left, top });
    // Over a paragraph on the Desk: it would attach there.
    const found = paragraphAt(clientX, clientY);
    p.target = found?.dataset.pid;
    setTarget(found ? { pid: found.dataset.pid!, box: found.getBoundingClientRect() } : null);
  }

  // The Desk paragraph under the pointer, if it's outside the panel.
  function paragraphAt(clientX: number, clientY: number): HTMLElement | null {
    if (!now.current.onDesk || !panel.current) return null;
    const own = panel.current.getBoundingClientRect();
    if (clientX >= own.left) return null;
    for (const el of document.elementsFromPoint(clientX, clientY)) {
      const found = (el as HTMLElement).closest?.(
        ".desk-page .sheet .ProseMirror [data-pid]"
      ) as HTMLElement | null;
      if (found) return found;
    }
    return null;
  }

  // Unlinks an attached Note: it stays where it shows, free to move.
  function detach(id: string) {
    const top = stackedNow.current[id] ?? 0;
    const scroll = list.current?.scrollTop ?? 0;
    setNotes(
      now.current.notes.map((m) =>
        m.id === id
          ? { ...m, pid: undefined, prev: undefined, x: 0, y: Math.max(0, Math.round(top + scroll)) }
          : m
      )
    );
    focusNote(id);
  }

  // While dragging near the top or bottom of the panel, it scrolls.
  function edgeScroll() {
    const p = press.current;
    if (!p || !p.moved || p.attached) return;
    const el = list.current;
    if (el) {
      const box = el.getBoundingClientRect();
      const zone = 40;
      let step = 0;
      if (p.lastY < box.top + zone) step = -Math.ceil((box.top + zone - p.lastY) / 4);
      else if (p.lastY > box.bottom - zone)
        step = Math.ceil((p.lastY - (box.bottom - zone)) / 4);
      if (step) {
        const before = el.scrollTop;
        el.scrollTop += step;
        if (el.scrollTop !== before) dragTo(p.lastX, p.lastY);
      }
    }
    requestAnimationFrame(edgeScroll);
  }

  // Shows a Note's text with the search words picked out.
  function marked(text: string) {
    if (!needle) return text;
    const parts: React.ReactNode[] = [];
    const lower = text.toLowerCase();
    let at = 0;
    for (;;) {
      const i = lower.indexOf(needle, at);
      if (i < 0) break;
      if (i > at) parts.push(text.slice(at, i));
      parts.push(<mark key={i}>{text.slice(i, i + needle.length)}</mark>);
      at = i + needle.length;
    }
    parts.push(text.slice(at));
    return parts;
  }

  // Enter in the search box: shows the next matching Note (Shift+Enter, the
  // one before).
  function goToMatch(step: number) {
    if (!matches.length) return;
    const next = (current + step + matches.length) % matches.length;
    setCurrent(next);
    const note = matches[next];
    const shown = note.pid
      ? document.querySelector(`.desk-page .sheet [data-pid="${note.pid}"]`)
      : null;
    const page = document.querySelector(".desk-page") as HTMLElement | null;
    if (note.pid && notes.filter((m) => m.pid === note.pid).length > 1) {
      setOpenBundle(note.pid);
    }
    if (note.pid && shown && page && onDesk) {
      // An attached Note: the Desk scrolls to its paragraph (the cursor
      // stays where it is).
      const at = shown.getBoundingClientRect().top - page.getBoundingClientRect().top;
      page.scrollTop += at - page.clientHeight / 3;
    } else if (!note.pid) {
      (
        panel.current?.querySelector(`[data-note="${note.id}"]`) as HTMLElement | null
      )?.scrollIntoView({ block: "center" });
    }
  }
  const currentId = matches[current]?.id ?? null;

  // A click on a marker: goes straight to its Note and picks it out (an
  // attached Note on the Desk: the Desk scrolls to its paragraph). Ctrl+Z
  // goes back.
  function jumpTo(n: Note) {
    const l = list.current;
    if (!l) return;
    const page = document.querySelector(".desk-page") as HTMLElement | null;
    const { project } = now.current;
    deleted.set(project, [
      ...(deleted.get(project) ?? []),
      {
        kind: "jump",
        padTop: l.scrollTop,
        deskTop: onDesk && page ? page.scrollTop : undefined,
        picked: picked && !picked.startsWith("group:") ? picked : null,
      },
    ]);
    finish();
    const shown = n.pid
      ? document.querySelector(`.desk-page .sheet [data-pid="${n.pid}"]`)
      : null;
    if (n.pid && onDesk && shown && page) {
      const at = shown.getBoundingClientRect().top - page.getBoundingClientRect().top;
      page.scrollTop += at - page.clientHeight / 3;
    } else {
      const y = n.pid ? stacked[n.id] + l.scrollTop : n.y;
      l.scrollTop = y - l.clientHeight / 3;
    }
    if (n.pid && notes.filter((m) => m.pid === n.pid).length > 1) setOpenBundle(n.pid);
    focusNote(n.id);
  }

  // A Note picked in the Project search: the panel has just opened, so it
  // waits a moment to be laid out.
  useEffect(() => {
    if (!show) return;
    const timer = window.setTimeout(() => {
      const n = now.current.notes.find((x) => x.id === show.id);
      if (n) jumpTo(n);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.n]);

  // Several Notes on one paragraph: a box saying how many, with the first
  // line of each. A click opens it out.
  function bundleBox(pid: string, group: Note[]) {
    const level = stacked[group[0].id];
    return (
      <div
        key={"bundle-" + pid}
        data-group={pid}
        className={
          "note attached note-bundle" +
          (needle && !group.some((n) => matches.includes(n)) ? " faded" : "") +
          (group.some((n) => n.id === currentId) ? " current" : "")
        }
        style={{ left: EDGE, top: level, width: noteWidth, ["--fit" as string]: fitOf(pid) + "px" }}
        tabIndex={0}
        title="Click to open"
        onClick={() => {
          finish();
          setOpenBundle(pid);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target === event.currentTarget) {
            event.preventDefault();
            setOpenBundle(pid);
          }
        }}
      >
        <div className="note-text">
          <strong>{group.length} Notes</strong>
          {group.map((n) => (
            <div key={n.id} className="bundle-line">
              {n.text.trim().split("\n")[0]}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // An opened bundle closes when you press anywhere outside it.
  useEffect(() => {
    if (!openBundle) return;
    function away(event: PointerEvent) {
      const t = event.target as HTMLElement;
      if (t.closest?.(`[data-group="${openBundle}"]`)) return;
      setOpenBundle(null);
    }
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [openBundle]);
  const openNow = useRef(openBundle);
  openNow.current = openBundle;
  const stackedNow = useRef(stacked);
  stackedNow.current = stacked;

  // One Note, free or attached.
  function noteBox(n: Note) {
    const isAttached = !!n.pid;
    const dragging = drag?.id === n.id;
    const group = isAttached ? groups.get(n.pid!) ?? [] : [];
    const solo = isAttached && group.length === 1;
    const fit = isAttached ? fitOf(n.pid!) : 0;
    return (
            <div
              key={n.id}
              data-note={n.id}
              data-group={isAttached ? n.pid : undefined}
              className={
                "note" +
                (isAttached ? " attached" : "") +
                (solo ? " solo" : "") +
                (isAttached && !solo ? " in-bundle" : "") +
                (solo && (heights[n.id] ?? 0) > fit + 1 ? " cut" : "") +
                (!isAttached && slid(n) ? " slid" : "") +
                (editing === n.id ? " editing" : "") +
                (dragging ? " dragging" : "") +
                (needle && editing !== n.id && !matches.includes(n) ? " faded" : "") +
                (currentId === n.id ? " current" : "")
              }
              style={{
                left: dragging
                  ? drag!.left
                  : isAttached
                  ? EDGE
                  : slid(n)
                  ? EDGE + room
                  : EDGE + n.x * room,
                ["--fit" as string]: fit + "px",
                top: dragging ? drag!.top : isAttached ? stacked[n.id] : n.y,
                width: noteWidth,
              }}
              tabIndex={editing === n.id ? undefined : 0}
              onMouseDown={(event) => {
                // While typing, a press on the Note's edge keeps the cursor.
                if (editing === n.id && event.target === event.currentTarget) {
                  event.preventDefault();
                }
              }}
              onPointerDown={(event) => {
                // A finished Note can be dragged.
                if (editing === n.id || event.button !== 0) return;
                if ((event.target as HTMLElement).closest(".note-delete, .note-detach")) return;
                event.preventDefault();
                // Picked out at once, so its Unlink button shows.
                event.currentTarget.focus({ preventScroll: true });
                const box = event.currentTarget.getBoundingClientRect();
                press.current = {
                  id: n.id,
                  x: event.clientX,
                  y: event.clientY,
                  grabX: event.clientX - box.left,
                  grabY: event.clientY - box.top,
                  moved: false,
                  lastX: event.clientX,
                  lastY: event.clientY,
                  attached: isAttached,
                };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const p = press.current;
                if (!p || p.id !== n.id) return;
                p.lastX = event.clientX;
                p.lastY = event.clientY;
                if (!p.moved) {
                  if (Math.hypot(event.clientX - p.x, event.clientY - p.y) < 4) return;
                  p.moved = true;
                  requestAnimationFrame(edgeScroll);
                }
                dragTo(event.clientX, event.clientY);
              }}
              onPointerUp={() => {
                const p = press.current;
                if (!p || p.id !== n.id) return;
                press.current = null;
                if (!p.moved) return;
                dragged.current = true;
                // In case no click follows.
                window.setTimeout(() => (dragged.current = false));
                setDrag(null);
                setTarget(null);
                const { room } = now.current;
                if (p.target) {
                  // Dropped on a Desk paragraph: attached to it.
                  setNotes(
                    now.current.notes.map((m) =>
                      m.id === n.id ? { ...m, pid: p.target, prev: undefined } : m
                    )
                  );
                } else if (p.attached) {
                  // An attached Note dropped in the panel stays attached
                  // (Unlink frees it).
                } else if (p.left !== undefined && p.top !== undefined) {
                  // Dropped in the panel: where it was let go.
                  const d = { left: p.left, top: p.top };
                  setNotes(
                    now.current.notes.map((m) =>
                      m.id === n.id
                        ? {
                            ...m,
                            pid: undefined,
                            prev: undefined,
                            x: room ? Math.min(1, Math.max(0, (d.left - EDGE) / room)) : 0,
                            y: Math.round(d.top),
                          }
                        : m
                    )
                  );
                }
                focusNote(n.id);
              }}
              onPointerCancel={() => {
                press.current = null;
                setDrag(null);
                setTarget(null);
              }}
              onClick={(event) => {
                // The end of a drag, not a click.
                if (dragged.current) {
                  dragged.current = false;
                  return;
                }
                // One click picks the Note out (Delete then removes it).
                if (editing !== n.id) {
                  finish();
                  (event.currentTarget as HTMLElement).focus({ preventScroll: true });
                }
              }}
              onDoubleClick={(event) => {
                if ((event.target as HTMLElement).closest(".note-delete, .note-detach")) return;
                // A double click opens it for typing.
                if (editing !== n.id) {
                  finish();
                  setEditing(n.id);
                }
              }}
              onKeyDown={(event) => {
                if (editing === n.id || event.target !== event.currentTarget) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  setEditing(n.id);
                } else if (event.key === "Delete") {
                  event.preventDefault();
                  remove(n.id);
                }
              }}
            >
              {editing === n.id ? (
                <Editing
                  text={n.text}
                  onChange={(text) => change(n.id, text)}
                  onLeave={finish}
                />
              ) : (
                <div className="note-text">{marked(n.text)}</div>
              )}
              {editing !== n.id && isAttached && (
                <button
                  className="note-detach"
                  title="Unlink from its paragraph"
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    detach(n.id);
                  }}
                >
                  Unlink
                </button>
              )}
              {editing !== n.id && (
                <button
                  className="note-delete"
                  title="Delete Note (or select it and press Delete)"
                  aria-label="Delete Note"
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    remove(n.id);
                  }}
                >
                  ×
                </button>
              )}
            </div>
    );
  }

  return (
    <div
      ref={panel}
      onFocus={notePicked}
      onBlur={notePicked}
      className={
        "scratchpad" + (open ? " open" : "") + (onDesk ? " on-desk" : "") + (deskBar ? "" : " no-bar")
      }
    >
      <div className="scratch-search" role="search" inert={!open}>
        <input
          ref={searchBox}
          type="text"
          placeholder="Find Notes" title="Find Notes (Ctrl+F while in the Scratchpad)"
          aria-label="Find Notes"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              goToMatch(event.shiftKey ? -1 : 1);
            } else if (event.key === "Escape") {
              // Esc clears the search; with nothing in it, closes the panel.
              event.preventDefault();
              event.stopPropagation();
              if (query) setQuery("");
              else {
                searchBox.current?.blur();
                setOpen(false);
              }
            }
          }}
        />
        {needle && (
          <span className="scratch-count">
            {matches.length
              ? (current >= 0 ? current + 1 + " of " : "") + matches.length
              : "None"}
          </span>
        )}
      </div>
      <div
        ref={body}
        className="scratch-body"
        // Out of reach by Tab while it's tucked away.
        inert={!open}
        onPointerDown={(event) => {
          // A press outside the Note being typed finishes it.
          const id = now.current.editing;
          if (!id) return;
          const target = event.target as HTMLElement;
          if (target.closest(`[data-note="${id}"]`)) return;
          if (target === canvas.current) return;
          finish();
        }}
      >
        <div
          ref={list}
          className="scratch-list"
          role="region"
          aria-label="Scratchpad"
          tabIndex={-1}
          onScroll={() => {
            // Kept up to date for Notes that come loose.
            const scroll = list.current?.scrollTop ?? 0;
            setPadScroll(scroll);
            for (const n of now.current.notes) {
              if (n.pid && n.id in stackedNow.current) {
                shownAt.set(n.id, stackedNow.current[n.id] + scroll);
              }
            }
          }}
        >
          <div
            ref={canvas}
            className="scratch-canvas"
            style={{ height }}
            onPointerDown={pressCanvas}
            onDoubleClick={doubleClickCanvas}
            onPointerMove={(event) => {
              hover.current =
                event.target === canvas.current
                  ? { x: event.clientX, y: event.clientY }
                  : null;
            }}
            onPointerLeave={() => (hover.current = null)}
          >
            {free.map(noteBox)}
          </div>
        </div>
        {/* Attached Notes: level with their paragraphs, not scrolling with
            the panel. */}
        {/* Where the Notes are, at a glance: marks beside the scroll bar,
            blue for attached Notes, yellow for free ones. */}
        <div className="scratch-marks" style={{ right: bar }} aria-hidden="true">
          {notes.map((n) => {
            // An attached Note whose paragraph hasn't been measured yet:
            // where it shows in the panel.
            const at = n.pid ? pageAt.get(n.pid) ?? (stacked[n.id] ?? 0) + scrolled : n.y;
            if (!markHeight) return null;
            const pct = Math.min(100, Math.max(0, (at / markHeight) * 100));
            return (
              <div
                key={n.id}
                className={
                  "scratch-mark" +
                  (n.pid ? " pinned" : "") +
                  (picked === n.id || (n.pid && picked === "group:" + n.pid) ? " picked" : "")
                }
                style={{ top: pct + "%", transform: `translateY(-${pct}%)` }}
                title={n.text.trim().split("\n")[0]}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => jumpTo(n)}
              />
            );
          })}
        </div>
        <div className="scratch-attached">
          {[...groups].map(([pid, group]) =>
            group.length > 1 && openBundle !== pid ? bundleBox(pid, group) : group.map(noteBox)
          )}
        </div>
      </div>
      {target &&
        createPortal(
          <div
            className="pad-target"
            style={{
              left: target.box.left - 4,
              top: target.box.top - 2,
              width: target.box.width + 8,
              height: target.box.height + 4,
            }}
          />,
          document.body
        )}
      <button
        className="scratch-tab"
        title="Scratchpad (Ctrl+])"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            finish();
            setOpen(false);
          } else if (!disabled) {
            setOpen(true);
          }
        }}
      >
        Scratchpad
      </button>
    </div>
  );
}

// The box you type a Note in. It grows to fit the text.
function Editing({
  text,
  onChange,
  onLeave,
}: {
  text: string;
  onChange: (text: string) => void;
  // Focus went somewhere else in WW.
  onLeave: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [text]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    // The cursor goes at the end.
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={box}
      className="note-edit"
      aria-label="Note"
      rows={1}
      value={text}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        // Not when WW itself loses focus (another window, say).
        window.setTimeout(() => {
          if (document.hasFocus() && document.activeElement !== box.current) onLeave();
        });
      }}
    />
  );
}