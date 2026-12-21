// Spelling and grammar, checked by Harper on this computer (nothing is sent
// anywhere). Used by the Writer's Desk and by the text box of each article.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { TextareaHTMLAttributes } from "react";
import { WorkerLinter, Dialect, SuggestionKind } from "harper.js";
import type { Lint } from "harper.js";
import { binary } from "harper.js/binary";
import { Extension } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { indexAtPoint, wordAround } from "./words";
import type { EditorView } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";

export const DIALECTS = ["British", "American", "Australian", "Canadian", "Indian"] as const;
export type DialectName = (typeof DIALECTS)[number];

// Each Project's choices, from the ABC button.
export interface SpellSettings {
  underline: boolean;
  grammar: boolean;
  dialect: DialectName;
  // Names in the Project's articles count as correct.
  names: boolean;
  // Offers word list words with special letters while typing.
  autocomplete: boolean;
}
export const SPELL_DEFAULTS: SpellSettings = {
  underline: true,
  grammar: true,
  dialect: "British",
  names: false,
  autocomplete: false,
};

export function readSpellSettings(saved: string | undefined): SpellSettings {
  try {
    const got = saved ? JSON.parse(saved) : {};
    return {
      underline: typeof got.underline === "boolean" ? got.underline : SPELL_DEFAULTS.underline,
      grammar: typeof got.grammar === "boolean" ? got.grammar : SPELL_DEFAULTS.grammar,
      dialect: DIALECTS.includes(got.dialect) ? got.dialect : SPELL_DEFAULTS.dialect,
      names: typeof got.names === "boolean" ? got.names : SPELL_DEFAULTS.names,
      autocomplete:
        typeof got.autocomplete === "boolean" ? got.autocomplete : SPELL_DEFAULTS.autocomplete,
    };
  } catch {
    return { ...SPELL_DEFAULTS };
  }
}

export interface SpellContext {
  project: string;
  settings: SpellSettings;
  // The Project's word list, as typed.
  words?: string[];
  // Words that count as correct (see wordKey): the word list, and article
  // names when that's ticked.
  known?: Set<string>;
  addWord?: (word: string) => void;
}

// A word without any "'s" on the end, as typed: what's added to a word list.
export const bareWord = (word: string) => word.replace(/['\u2019]s$/i, "");
// How a word is looked up in a word list: capitals don't matter.
export const wordKey = (word: string) => bareWord(word).toLowerCase();

// Single words in a name or list, hyphenated ones also in parts.
export function wordsIn(text: string): string[] {
  const words: string[] = [];
  for (const word of text.split(/[^\p{L}\p{M}\p{N}'\u2019-]+/u)) {
    const clean = word.replace(/^['\u2019-]+|['\u2019-]+$/g, "");
    if (!/\p{L}/u.test(clean)) continue;
    words.push(clean);
    if (clean.includes("-")) words.push(...clean.split("-").filter(Boolean));
  }
  return words;
}

// A word in plain letters, for matching: \u00E6 as ae, accents dropped.
const PLAIN: Record<string, string> = {
  "\u00E6": "ae", "\u0153": "oe", "\u00F8": "o", "\u00F0": "d", "\u00FE": "th",
  "\u00DF": "ss", "\u0142": "l", "\u0111": "d", "\u0131": "i",
};
export function plainLetters(word: string): string {
  return word
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u00E6\u0153\u00F8\u00F0\u00FE\u00DF\u0142\u0111\u0131]/g, (c) => PLAIN[c]);
}

// ---- Autocomplete ----

// The word list word to offer for the letters just typed, if any: only words
// with special letters, matched in plain letters ("bra" finds Bræn) once three
// are typed. ghost is what shows in grey: the rest of the word, or the whole
// word after an arrow when the letters typed differ from it.
export function completionFor(before: string, words: string[]) {
  const found = /[\p{L}\p{M}]+$/u.exec(before);
  if (!found) return null;
  const typed = found[0];
  const plain = plainLetters(typed);
  if (plain.length < 3) return null;
  const word = words
    .filter(
      (w) =>
        /[^\u0000-\u007F]/.test(w) &&
        !/[\s'\u2019-]/.test(w) &&
        plainLetters(w).startsWith(plain) &&
        w.toLowerCase() !== typed.toLowerCase()
    )
    .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!word) return null;
  const ghost = word.toLowerCase().startsWith(typed.toLowerCase())
    ? word.slice(typed.length)
    : "\u2009\u2192\u2009" + word;
  return { typed, word, ghost };
}

interface Offer {
  from: number;
  to: number;
  word: string;
  ghost: string;
}

export const autoKey = new PluginKey<Offer | null>("autocomplete");

// The Desk's autocomplete. Tab takes the word; any other key ignores it.
export const Autocomplete = Extension.create<{ context: () => SpellContext }>({
  name: "autocomplete",
  // Before the lists' own Tab.
  priority: 1000,
  addOptions() {
    return {
      context: () => ({ project: "", settings: SPELL_DEFAULTS }),
    };
  },
  addProseMirrorPlugins() {
    const context = () => this.options.context();
    return [
      new Plugin<Offer | null>({
        key: autoKey,
        state: {
          init: () => null,
          apply(tr, old, _before, state) {
            if (tr.getMeta(autoKey) === "clear") return null;
            if (!tr.docChanged) return tr.selectionSet ? null : old;
            const ctx = context();
            const { selection } = state;
            if (!ctx.settings.autocomplete || !selection.empty) return null;
            const $at = selection.$from;
            const block = $at.parent;
            if (!block.isTextblock) return null;
            const at = $at.parentOffset;
            const next = block.textBetween(at, Math.min(block.content.size, at + 1), "\n", "\n");
            if (/[\p{L}\p{M}]/u.test(next)) return null;
            const before = block.textBetween(Math.max(0, at - 60), at, "\n", "\n");
            const hit = completionFor(before, ctx.words ?? []);
            if (!hit) return null;
            return {
              from: selection.from - hit.typed.length,
              to: selection.from,
              word: hit.word,
              ghost: hit.ghost,
            };
          },
        },
        props: {
          decorations(state) {
            const offer = autoKey.getState(state);
            if (!offer) return null;
            return DecorationSet.create(state.doc, [
              Decoration.widget(
                offer.to,
                () => {
                  const ghost = document.createElement("span");
                  ghost.className = "auto-ghost";
                  ghost.textContent = offer.ghost;
                  return ghost;
                },
                { side: 1, key: "auto:" + offer.ghost }
              ),
            ]);
          },
          handleKeyDown(view, event) {
            const offer = autoKey.getState(view.state);
            if (!offer) return false;
            if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey &&
                !event.altKey && !event.metaKey) {
              // Its own step, so Ctrl+Z puts back just what was typed.
              view.dispatch(
                closeHistory(view.state.tr)
                  .insertText(offer.word, offer.from, offer.to)
                  .setMeta(autoKey, "clear")
              );
              return true;
            }
            if (event.key === "Escape") {
              view.dispatch(view.state.tr.setMeta(autoKey, "clear"));
              return true;
            }
            return false;
          },
        },
      }),
    ];
  },
});

// How many letters differ (added, dropped or changed).
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    row = next;
  }
  return row[b.length];
}

// Words from the word list that look like a misspelling of this one.
function listFixes(flag: Flag, words: string[]): Fix[] {
  const typed = plainLetters(bareWord(flag.problem));
  const most = typed.length <= 4 ? 1 : 2;
  const ending = flag.problem.slice(bareWord(flag.problem).length);
  return words
    .map((word) => ({ word, d: distance(typed, plainLetters(word)) }))
    .filter(({ word, d }) => d <= most && word !== bareWord(flag.problem))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3)
    .map(({ word }) => ({ kind: "replace" as const, text: word + ending }));
}

export interface Fix {
  kind: "replace" | "remove" | "after";
  text: string;
}

// A problem found in one paragraph. start and end count from the paragraph's
// start, in the same units as JavaScript strings.
export interface Flag {
  start: number;
  end: number;
  spelling: boolean;
  problem: string;
  message: string;
  fixes: Fix[];
}

// Kinds that are about style rather than spelling or grammar: not shown.
const NOT_SHOWN = new Set(["Readability", "Style", "Enhancement"]);
const SPELLING = new Set(["Spelling", "Typo"]);

// One checker per kind of English, started the first time it's needed.
const linters = new Map<DialectName, Promise<WorkerLinter>>();
function linterFor(dialect: DialectName) {
  let made = linters.get(dialect);
  if (!made) {
    made = (async () => {
      // The page's own copy loads first; loading both at once can fail.
      // Loading is tried three times.
      let linter: WorkerLinter | null = null;
      for (let tries = 1; !linter; tries++) {
        try {
          await binary.setup();
          const made = new WorkerLinter({ binary, dialect: Dialect[dialect] });
          await made.setup();
          linter = made;
        } catch (error) {
          if (tries >= 3) throw error;
          await new Promise((wait) => setTimeout(wait, 1000));
        }
      }
      const config = await linter.getLintConfig();
      await linter.setLintConfig({ ...config, LongSentences: false });
      return linter;
    })();
    made.catch(() => linters.delete(dialect));
    linters.set(dialect, made);
  }
  return made;
}

// What each paragraph was found to hold, so unchanged text isn't checked again.
const found = new Map<string, Flag[]>();
const keyOf = (dialect: DialectName, text: string) => dialect + "\u0001" + text;

// undefined: not checked yet.
export function cached(dialect: DialectName, text: string): Flag[] | undefined {
  if (!/\p{L}/u.test(text)) return [];
  return found.get(keyOf(dialect, text));
}

function toFlag(lint: Lint, offset: number): Flag {
  const span = lint.span();
  const kind = lint.lint_kind();
  return {
    start: span.start - offset,
    end: span.end - offset,
    spelling: SPELLING.has(kind),
    problem: lint.get_problem_text(),
    message: lint.message(),
    fixes: lint.suggestions().slice(0, 5).map((s) => ({
      kind:
        s.kind() === SuggestionKind.Remove
          ? "remove"
          : s.kind() === SuggestionKind.InsertAfter
            ? "after"
            : "replace",
      text: s.get_replacement_text(),
    })),
  };
}

const checking = new Map<string, Promise<void>>();

// Checks the paragraphs not checked yet, a batch at a time. False if the
// checker couldn't start: it tries again after the next change.
export async function check(dialect: DialectName, texts: string[]): Promise<boolean> {
  const waits: Promise<void>[] = [];
  const todo: string[] = [];
  for (const text of new Set(texts)) {
    if (cached(dialect, text) !== undefined) continue;
    const busy = checking.get(keyOf(dialect, text));
    if (busy) waits.push(busy);
    else todo.push(text);
  }
  const batches: string[][] = [];
  let size = 0;
  for (const text of todo) {
    if (!batches.length || size > 20000) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(text);
    size += text.length + 2;
  }
  for (const batch of batches) {
    const run = (async () => {
      const results: Flag[][] = batch.map(() => []);
      let worked = true;
      try {
        const linter = await linterFor(dialect);
        const lints = await linter.lint(batch.join("\n\n"), { language: "plaintext" });
        const starts: number[] = [];
        let at = 0;
        for (const text of batch) {
          starts.push(at);
          at += text.length + 2;
        }
        for (const lint of lints) {
          if (NOT_SHOWN.has(lint.lint_kind())) continue;
          const span = lint.span();
          let i = starts.length - 1;
          while (i > 0 && starts[i] > span.start) i--;
          if (span.end > starts[i] + batch[i].length) continue;
          results[i].push(toFlag(lint, starts[i]));
        }
      } catch (error) {
        console.error("Spellcheck failed:", error);
        worked = false;
      }
      batch.forEach((text, i) => {
        if (worked) found.set(keyOf(dialect, text), results[i]);
        checking.delete(keyOf(dialect, text));
      });
      if (found.size > 50000) found.clear();
    })();
    batch.forEach((text) => checking.set(keyOf(dialect, text), run));
    waits.push(run);
  }
  await Promise.all(waits);
  return texts.every((text) => cached(dialect, text) !== undefined);
}

// Ignore: lasts until WW closes, for that Project only. A spelling is ignored
// everywhere in the Project; a grammar note only where the same words recur.
const ignores = new Map<string, Set<string>>();
const ignoreKey = (flag: Flag) =>
  flag.spelling
    ? "s\u0001" + flag.problem.toLowerCase()
    : "g\u0001" + flag.problem.toLowerCase() + "\u0001" + flag.message;

const listeners = new Set<() => void>();
export function onSpellChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
// Redraws the underlines, after a change of settings or an Ignore.
export function spellChanged() {
  listeners.forEach((listener) => listener());
}

export function ignore(project: string, flag: Flag) {
  let set = ignores.get(project);
  if (!set) ignores.set(project, (set = new Set()));
  set.add(ignoreKey(flag));
  spellChanged();
}

// The flags that show, given the Project's settings and Ignores.
export function shown(flags: Flag[], context: SpellContext): Flag[] {
  const { settings } = context;
  if (!settings.underline) return [];
  const ignored = ignores.get(context.project);
  const known = context.known;
  return flags.filter(
    (flag) =>
      (flag.spelling || settings.grammar) &&
      !ignored?.has(ignoreKey(flag)) &&
      !(flag.spelling && known?.has(wordKey(flag.problem)))
  );
}

// ---- The Writer's Desk ----

interface Block {
  pos: number;
  text: string;
}

// Each paragraph's text, and where it starts. Anything that isn't text (a
// line break) stands in as one character, as it takes one place.
function blocksOf(doc: PMNode): Block[] {
  const blocks: Block[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    node.forEach((child) => {
      text += child.isText ? child.text! : "\n";
    });
    blocks.push({ pos: pos + 1, text });
    return false;
  });
  return blocks;
}

export const spellKey = new PluginKey<DecorationSet>("spelling");

export const Spelling = Extension.create<{ context: () => SpellContext }>({
  name: "spelling",
  addOptions() {
    return {
      context: () => ({ project: "", settings: SPELL_DEFAULTS }),
    };
  },
  addProseMirrorPlugins() {
    const context = () => this.options.context();
    return [
      new Plugin<DecorationSet>({
        key: spellKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const fresh = tr.getMeta(spellKey) as DecorationSet | undefined;
            if (fresh) return fresh;
            return tr.docChanged ? old.map(tr.mapping, tr.doc) : old;
          },
        },
        props: {
          decorations: (state) => spellKey.getState(state),
        },
        view(view) {
          let timer = 0;
          let alive = true;
          const draw = () => {
            if (!alive || view.isDestroyed) return;
            const ctx = context();
            const { dialect } = ctx.settings;
            const doc = view.state.doc;
            const blocks = blocksOf(doc);
            const missing: string[] = [];
            const decorations: Decoration[] = [];
            for (const block of blocks) {
              const flags = cached(dialect, block.text);
              if (flags === undefined) {
                if (ctx.settings.underline) missing.push(block.text);
                continue;
              }
              for (const flag of shown(flags, ctx)) {
                decorations.push(
                  Decoration.inline(
                    block.pos + flag.start,
                    block.pos + flag.end,
                    { class: flag.spelling ? "spell-bad" : "grammar-bad" },
                    { flag }
                  )
                );
              }
            }
            view.dispatch(
              view.state.tr
                .setMeta(spellKey, DecorationSet.create(doc, decorations))
                .setMeta("addToHistory", false)
            );
            if (missing.length) {
              check(dialect, missing).then((done) => done && later(0));
            }
          };
          const later = (ms: number) => {
            window.clearTimeout(timer);
            timer = window.setTimeout(draw, ms);
          };
          later(0);
          const off = onSpellChange(() => later(0));
          return {
            update(view, before) {
              if (view.state.doc !== before.doc) later(400);
            },
            destroy() {
              alive = false;
              window.clearTimeout(timer);
              off();
            },
          };
        },
      }),
    ];
  },
});

// The underlined problem at a place in the Desk's text, if any, and only if
// the text there hasn't changed since it was checked.
export function flagAt(state: EditorState, pos: number) {
  const set = spellKey.getState(state);
  if (!set) return null;
  for (const deco of set.find(pos, pos)) {
    const flag = (deco.spec as { flag?: Flag }).flag;
    if (!flag || pos < deco.from || pos > deco.to) continue;
    if (state.doc.textBetween(deco.from, deco.to) !== flag.problem) continue;
    return { from: deco.from, to: deco.to, flag };
  }
  return null;
}

export function applyFix(view: EditorView, from: number, to: number, fix: Fix) {
  const tr = view.state.tr;
  if (fix.kind === "remove") tr.delete(from, to);
  else if (fix.kind === "after") tr.insertText(fix.text, to);
  else tr.insertText(fix.text, from, to);
  view.dispatch(tr);
  view.focus();
}

// How a fix is named in the right-click menu.
export function fixLabel(fix: Fix, flag: Flag) {
  if (fix.kind === "remove") return `Remove “${flag.problem}”`;
  if (fix.kind === "after") return `Add “${fix.text}”`;
  return fix.text;
}

// ---- Text boxes (the article text) ----

// Layout properties the underline layer copies from its text box, so the
// words sit in exactly the same places.
const COPIED = [
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant",
  "lineHeight", "letterSpacing", "wordSpacing", "textIndent", "textTransform",
  "tabSize", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "direction", "textAlign",
] as const;

type AreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  value: string;
  spell: SpellContext;
  // "Look up" in the right-click menu: the word (start to end) in the box.
  onLookUp?: (box: HTMLTextAreaElement, start: number, end: number, at: { x: number; y: number }) => void;
};

// A text box with underlines. The underlines are drawn on a see-through
// layer behind it, laid out the same way.
export function SpellArea({ spell, className, value, onLookUp, ...rest }: AreaProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    start: number;
    end: number;
    // Missing when the word isn't underlined.
    flag?: Flag;
    // The word to look up.
    look?: [number, number];
    note?: string;
  } | null>(null);
  const { dialect, underline } = spell.settings;
  const lines = value.split("\n");
  const ghostBox = useRef<HTMLDivElement>(null);
  const [offer, setOffer] = useState<Offer | null>(null);

  // Looks for a word list word to offer, after typing.
  function suggest(box: HTMLTextAreaElement) {
    const at = box.selectionStart;
    if (!spell.settings.autocomplete || at !== box.selectionEnd || rest.readOnly ||
        /[\p{L}\p{M}]/u.test(box.value.charAt(at))) {
      setOffer(null);
      return;
    }
    const hit = completionFor(box.value.slice(Math.max(0, at - 60), at), spell.words ?? []);
    setOffer(hit ? { from: at - hit.typed.length, to: at, word: hit.word, ghost: hit.ghost } : null);
  }

  // The grey words sit where the cursor is, found on the layer behind.
  useLayoutEffect(() => {
    const layer = back.current;
    const ghost = ghostBox.current;
    const box = area.current;
    if (!offer || !layer || !ghost || !box) return;
    const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    let left = offer.to;
    let node: Node | null;
    while ((node = walk.nextNode())) {
      const length = node.textContent!.length;
      if (left <= length) break;
      left -= length;
    }
    if (!node) return;
    const range = document.createRange();
    range.setStart(node, left);
    range.collapse(true);
    const spot = range.getBoundingClientRect();
    const frame = layer.parentElement!.getBoundingClientRect();
    const style = getComputedStyle(box);
    ghost.style.font = style.font;
    ghost.style.left = spot.left - frame.left + "px";
    ghost.style.top = spot.top - frame.top + "px";
  });

  // Checks the lines not checked yet, once typing pauses.
  useEffect(() => {
    if (!underline) return;
    const missing = lines.filter((line) => cached(dialect, line) === undefined);
    if (!missing.length) return;
    const timer = window.setTimeout(() => {
      check(dialect, missing).then(redraw);
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, dialect, underline]);
  useEffect(() => onSpellChange(redraw), []);

  // Keeps the layer the same shape, place and scroll as the box.
  useLayoutEffect(() => {
    const box = area.current;
    const layer = back.current;
    if (!box || !layer) return;
    const fit = () => {
      const style = getComputedStyle(box);
      for (const name of COPIED) layer.style[name] = style[name];
      layer.style.left = box.offsetLeft + box.clientLeft + "px";
      layer.style.top = box.offsetTop + box.clientTop + "px";
      layer.style.width = box.clientWidth + "px";
      layer.style.height = box.clientHeight + "px";
      layer.scrollTop = box.scrollTop;
      layer.scrollLeft = box.scrollLeft;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    box.addEventListener("scroll", fit);
    return () => {
      watch.disconnect();
      box.removeEventListener("scroll", fit);
    };
  });

  // The layer's text: plain, with the problems wrapped to be underlined.
  const pieces: React.ReactNode[] = [];
  const spots: { start: number; end: number; flag: Flag }[] = [];
  let at = 0;
  lines.forEach((line, i) => {
    let done = 0;
    for (const flag of shown(cached(dialect, line) ?? [], spell)) {
      if (flag.start < done) continue;
      pieces.push(line.slice(done, flag.start));
      pieces.push(
        <span
          key={`${i}:${flag.start}`}
          data-spot={spots.length}
          className={flag.spelling ? "spell-bad" : "grammar-bad"}
        >
          {line.slice(flag.start, flag.end)}
        </span>
      );
      spots.push({ start: at + flag.start, end: at + flag.end, flag });
      done = flag.end;
    }
    pieces.push(line.slice(done) + (i < lines.length - 1 ? "\n" : " "));
    at += line.length + 1;
  });

  function openMenu(event: React.MouseEvent<HTMLTextAreaElement>) {
    rest.onContextMenu?.(event);
    if (rest.readOnly || !back.current) return;
    for (const el of back.current.querySelectorAll<HTMLElement>("[data-spot]")) {
      for (const rect of el.getClientRects()) {
        if (
          event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom
        ) {
          const spot = spots[Number(el.dataset.spot)];
          if (!spot || value.slice(spot.start, spot.end) !== spot.flag.problem) return;
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY, ...spot, look: lookSpan(spot.start) });
          return;
        }
      }
    }
    // Any other word: the menu with Look up.
    if (!onLookUp) return;
    const box = event.currentTarget;
    // A right-click doesn't move the cursor, so the word is found by place.
    const at = indexAtPoint(box, event.clientX, event.clientY);
    const look = at === null ? undefined : lookSpan(at);
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY, start: box.selectionStart, end: box.selectionEnd, look });
  }
  // What Look up looks up: the selection if it's short, else the word at.
  function lookSpan(at: number): [number, number] | undefined {
    const box = area.current;
    if (!box) return undefined;
    const { selectionStart: a, selectionEnd: b } = box;
    if (a !== b && b - a <= 40 && !/\n/.test(box.value.slice(a, b)) && at >= a && at <= b) return [a, b];
    return wordAround(box.value, at) ?? undefined;
  }

  // Changes go in as typing would, so Ctrl+Z undoes them.
  function type(start: number, end: number, text: string) {
    const box = area.current;
    if (!box) return;
    box.focus();
    box.setSelectionRange(start, end);
    if (text) document.execCommand("insertText", false, text);
    else document.execCommand("delete");
  }

  function fix(f: Fix) {
    if (!menu?.flag) return;
    if (f.kind === "remove") type(menu.start, menu.end, "");
    else if (f.kind === "after") type(menu.end, menu.end, f.text);
    else type(menu.start, menu.end, f.text);
    setMenu(null);
  }

  // The menu closes on a click elsewhere, Esc, or scrolling.
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && menuBox.current?.contains(event.target)) return;
      setMenu(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [menu]);

  const box = area.current;
  const selected = !!box && box.selectionStart !== box.selectionEnd;

  return (
    <div className={"spell-wrap" + (className ? " " + className : "")}>
      <div className="spell-back" ref={back} aria-hidden="true">
        {pieces}
      </div>
      <textarea
        {...rest}
        ref={area}
        value={value}
        spellCheck={false}
        onContextMenu={openMenu}
        onChange={(event) => {
          rest.onChange?.(event);
          suggest(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (offer && event.key === "Tab" && !event.shiftKey && !event.ctrlKey &&
              !event.altKey && !event.metaKey) {
            event.preventDefault();
            setOffer(null);
            type(offer.from, offer.to, offer.word);
            return;
          }
          if (offer && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setOffer(null);
            return;
          }
          if (offer && event.key !== "Shift") setOffer(null);
          rest.onKeyDown?.(event);
        }}
        onMouseDown={(event) => {
          setOffer(null);
          rest.onMouseDown?.(event);
        }}
        onBlur={(event) => {
          setOffer(null);
          rest.onBlur?.(event);
        }}
      />
      {offer && (
        <div className="auto-ghost auto-ghost-box" ref={ghostBox} aria-hidden="true">
          {offer.ghost}
        </div>
      )}
      {menu && (
        <div
          className="desk-menu"
          role="menu"
          ref={menuBox}
          style={{
            left: Math.min(menu.x, window.innerWidth - 220),
            top: Math.min(menu.y, window.innerHeight - 240),
          }}
          onMouseDown={(event) => event.preventDefault()}
        >
          {menu.flag && (
            <SpellChoices
              flag={menu.flag}
              spell={spell}
              onFix={fix}
              onIgnore={() => {
                ignore(spell.project, menu.flag!);
                setMenu(null);
              }}
              onClose={() => setMenu(null)}
            />
          )}
          {menu.look && onLookUp && (
            <button role="menuitem" onClick={() => {
              const [a, b] = menu.look!;
              setMenu(null);
              if (area.current) onLookUp(area.current, a, b, { x: menu.x, y: menu.y });
            }}>
              Look up “{shortWord(String(value).slice(menu.look[0], menu.look[1]))}” <span>Shift+F7</span>
            </button>
          )}
          {(menu.flag || menu.look) && <hr />}
          <button role="menuitem" disabled={!selected} onClick={() => {
            area.current?.focus();
            document.execCommand("cut");
            setMenu(null);
          }}>
            Cut <span>Ctrl+X</span>
          </button>
          <button role="menuitem" disabled={!selected} onClick={() => {
            area.current?.focus();
            document.execCommand("copy");
            setMenu(null);
          }}>
            Copy <span>Ctrl+C</span>
          </button>
          <button role="menuitem" onClick={async () => {
            const box = area.current;
            if (!box) return;
            try {
              const text = await navigator.clipboard.readText();
              type(box.selectionStart, box.selectionEnd, text);
              setMenu(null);
            } catch {
              setMenu((old) => old && { ...old, note: "Press Ctrl+V to paste." });
            }
          }}>
            Paste <span>Ctrl+V</span>
          </button>
          {menu.note && <p>{menu.note}</p>}
        </div>
      )}
    </div>
  );
}

// The top of a right-click menu on an underlined word: what's wrong, the
// suggested fixes, and Ignore.
export function SpellChoices({
  flag,
  spell,
  onFix,
  onIgnore,
  onClose,
}: {
  flag: Flag;
  spell: SpellContext;
  onFix: (fix: Fix) => void;
  onIgnore: () => void;
  onClose: () => void;
}) {
  // Look-alikes from the word list come first.
  const fixes = flag.spelling ? listFixes(flag, spell.words ?? []) : [];
  for (const fix of flag.fixes) {
    if (fixes.length >= 6) break;
    if (!fixes.some((f) => f.kind === fix.kind && f.text === fix.text)) fixes.push(fix);
  }
  return (
    <>
      {!flag.spelling && <p className="spell-note">{flag.message.replace(/`/g, "")}</p>}
      {fixes.map((fix, i) => (
        <button key={i} role="menuitem" className="spell-fix" onClick={() => onFix(fix)}>
          {fixLabel(fix, flag)}
        </button>
      ))}
      {!fixes.length && flag.spelling && <p>No suggestions</p>}
      {flag.spelling && spell.addWord && (
        <button role="menuitem" onClick={() => {
          spell.addWord!(bareWord(flag.problem));
          onClose();
        }}>
          Add to word list
        </button>
      )}
      <button role="menuitem" onClick={onIgnore}>
        Ignore
      </button>
      <hr />
    </>
  );
}

// ---- The word list box (from the ABC button) ----

export function WordListBox({
  words,
  others,
  onAdd,
  onRemove,
  onClose,
}: {
  words: string[];
  // Other Projects that have words, to import from.
  others: { id: string; name: string; words: string[] }[];
  onAdd: (words: string[]) => void;
  onRemove: (word: string) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [from, setFrom] = useState("");
  const [picks, setPicks] = useState<Set<string>>(() => new Set());
  const have = new Set(words.map(wordKey));
  const source = others.find((o) => o.id === from);
  const offered = source ? source.words.filter((w) => !have.has(wordKey(w))) : [];
  const show = useRef((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }).current;

  function add() {
    const list = wordsIn(typed);
    if (list.length) onAdd(list);
    setTyped("");
  }

  return (
    <dialog ref={show} className="word-list" onClose={onClose}>
      <p>
        <strong>Word list</strong> for this Project. These words are never
        underlined as misspelt.
      </p>
      <div className="word-add">
        <input
          aria-label="Add a word"
          placeholder="Add a word"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button onClick={add} disabled={!typed.trim()}>
          Add
        </button>
      </div>
      {words.length ? (
        <ul className="listing word-items">
          {words.map((word) => (
            <li key={word}>
              <span>{word}</span>
              <button
                title={`Remove ${word}`}
                aria-label={`Remove ${word}`}
                onClick={() => onRemove(word)}
              >
                {"×"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="word-empty">
          No words yet. Right-click an underlined word and choose "Add to word
          list", or type one above.
        </p>
      )}
      {others.length > 0 && (
        <div className="word-import">
          <label>
            Import from{" "}
            <select
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPicks(new Set());
              }}
            >
              <option value="">Choose a Project</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          {source &&
            (offered.length ? (
              <>
                <p>Tick the words to import.</p>
                <ul className="listing word-items">
                  {offered.map((word) => (
                    <li key={word}>
                      <label>
                        <input
                          type="checkbox"
                          checked={picks.has(word)}
                          onChange={(e) =>
                            setPicks((old) => {
                              const next = new Set(old);
                              if (e.target.checked) next.add(word);
                              else next.delete(word);
                              return next;
                            })
                          }
                        />
                        {word}
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="word-import-buttons">
                  <button title="Add the ticked words to this Project's word list"
                    disabled={!picks.size}
                    onClick={() => {
                      onAdd(offered.filter((w) => picks.has(w)));
                      setPicks(new Set());
                      setFrom("");
                    }}
                  >
                    Import ticked ({picks.size})
                  </button>
                  <button title="Add all these words to this Project's word list"
                    onClick={() => {
                      onAdd(offered);
                      setPicks(new Set());
                      setFrom("");
                    }}
                  >
                    Import all ({offered.length})
                  </button>
                </div>
              </>
            ) : (
              <p>Its words are all in this list already.</p>
            ))}
        </div>
      )}
      <div className="choices">
        <button onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}

// A word or phrase short enough for a menu.
export function shortWord(text: string) {
  return text.length > 24 ? text.slice(0, 22) + "…" : text;
}