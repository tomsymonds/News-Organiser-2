import { Card, linkKey } from "./card";
import { FuzzyDate, closestDate, validDate } from "./eventDate";

export type Kind = "event" | "log" | "task" | "daily";
export const KIND_NAMES: Record<Kind, string> = { event: "Events", log: "Log", task: "Tasks", daily: "Daily Notes" };
export const KINDS_IN_ORDER = Object.keys(KIND_NAMES) as Kind[];

/** One thing in a story's timeline. */
export interface Entry {
  kind: Kind;
  /** null if it has none. */
  date: FuzzyDate | null;
  /** "HH:MM", where known. */
  time: string | null;
  text: string;
  /** More about it, such as which task a step belongs to. */
  about: string | null;
  path: string;
  /** Where in the note it is, from 0. */
  line: number | null;
  /** Markdown to show under it: a Daily Note's section on this story, when that setting is on. */
  body?: string;
}

/** The lines under a heading, up to the next heading of any level, with blank lines trimmed from the ends. */
export function sectionUnder(text: string, headingLine: number): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = headingLine + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) out.push(lines[i]);
  return out.join("\n").trim();
}

/** How a timeline was left. */
export interface TimelineView {
  kinds: Kind[];
  newest: boolean;
}

export function readTimelineView(saved: unknown): TimelineView {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  return {
    kinds: Array.isArray(s.kinds) ? KINDS_IN_ORDER.filter((k) => (s.kinds as unknown[]).includes(k)) : [],
    newest: s.newest !== false,
  };
}

// Reading logs

const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A line that starts an entry: "**Friday 11 December 2026 17:45**", "**[[8-12-2026]] 00:14**", or a date with nothing else on the line. */
const HEAD =
  /^\s*(?:#{1,6}\s+)?(\*\*|__)?\s*(?:\[\[)?\s*(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\s+)?(?:(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})|(\d{1,2})[-/](\d{1,2})[-/](\d{4})|(\d{4})-(\d{2})-(\d{2}))(?:\|[^\]]*)?(?:\]\])?,?\s*(?:at\s+)?(\d{1,2}[:.]\d{2})?\s*(\*\*|__)?\s*:?\s*(.*)$/i;

function readHead(line: string): { date: FuzzyDate; time: string | null; rest: string } | null {
  const m = HEAD.exec(line);
  if (!m) return null;
  const [, open, d1, word, y1, d2, m2, y2, y3, m3, d3, clock, close, rest] = m;
  if (open !== close) return null;
  // Without bold, a date that starts a sentence isn't a heading.
  if (!open && rest) return null;
  const month = word ? FULL_MONTHS.findIndex((x) => x.toLowerCase().startsWith(word.toLowerCase()) || word.toLowerCase() === "sept" && x === "September") + 1 : Number(m2 ?? m3);
  const date: FuzzyDate = { day: Number(d1 ?? d2 ?? d3), month, year: Number(y1 ?? y2 ?? y3) };
  if (!month || !validDate(date)) return null;
  const t = clock ? /^(\d+)[:.](\d+)$/.exec(clock) : null;
  const time = t && +t[1] < 24 && +t[2] < 60 ? `${t[1].padStart(2, "0")}:${t[2]}` : null;
  return { date, time, rest };
}

export interface LogEntry {
  date: FuzzyDate;
  time: string | null;
  line: number;
  /** Its lines, unaltered, and where each is. */
  lines: { text: string; line: number }[];
}

/** A log's entries, and where any writing that comes before the first date is. */
export function parseLog(text: string): { entries: LogEntry[]; undated: number | null } {
  const lines = text.split(/\r?\n/);
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && l.trim() === "---");
    if (end > 0) i = end + 1;
  }
  const entries: LogEntry[] = [];
  let undated: number | null = null;
  for (; i < lines.length; i++) {
    const head = readHead(lines[i]);
    if (head) entries.push({ date: head.date, time: head.time, line: i, lines: head.rest ? [{ text: head.rest, line: i }] : [] });
    else if (entries.length) entries[entries.length - 1].lines.push({ text: lines[i], line: i });
    else if (undated === null && plainText(lines[i]) && !/^\s*#{1,6}\s/.test(lines[i])) undated = i;
  }
  return { entries, undated };
}

/** Writing without its Markdown. */
export function plainText(md: string): string {
  return md
    .split("\n")
    .map((l) =>
      l
        .replace(/<[^>]+>/g, "")
        .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
        .replace(/\[\[([^\]]*)\]\]/g, (_, t: string) => t.split("/").pop()!)
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?)?/, "")
        .replace(/\*\*|__|==|~~|`/g, "")
        .replace(/(^|\s)\*(\S(?:[^*]*\S)?)\*/g, "$1$2")
        .replace(/\s+\^[\w-]+$|^\^[\w-]+$/, "")
        .replace(/^\s*(?:-{3,}|\*{3,})\s*$/, "")
        .trim(),
    )
    .filter(Boolean)
    .join("\n");
}

export function logEntries(card: Card, text: string): { entries: Entry[]; undated: number | null } {
  const { entries, undated } = parseLog(text);
  return {
    undated,
    entries: entries.flatMap((e): Entry[] => {
      const t = plainText(e.lines.map((l) => l.text).join("\n"));
      return t ? [{ kind: "log", date: e.date, time: e.time, text: t, about: null, path: card.path, line: e.line }] : [];
    }),
  };
}

/** The steps MeTasks has logged as finished, and the task itself once it's done. */
export function taskEntries(card: Card, text: string): Entry[] {
  const out: Entry[] = [];
  for (const e of parseLog(text).entries)
    for (const l of e.lines) {
      const m = /^Finished: (.+)$/.exec(l.text.trim());
      if (m) out.push({ kind: "task", date: e.date, time: e.time, text: plainText(m[1]), about: card.title, path: card.path, line: l.line });
    }
  const done = card.task?.status === "done" ? card.task.finished : null;
  if (done) {
    const [year, month, day] = done.split("-").map(Number);
    out.push({ kind: "task", date: { day, month, year }, time: null, text: card.title, about: "Task finished", path: card.path, line: null });
  }
  return out;
}

export function eventEntry(card: Card): Entry {
  return { kind: "event", date: card.event?.date ?? null, time: null, text: card.event?.description || card.title.replace(/^.*?\s•\s/, ""), about: null, path: card.path, line: null };
}

/** A Daily Note's date, from its name: "11-12-2026". */
export function dailyDate(title: string): FuzzyDate | null {
  const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(title);
  const date = m && { day: +m[1], month: +m[2], year: +m[3] };
  return date && validDate(date) ? date : null;
}

/** A story's logs: those linked to it, or named after it. */
export function isLog(card: Card): boolean {
  return / - Log$/i.test(card.title) || card.type.toLowerCase() === "log" || card.categories.some((c) => c.toLowerCase() === "log");
}

export const logKey = (story: string) => linkKey(`${story} - Log`);

// Putting them in order

/** Undated last; then by date, with a year on its own before its January, and a month on its own before its 1st. */
function order(a: Entry, b: Entry): number {
  if (!a.date || !b.date) return Number(!a.date) - Number(!b.date) || a.text.localeCompare(b.text);
  const precision = (d: FuzzyDate) => (d.month === null ? 0 : d.day === null ? 1 : 2);
  return (
    closestDate(a.date).localeCompare(closestDate(b.date)) ||
    precision(a.date) - precision(b.date) ||
    // Something with no time comes before those with one.
    (a.time ?? "").localeCompare(b.time ?? "") ||
    KINDS_IN_ORDER.indexOf(a.kind) - KINDS_IN_ORDER.indexOf(b.kind) ||
    (a.path === b.path ? (a.line ?? -1) - (b.line ?? -1) : a.text.localeCompare(b.text, "en-GB"))
  );
}

export interface Period {
  key: string;
  label: string;
  entries: Entry[];
}

const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const DAY = 86_400_000;

/** In weeks at first, then months. Weeks start on a Monday. */
function period(e: Entry, today: string): { rank: number; label: string } {
  if (!e.date) return { rank: NaN, label: "No date" };
  const { day, month, year } = e.date;
  const now = utc(today);
  const monday = now - ((new Date(now).getUTCDay() + 6) % 7) * DAY;
  const at = utc(closestDate(e.date));
  if (day !== null) {
    if (at >= monday + 7 * DAY) return at < monday + 14 * DAY ? { rank: 1e9, label: "Next week" } : { rank: 1e9 + 1, label: "Later" };
    if (at >= monday) return { rank: 1e9 - 1, label: "This week" };
    if (at >= monday - 7 * DAY) return { rank: 1e9 - 2, label: "Last week" };
  } else if (at > now) return { rank: 1e9 + 1, label: "Later" };
  if (month === null) return { rank: year! * 100 + 0.5, label: String(year) };
  return { rank: year! * 100 + month, label: `${FULL_MONTHS[month - 1]} ${year}` };
}

export function periods(entries: Entry[], view: TimelineView, today: string): Period[] {
  const found = new Map<string, Period & { rank: number }>();
  for (const e of entries) {
    if (view.kinds.length && !view.kinds.includes(e.kind)) continue;
    const { rank, label } = period(e, today);
    const p = found.get(label);
    if (p) p.entries.push(e);
    else found.set(label, { key: label, label, rank, entries: [e] });
  }
  const way = view.newest ? -1 : 1;
  const out = [...found.values()].sort((a, b) => Number(isNaN(a.rank)) - Number(isNaN(b.rank)) || way * (a.rank - b.rank));
  for (const p of out) p.entries.sort((a, b) => (a.date && b.date ? way : 1) * order(a, b));
  return out;
}

/** "Fri 11 Dec", "Dec 2026" or "2026". */
export function dayLabel(date: FuzzyDate | null, today: string): string {
  if (!date) return "";
  const { day, month, year } = date;
  if (month === null) return String(year);
  const m = FULL_MONTHS[month - 1].slice(0, 3);
  if (day === null) return `${m} ${year}`;
  const week = DAYS[new Date(utc(closestDate(date))).getUTCDay()];
  return `${week} ${day} ${m}${year === Number(today.slice(0, 4)) ? "" : ` ${year}`}`;
}
