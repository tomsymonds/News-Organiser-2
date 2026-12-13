import { FuzzyDate, MONTHS, validDate } from "./eventDate";
/** One note's entry in the index: its properties, never its text. */
export interface Card {
  path: string;
  title: string;
  /** As written, e.g. "Script"; "" if the note has none. */
  type: string;
  /** Link keys (see linkKey) of the stories the note belongs to. */
  stories: string[];
  /** The same stories' names, as written. */
  storyNames: string[];
  people: string[];
  organisations: string[];
  categories: string[];
  tags: string[];
  aliases: string[];
  /** YYYY-MM-DD, local. The `created` property, or the file's own date. */
  created: string;
  ctime: number;
  mtime: number;
  /** Set when the note is a MeTasks task. */
  task: TaskInfo | null;
  /** Set when the note is an Event. */
  event: { date: FuzzyDate | null; description: string } | null;
}

export interface TaskInfo {
  status: "todo" | "wait" | "done" | "dropped";
  do: string | null;
  deadline: string | null;
  next: string | null;
  priority: boolean;
  /** Which of its story's MeTasks sections it's in. */
  section: string | null;
  /** The day it was done. */
  finished: string | null;
}

export interface NoteSource {
  path: string;
  ctime: number;
  mtime: number;
  frontmatter: Record<string, unknown> | null | undefined;
  /** Tags written in the note's text. */
  tags?: string[];
}

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

/** "Stories/Council leak.md#Part|Leak" -> "Council leak" */
export function linkName(target: string): string {
  return baseName(target.split("|")[0].split("#")[0].trim());
}

/** Compares links whatever their case, folder or accents' encoding. */
export function linkKey(target: string): string {
  return linkName(target).normalize("NFC").toLowerCase();
}

/** Every string in a property, whether it is one value, a list, or YAML's reading of an unquoted [[link]] (a nested list). */
function strings(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(strings);
  return [];
}

/** The note names a property links to. Plain text counts as a name. */
export function linkNames(value: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of strings(value)) {
    const links = [...s.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1]);
    for (const target of links.length ? links : [s]) {
      const name = linkName(target);
      const key = linkKey(target);
      if (name && !seen.has(key)) {
        seen.add(key);
        out.push(name);
      }
    }
  }
  return out;
}

function day(value: unknown): string | null {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : isoDay(value);
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(value.trim());
  if (!m) return null;
  // A time with a zone (…Z) is turned into the local day.
  if (/T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(value.trim())) {
    const t = new Date(value.trim());
    if (!isNaN(t.getTime())) return isoDay(t);
  }
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? m[0] : null;
}

function readTask(fm: Map<string, unknown>): TaskInfo | null {
  // MeTasks notes have no type; tasks converted from News Tasks keep `type: News Task`.
  const type = strings(fm.get("type"))[0];
  if (type && type.toLowerCase() !== "news task") return null;
  const status = String(fm.get("status") ?? "").trim().toLowerCase();
  if (status !== "todo" && status !== "wait" && status !== "done" && status !== "dropped") return null;
  return {
    status,
    do: day(fm.get("do") ?? fm.get("start")),
    deadline: day(fm.get("deadline") ?? fm.get("due")),
    next: strings(fm.get("next"))[0] ?? null,
    priority: fm.get("priority") === true,
    section: strings(fm.get("section"))[0] ?? null,
    finished: day(fm.get("finished")),
  };
}

/**
 * An Event's date, which may be only a month or a year. If its properties don't say, its name might;
 * closestDate comes last, as it has a day even when the day isn't known.
 */
function readEvent(fm: Map<string, unknown>, title: string): Card["event"] {
  const num = (k: string) => {
    const v = fm.get(k);
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    return Number.isInteger(n) ? n : null;
  };
  const description = strings(fm.get("description"))[0] ?? "";
  let date: FuzzyDate = { day: num("day"), month: num("month"), year: num("year") };
  if (date.month === null) date.day = null;
  if (date.year !== null && validDate(date)) return { date, description };
  const m = /^(?:(?:(\d{1,2}) )?([A-Z][a-z]{2}) )?(\d{4}) •/.exec(title);
  if (m) {
    date = { day: m[1] ? +m[1] : null, month: m[2] ? MONTHS.indexOf(m[2]) + 1 : null, year: +m[3] };
    if (date.month !== 0 && validDate(date)) return { date, description };
  }
  const iso = day(fm.get("closestdate"));
  const [y, mo, d] = iso?.split("-").map(Number) ?? [];
  return { date: iso ? { day: d, month: mo, year: y } : null, description };
}

export function makeCard(src: NoteSource): Card {
  // Property names are matched whatever their case: older notes have Stories and Category.
  const fm = new Map<string, unknown>();
  for (const [k, v] of Object.entries(src.frontmatter ?? {})) {
    const key = k.toLowerCase();
    if (!fm.has(key) || strings(fm.get(key)).length === 0) fm.set(key, v);
  }
  const names = (...keys: string[]) => linkNames(keys.map((k) => fm.get(k)));
  const storyNames = names("stories", "story");
  return {
    path: src.path,
    title: baseName(src.path),
    type: strings(fm.get("type"))[0] ?? "",
    stories: storyNames.map(linkKey),
    storyNames,
    people: names("people", "person"),
    organisations: names("organisations", "organisation"),
    categories: names("category"),
    tags: tagList([...strings(fm.get("tags")).flatMap((t) => t.split(/[\s,]+/)), ...(src.tags ?? [])]),
    aliases: strings([fm.get("aliases"), fm.get("alias")]),
    created: day(fm.get("created")) ?? isoDay(new Date(src.ctime)),
    ctime: src.ctime,
    mtime: src.mtime,
    task: readTask(fm),
    event: /^event$/i.test(strings(fm.get("type"))[0] ?? "") ? readEvent(fm, baseName(src.path)) : null,
  };
}

/** Tags without their #, each once whatever its case. */
function tagList(tags: string[]): string[] {
  const out = new Map<string, string>();
  for (const t of tags) {
    const tag = t.replace(/^#+/, "");
    if (tag && !out.has(tag.toLowerCase())) out.set(tag.toLowerCase(), tag);
  }
  return [...out.values()];
}

export const isType = (card: Card, type: string) => card.type.toLowerCase() === type.toLowerCase();

/** Tasks are shown by MeTasks, so lists of files leave them out. */
export const isTask = (card: Card) => card.task !== null || isType(card, "News Task");
