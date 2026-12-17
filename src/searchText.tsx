// Shared by the search bars: matching ignores capitals and accents.
// Text for searching: small letters, accents dropped ("É" finds "e").
// Also where each searchable letter came from, to mark the match.
export function folded(text: string): { text: string; from: number[] } {
  let out = "";
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = text[i].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    out += f;
    for (let k = 0; k < f.length; k++) from.push(i);
  }
  return { text: out, from };
}

// Where the search words are found in a piece of text: [start, end) pairs.
// Every word must be somewhere in the Event (title or Card text) to match.
export function spans(text: string, words: string[]): [number, number][] {
  const f = folded(text);
  const out: [number, number][] = [];
  for (const w of words) {
    let at = f.text.indexOf(w);
    while (at >= 0) {
      out.push([f.from[at], f.from[at + w.length - 1] + 1]);
      at = f.text.indexOf(w, at + w.length);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// Text with the matches marked.
export function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (b <= at) continue;
    const from = Math.max(a, at);
    if (from > at) parts.push(text.slice(at, from));
    parts.push(<mark key={from}>{text.slice(from, b)}</mark>);
    at = b;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}