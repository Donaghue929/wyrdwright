// The words for how two Characters are related, shared by articles' Relationships
// field and Bloodlines lines. Each link has a word for each person, describing
// that person: "parent" for one is "child" for the other.

// Pairs: the older side first.
const PAIRS: [string, string][] = [
  ["parent", "child"],
  ["step-parent", "step-child"],
  ["foster parent", "foster child"],
  ["adoptive parent", "adopted child"],
  ["guardian", "ward"],
  ["creator", "creation"],
];

// The older side of each pair: what Bloodlines lines are labelled with.
export const ANCESTORS = PAIRS.map((p) => p[0]);
export const DESCENDANTS = PAIRS.map((p) => p[1]);

// Both people get the same word.
export const SIBLINGS = [
  "sibling",
  "step-sibling",
  "half-sibling",
  "foster sibling",
  "adoptive sibling",
];
export const PARTNERS = ["spouse", "partner", "consort"];
export const SAME = [...SIBLINGS, ...PARTNERS];

// Every choice, in menu order.
export const RELATION_WORDS = [
  ...ANCESTORS.slice(0, 4),
  ...DESCENDANTS.slice(0, 4),
  ...SIBLINGS,
  ...PARTNERS,
  "guardian",
  "ward",
  "creator",
  "creation",
];

// The word for the other person, or null for one the user typed.
export function counterpartOf(word: string): string | null {
  if (SAME.includes(word)) return word;
  for (const [a, b] of PAIRS) {
    if (word === a) return b;
    if (word === b) return a;
  }
  return null;
}

// Words used before 10 Dec 2026, and what they became.
const OLD_WORDS: Record<string, string> = {
  father: "parent",
  mother: "parent",
  stepfather: "step-parent",
  stepmother: "step-parent",
  "adoptive father": "adoptive parent",
  "adoptive mother": "adoptive parent",
  brother: "sibling",
  sister: "sibling",
};
export const newWord = (word: string) => OLD_WORDS[word] ?? word;