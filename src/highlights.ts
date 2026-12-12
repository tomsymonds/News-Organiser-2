/** Highlighted paragraphs and list items in a note, and how they're copied into a Story summary. */

export interface Highlight {
  /** First and last line of the paragraph or list item, counted from 0. */
  from: number;
  to: number;
  /** The text with highlight marks and any block ID taken out. */
  text: string;
  /** Its block ID, if it has one. */
  id: string | null;
}

const MARK = /==(?=\S)|(?<=\S)==|<mark\b[^>]*>|<\/mark>/gi;
const HAS_MARK = /==\S[\s\S]*?\S?==|<mark\b[^>]*>[\s\S]*?<\/mark>/i;
const ID = /\s\^([A-Za-z0-9-]+)\s*$/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

export const unmark = (s: string) => s.replace(MARK, "");

/** The note's highlighted paragraphs and list items, in order. Frontmatter and code blocks are skipped. */
export function findHighlights(note: string): Highlight[] {
  const lines = note.split("\n");
  const out: Highlight[] = [];
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && l.trim() === "---");
    if (end > 0) i = end + 1;
  }
  let fence = false;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      i++;
      continue;
    }
    if (fence || !line.trim()) {
      i++;
      continue;
    }
    // A list item is its own block; a paragraph runs to the next blank line, heading or list item.
    let to = i;
    if (!ITEM.test(line) && !/^#{1,6}\s/.test(line))
      while (to + 1 < lines.length && lines[to + 1].trim() && !ITEM.test(lines[to + 1]) && !/^#{1,6}\s/.test(lines[to + 1]) && !/^\s*(```|~~~)/.test(lines[to + 1])) to++;
    const block = lines.slice(i, to + 1).join("\n");
    if (HAS_MARK.test(block)) {
      const m = ID.exec(lines[to]);
      const text = unmark(block.replace(ID, "")).trim();
      out.push({ from: i, to, text, id: m ? m[1] : null });
    }
    i = to + 1;
  }
  return out;
}

/**
 * The note with a block ID on every highlight that lacks one (from `makeId`), and, if `strip`, the highlight marks
 * taken out of those blocks. Returns the new text and the highlights with their IDs.
 */
export function withIds(note: string, makeId: () => string, strip: boolean): { text: string; highlights: Highlight[] } {
  const lines = note.split("\n");
  const highlights = findHighlights(note).map((h) => {
    const id = h.id ?? makeId();
    if (!h.id) lines[h.to] = `${lines[h.to].replace(/\s+$/, "")} ^${id}`;
    if (strip) for (let n = h.from; n <= h.to; n++) lines[n] = unmark(lines[n]);
    return { ...h, id };
  });
  return { text: lines.join("\n"), highlights };
}

/** A short random block ID, like Obsidian's own. */
export function newId(): string {
  return Math.random().toString(36).slice(2, 8);
}

/** How reliable a note is, by its category: first-hand, a media report, or claimed by others. */
export function reliability(categories: string[]): "#Confirmed" | "#Reported" | "#Unconfirmed" {
  const c = categories.join(" ").toLowerCase();
  if (/\b(call|interview|statement|press release|summary|meeting|transcript)/.test(c)) return "#Confirmed";
  if (/\b(news|media|report|article|clipping|cutting)/.test(c)) return "#Reported";
  return "#Unconfirmed";
}

export interface Source {
  /** The note's name, as linked. */
  name: string;
  categories: string[];
}

/** `👁️‍🗨️ [[Note|Category, Note]] #Tag`, the vault's source line. */
export function sourceLine(s: Source): string {
  // "Call, Call with Jo" says the same thing twice: a title that already names its category stands alone.
  const cat = s.categories[0];
  const shown = cat && !s.name.toLowerCase().includes(cat.toLowerCase()) ? `${cat}, ${s.name}` : s.name;
  return `👁️‍🗨️ [[${s.name}|${shown.replace(/[|\]]/g, " ")}]] ${reliability(s.categories)}`;
}

/** Each note's highlights, as text or as embeds, with one source line after each note's group. */
export function copyText(groups: { source: Source; highlights: Highlight[] }[], embeds: boolean): string {
  return groups
    .filter((g) => g.highlights.length)
    .map((g) => {
      const body = g.highlights.map((h) => (embeds ? `![[${g.source.name}#^${h.id}]]` : h.text)).join("\n\n");
      return `${body}\n\n${sourceLine(g.source)}`;
    })
    .join("\n\n");
}
