import { Card } from "./card";

export type Sort = "newest" | "oldest" | "name";

/** How a file list has been left. The choices are kept in lower case. */
export interface ListView {
  types: string[];
  categories: string[];
  tags: string[];
  search: string;
  sort: Sort;
  grouped: boolean;
  /** The headings that have been closed up. */
  shut: string[];
}

export const NEW_LIST: ListView = { types: [], categories: [], tags: [], search: "", sort: "newest", grouped: true, shut: [] };

export function readListView(saved: unknown): ListView {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    types: list(s.types), categories: list(s.categories), tags: list(s.tags), shut: list(s.shut),
    search: typeof s.search === "string" ? s.search : "",
    sort: s.sort === "oldest" || s.sort === "name" ? s.sort : "newest",
    grouped: s.grouped !== false,
  };
}

/** What a saved view remembers: everything but which headings are closed. */
export type SavedView = Omit<ListView, "shut"> & { name: string };

export function viewOf({ types, categories, tags, search, sort, grouped }: ListView): Omit<SavedView, "name"> {
  return { types, categories, tags, search: search.trim(), sort, grouped };
}

export function sameView(a: Omit<ListView, "shut">, b: Omit<ListView, "shut">): boolean {
  const key = (v: Omit<ListView, "shut">) => JSON.stringify([[...v.types].sort(), [...v.categories].sort(), [...v.tags].sort(), v.search.trim().toLowerCase(), v.sort, v.grouped]);
  return key(a) === key(b);
}

export function readViewList(saved: unknown): SavedView[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter((v) => typeof v?.name === "string" && v.name.trim()).map((v) => ({ name: v.name as string, ...viewOf(readListView(v)) }));
}

/** Saved views, by story. */
export function readViews(saved: unknown): Record<string, SavedView[]> {
  const out: Record<string, SavedView[]> = {};
  if (!saved || typeof saved !== "object") return out;
  for (const [story, list] of Object.entries(saved)) {
    const views = readViewList(list);
    if (views.length) out[story] = views;
  }
  return out;
}

const low = (s: string) => s.normalize("NFC").toLowerCase();

const FACETS = {
  types: (c: Card) => (c.type ? [c.type] : []),
  categories: (c: Card) => c.categories,
  tags: (c: Card) => c.tags,
};
export type Facet = keyof typeof FACETS;
export const FACET_NAMES = Object.keys(FACETS) as Facet[];

export interface Choice {
  key: string;
  label: string;
  count: number;
}

/** Tags that only repeat what type of note it is. */
const TYPE_TAGS = new Set(["note", "person", "people", "organisation", "event", "script", "story", "log"]);

/** The buttons to offer for a set of notes: types and categories by name, tags by how much they're used. */
export function choices(cards: Card[], facet: Facet): Choice[] {
  const found = new Map<string, { spellings: Map<string, number>; count: number }>();
  for (const c of cards) {
    const seen = new Set<string>();
    for (const value of FACETS[facet](c)) {
      const key = low(value);
      if (seen.has(key) || (facet === "tags" && TYPE_TAGS.has(key))) continue;
      seen.add(key);
      let f = found.get(key);
      if (!f) found.set(key, (f = { spellings: new Map(), count: 0 }));
      f.count++;
      f.spellings.set(value, (f.spellings.get(value) ?? 0) + 1);
    }
  }
  const out = [...found].map(([key, f]) => ({ key, count: f.count, label: [...f.spellings].sort((a, b) => b[1] - a[1])[0][0] }));
  const name = (a: Choice, b: Choice) => a.label.localeCompare(b.label, "en-GB", { sensitivity: "base", numeric: true });
  return out.sort(facet === "tags" ? (a, b) => b.count - a.count || name(a, b) : name);
}

/** The categories used by notes of the types picked, or by any if none are. */
export function categoriesFor(cards: Card[], types: string[]): Choice[] {
  return choices(types.length ? cards.filter((c) => types.includes(low(c.type))) : cards, "categories");
}

/** Any of the buttons pressed in a row will do, but every row has to be satisfied. */
function passes(c: Card, view: ListView, skip?: Facet): boolean {
  for (const facet of FACET_NAMES) {
    const wanted = view[facet];
    if (facet !== skip && wanted.length && !FACETS[facet](c).some((v) => wanted.includes(low(v)))) return false;
  }
  return true;
}

export const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Every word searched for has to be in the title or one of the note's other names. */
function matches(c: Card, terms: string[]): boolean {
  if (!terms.length) return true;
  const text = plain([c.title, ...c.aliases].join("\n"));
  return terms.every((t) => text.includes(t));
}

const terms = (search: string) => plain(search).split(/\s+/).filter(Boolean);

const byName = (a: Card, b: Card) => a.title.localeCompare(b.title, "en-GB", { sensitivity: "base", numeric: true });
const byAge = (a: Card, b: Card) => a.created.localeCompare(b.created) || a.ctime - b.ctime;

export function filter(cards: Card[], view: ListView): Card[] {
  const t = terms(view.search);
  const order = view.sort === "name" ? byName : view.sort === "oldest" ? (a: Card, b: Card) => byAge(a, b) || byName(a, b) : (a: Card, b: Card) => byAge(b, a) || byName(a, b);
  return cards.filter((c) => passes(c, view) && matches(c, t)).sort(order);
}

/** Which of a row's buttons would find something, given the other rows and the search. */
export function available(cards: Card[], view: ListView, facet: Facet): Set<string> {
  const t = terms(view.search);
  const out = new Set<string>();
  for (const c of cards) if (passes(c, view, facet) && matches(c, t)) for (const v of FACETS[facet](c)) out.add(low(v));
  return out;
}

export const isFiltered = (v: ListView) => v.types.length + v.categories.length + v.tags.length > 0 || terms(v.search).length > 0;

export interface ListGroup {
  key: string;
  label: string;
  /** Set on a story's heading, which links to it. */
  story?: string;
  count: number;
  groups: ListGroup[];
  cards: Card[];
}

type Level = "story" | "type" | "category";

const LAST = new Set(["No story", "Other", "No category"]);

/** Sorts notes under headings, in the levels given. Notes under each keep the order they came in. */
export function group(cards: Card[], levels: Level[], parent = ""): ListGroup[] {
  const [level, ...rest] = levels;
  const found = new Map<string, { label: string; cards: Card[] }>();
  for (const c of cards) {
    const own = low(c.type) === "story" ? [c.title] : c.storyNames;
    const labels = level === "story" ? (own.length ? own : ["No story"]) : level === "type" ? [c.type || "Other"] : c.categories.length ? c.categories : ["No category"];
    for (const key of new Set(labels.map(low))) {
      const g = found.get(key);
      if (g) g.cards.push(c);
      else found.set(key, { label: labels.find((l) => low(l) === key)!, cards: [c] });
    }
  }
  return [...found]
    .sort(([, a], [, b]) => Number(LAST.has(a.label)) - Number(LAST.has(b.label)) || a.label.localeCompare(b.label, "en-GB", { sensitivity: "base", numeric: true }))
    .map(([k, g]) => {
      const key = `${parent}/${k}`;
      // A heading that says only "No category" isn't worth the space.
      const split = rest[0] === "category" ? g.cards.some((c) => c.categories.length) : rest.length > 0;
      return {
        key, label: g.label, count: g.cards.length,
        ...(level === "story" && g.label !== "No story" ? { story: g.label } : {}),
        groups: split ? group(g.cards, rest, key) : [],
        cards: split ? [] : g.cards,
      };
    });
}

/** The options in a news-files block, one on each line, such as "story: Leak". */
export function readOptions(source: string): { story: string | null; type: string | null } {
  const get = (name: string) => new RegExp(`^\\s*${name}\\s*:\\s*(.+?)\\s*$`, "im").exec(source)?.[1].replace(/^["']|["']$/g, "").replace(/^\[\[|\]\]$/g, "") ?? null;
  return { story: get("story"), type: get("type") };
}

