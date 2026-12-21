// The thesaurus and dictionary data, kept with the app so it works offline.
// Meanings and opposites: WordNet 3.1 (Princeton University; see
// public/words/LICENCE.txt). Extra synonyms: the Moby Thesaurus (public domain).
// Both load the first time a word is looked up.

export type Sense = {
  // n noun, v verb, a adjective, r adverb.
  pos: string;
  words: string[];
  meaning: string;
  examples: string[];
  opposites: string[];
};
export type Entry = {
  // The word as asked for, made plain (lower case).
  asked: string;
  // The words found: the word itself and/or its plain forms ("stop" for
  // "stopping").
  found: string[];
  senses: Sense[];
  // Moby's list, if it has the word.
  more: string[];
};

// How a word was changed from its plain form, when it's a regular ending
// the synonyms can be given too (dogs: "s", barked: "ed").
type Ending = "s" | "ing" | "ed" | null;

type WordNet = {
  i: Record<string, number[]>;
  s: [string, string[], string, string[]?][];
  x: Record<string, string[]>;
};

async function readGz(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Still packed (some servers unpack it on the way).
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
}

let loading: Promise<{ wn: WordNet; moby: Map<string, string> }> | null = null;
export function loadWords() {
  if (!loading) {
    loading = Promise.all([readGz("/words/wordnet.json.gz"), readGz("/words/moby.txt.gz")])
      .then(([wnText, mobyText]) => {
        const wn = JSON.parse(wnText) as WordNet;
        // Each line: the word, then its synonyms, all split by commas.
        const moby = new Map<string, string>();
        for (const line of mobyText.split("\n")) {
          const comma = line.indexOf(",");
          if (comma > 0) moby.set(line.slice(0, comma).toLowerCase(), line.slice(comma + 1));
        }
        return { wn, moby };
      })
      .catch((error) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

// WordNet's endings rules: the plain forms a word might come from, and which
// kinds of word (n v a) each rule is for.
const ENDINGS: [string, string, string][] = [
  ["s", "", "nv"], ["ses", "s", "n"], ["xes", "x", "n"], ["zes", "z", "n"], ["ches", "ch", "n"],
  ["shes", "sh", "n"], ["men", "man", "n"], ["ies", "y", "nv"], ["es", "e", "v"], ["es", "", "v"],
  ["ed", "e", "v"], ["ed", "", "v"], ["ing", "e", "v"], ["ing", "", "v"],
  ["er", "", "a"], ["est", "", "a"], ["er", "e", "a"], ["est", "e", "a"],
];
type Form = { word: string; ending: Ending; pos: string };
function plainForms(word: string, wn: WordNet): Form[] {
  const out: Form[] = (wn.x[word] ?? []).map((w) => ({ word: w, ending: null, pos: "nvar" }));
  for (const [end, put, pos] of ENDINGS) {
    if (word.length > end.length + 1 && word.endsWith(end)) {
      const base = word.slice(0, -end.length) + put;
      const ending: Ending = end === "ing" ? "ing" : end === "ed" ? "ed" : end.endsWith("s") ? "s" : null;
      out.push({ word: base, ending, pos });
      // "running" -> "runn" -> "run".
      if (!put && /([b-df-hj-np-tv-z])\1$/.test(base)) out.push({ word: base.slice(0, -1), ending, pos });
    }
  }
  return out;
}

// Words with irregular forms (go: went, gone), which aren't given an ending.
let irregular: Set<string> | null = null;
function isIrregular(word: string, wn: WordNet) {
  if (!irregular) irregular = new Set(Object.values(wn.x).flat());
  return irregular.has(word);
}
// "stop" -> "stopp" before -ing and -ed (one vowel, then one consonant).
const doubles = (w: string) => /^[^aeiou]*[aeiou][b-df-hj-np-tvz]$/.test(w);
function addEnding(word: string, ending: Ending): string {
  if (ending === "s") {
    if (/(s|x|z|ch|sh)$/.test(word)) return word + "es";
    if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + "ies";
    return word + "s";
  }
  if (ending === "ing") {
    if (word.endsWith("ie")) return word.slice(0, -2) + "ying";
    if (/[^eoy]e$/.test(word)) return word.slice(0, -1) + "ing";
    return (doubles(word) ? word + word.slice(-1) : word) + "ing";
  }
  if (ending === "ed") {
    if (word.endsWith("e")) return word + "d";
    if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + "ied";
    return (doubles(word) ? word + word.slice(-1) : word) + "ed";
  }
  return word;
}
// A synonym given the same ending as the word looked up: on the last word of
// a noun ("domestic dogs"), the first of a verb ("giving up"). pos "" means
// not known (Moby): single words only.
function withEnding(phrase: string, ending: Ending, pos: string, wn: WordNet): string {
  if (!ending || /[^a-z \-]/.test(phrase)) return phrase;
  const parts = phrase.split(" ");
  if (!(pos === "v" || (pos === "n" && ending === "s"))) return phrase;
  const i = pos === "n" ? parts.length - 1 : 0;
  if (ending === "ed" && isIrregular(parts[i], wn)) return phrase;
  parts[i] = addEnding(parts[i], ending);
  return parts.join(" ");
}

// Curly apostrophes and spaces made plain, as the lists have them.
export function tidyWord(text: string) {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^['"-]+|['"-]+$/g, "")
    .replace(/'s$/i, "");
}

export async function lookUp(text: string): Promise<Entry | null> {
  const { wn, moby } = await loadWords();
  const word = tidyWord(text).toLowerCase();
  if (!word) return null;
  // The word itself, then its plain forms (all of them: "stopping" is a
  // noun of its own, and also "stop" + ing).
  const forms: Form[] = [
    { word, ending: null, pos: "nvar" },
    { word: word.replace(/-/g, " "), ending: null, pos: "nvar" },
    ...plainForms(word, wn),
  ];
  const senses: Sense[] = [];
  const found: string[] = [];
  const seen = new Set<number>();
  for (const form of forms) {
    for (const n of wn.i[form.word] ?? []) {
      const [pos, plain, gloss, opposites] = wn.s[n];
      if (seen.has(n) || !form.pos.includes(pos)) continue;
      seen.add(n);
      if (!found.includes(form.word)) found.push(form.word);
      const ending = form.ending;
      const words = [...new Set(plain.map((w) => (w.toLowerCase() === form.word ? word : withEnding(w, ending, pos, wn))))];
      // The gloss: the meaning, then examples in quotes, split by "; ".
      const parts = gloss.split(/;\s*(?=")/);
      senses.push({
        pos,
        words,
        meaning: parts[0].replace(/;\s*$/, ""),
        examples: parts.slice(1).map((p) => p.replace(/^"|"\s*$/g, "").replace(/"$/, "")),
        opposites: (opposites ?? []).map((w) => withEnding(w, ending, pos, wn)),
      });
    }
  }
  // Moby's words are left plain: its lists mix nouns, verbs and the rest.
  const mobyWord = [...found, ...forms.map((f) => f.word)].find((w) => moby.has(w));
  if (!found.length && !mobyWord) return null;
  if (!found.length) found.push(mobyWord!);
  const list = mobyWord ? closestFirst(mobyWord, moby) : [];
  return { asked: word, found, senses, more: list };
}

// Moby's list for a word, closest first: a word whose own list shares many
// words with this one (and lists this word back) is nearer in meaning.
// Words with no list of their own go last, in Moby's order.
function closestFirst(word: string, moby: Map<string, string>): string[] {
  const list = [...new Set(moby.get(word)!.split(",").filter(Boolean))];
  const mine = new Set(list);
  const score = new Map<string, number>();
  for (const other of list) {
    const theirs = moby.get(other.toLowerCase());
    if (!theirs) {
      score.set(other, 0);
      continue;
    }
    const words = theirs.split(",");
    let shared = 0;
    for (const w of words) if (mine.has(w)) shared++;
    score.set(other, shared / (Math.sqrt(words.length) + 1) + (words.includes(word) ? 3 : 0));
  }
  return list
    .map((w, i) => ({ w, i, s: score.get(w)! }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.w);
}

// A replacement written the way the word it replaces was: Capital, CAPS.
export function matchCase(original: string, word: string) {
  if (original.length > 1 && original === original.toUpperCase() && /\p{Lu}/u.test(original)) {
    return word.toUpperCase();
  }
  if (/^\p{Lu}/u.test(original)) return word[0].toUpperCase() + word.slice(1);
  return word;
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}'’-]/u;
// The word around a place in some text: [start, end), or null.
export function wordAround(text: string, at: number): [number, number] | null {
  let start = at;
  let end = at;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  while (end < text.length && WORD_CHAR.test(text[end])) end++;
  // Quotes and dashes at the edges aren't part of it.
  while (start < end && /['’-]/.test(text[start])) start++;
  while (end > start && /['’-]/.test(text[end - 1])) end--;
  if (end > start && /['’]s$/i.test(text.slice(start, end)) && end - start > 2) end -= 2;
  return end > start && /\p{L}/u.test(text.slice(start, end)) ? [start, end] : null;
}

// Where a place in a text box is on screen (just under it), using a copy of
// the box laid out the same way.
export function caretSpot(box: HTMLTextAreaElement | HTMLInputElement, at: number) {
  const style = getComputedStyle(box);
  const copy = document.createElement("div");
  for (const name of [
    "boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight",
    "textTransform", "wordSpacing", "textIndent", "tabSize",
  ] as const) {
    copy.style[name] = style[name];
  }
  copy.style.position = "absolute";
  copy.style.visibility = "hidden";
  copy.style.whiteSpace = box instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
  copy.style.overflowWrap = "break-word";
  copy.textContent = box.value.slice(0, at);
  const mark = document.createElement("span");
  mark.textContent = box.value.slice(at) || ".";
  copy.appendChild(mark);
  document.body.appendChild(copy);
  const rect = box.getBoundingClientRect();
  const left = rect.left + mark.offsetLeft - box.scrollLeft;
  const top = rect.top + mark.offsetTop - box.scrollTop;
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3;
  copy.remove();
  const clamp = (y: number) => Math.min(Math.max(y, rect.top), rect.bottom);
  return {
    left: Math.min(Math.max(left, rect.left), rect.right),
    top: clamp(top),
    bottom: clamp(top + lineHeight),
  };
}

// Which character of a text box is at a point on screen (for a right-click,
// which doesn't move the cursor). A see-through copy of the box, laid over it
// for a moment, is asked.
export function indexAtPoint(box: HTMLTextAreaElement | HTMLInputElement, x: number, y: number): number | null {
  const style = getComputedStyle(box);
  const rect = box.getBoundingClientRect();
  const copy = document.createElement("div");
  for (const name of [
    "boxSizing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "borderTopStyle", "borderRightStyle", "borderBottomStyle", "borderLeftStyle",
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight",
    "textTransform", "wordSpacing", "textIndent", "tabSize", "textAlign",
  ] as const) {
    copy.style[name] = style[name];
  }
  Object.assign(copy.style, {
    position: "fixed",
    left: rect.left + "px",
    top: rect.top + "px",
    width: rect.width + "px",
    height: rect.height + "px",
    overflow: "hidden",
    opacity: "0",
    zIndex: "2147483647",
    borderColor: "transparent",
    whiteSpace: box instanceof HTMLTextAreaElement ? "pre-wrap" : "pre",
    overflowWrap: "break-word",
  });
  // An input's text sits in the middle of its height.
  if (box instanceof HTMLInputElement) {
    copy.style.display = "flex";
    copy.style.alignItems = "center";
  }
  const inner = document.createElement("span");
  inner.textContent = box.value + " ";
  copy.appendChild(inner);
  document.body.appendChild(copy);
  copy.scrollTop = box.scrollTop;
  copy.scrollLeft = box.scrollLeft;
  // A textarea's scroll bar takes room from the text.
  if (box instanceof HTMLTextAreaElement) {
    copy.style.width = rect.width - (box.offsetWidth - box.clientWidth - box.clientLeft * 2) + "px";
  }
  let at: number | null = null;
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos && inner.contains(pos.offsetNode)) at = pos.offset;
  } else if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(x, y);
    if (range && inner.contains(range.startContainer)) at = range.startOffset;
  }
  copy.remove();
  return at === null ? null : Math.min(at, box.value.length);
}
