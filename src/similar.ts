import { Card, isTask } from "./card";

const COMMON = new Set("a an and are as at be by for from has have in into is it its of on or s says that the their this to was were will with".split(" "));

export function words(text: string): string[] {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

const cache = new WeakMap<Card, string[][]>();

/** The words of a note's title and of each of its other names. An event's date isn't part of its title. */
function names(card: Card): string[][] {
  let out = cache.get(card);
  if (!out) {
    out = [card.title.replace(/^[^•]*•\s*/, ""), ...card.aliases].map(words);
    cache.set(card, out);
  }
  return out;
}

/** True if one letter was mistyped, missed, added or swapped with the next. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x.slice(2) === y.slice(2) && x[0] === y[1] && x[1] === y[0]);
}

/** How well a typed word matches a title's word. The last word may be half typed. */
function match(typed: string, word: string, last: boolean): number {
  if (typed === word) return 1;
  if ((last || typed.length >= 2) && word.startsWith(typed)) return 0.8;
  if (typed.length >= 5 && oneSlip(typed, word)) return 0.6;
  return 0;
}

function score(query: string[], title: string[]): number {
  let total = 0;
  query.forEach((q, i) => {
    let best = 0;
    for (const w of title) best = Math.max(best, match(q, w, i === query.length - 1));
    total += best;
  });
  const share = total / query.length;
  if (share < (query.length === 1 ? 0.6 : 0.55)) return 0;
  // Between two that match alike, the one with fewer other words is closer.
  return share + 0.1 * Math.min(1, query.length / Math.max(1, title.length));
}

/** Notes with titles or other names like the one being typed, closest first, with notes of the same type first. */
export function similar(cards: Iterable<Card>, typed: string, type: string, limit = 5): Card[] {
  const all = words(typed);
  const main = all.filter((w) => !COMMON.has(w));
  const query = main.length ? main : all;
  if (!query.length || query.join("").length < 2) return [];
  const found: { card: Card; score: number }[] = [];
  for (const card of cards) {
    if (isTask(card)) continue;
    let best = 0;
    for (const n of names(card)) best = Math.max(best, score(query, n));
    if (!best) continue;
    if (card.type.toLowerCase() === type.toLowerCase()) best += 0.3;
    found.push({ card, score: best });
  }
  return found.sort((a, b) => b.score - a.score || b.card.mtime - a.card.mtime || a.card.title.localeCompare(b.card.title)).slice(0, limit).map((f) => f.card);
}
