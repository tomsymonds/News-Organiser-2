import * as chrono from "chrono-node/en";

/** A date that may be missing its day, or its day and month. */
export interface FuzzyDate {
  day: number | null;
  month: number | null;
  year: number | null;
}

export const NO_DATE: FuzzyDate = { day: null, month: null, year: null };

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Words before a date that go with it: "on 3 May", "in early 2019". */
const LEAD = /(?:^|\s)(?:(?:on|in|by|during|since|from)\s+)?(?:(?:early|mid|late)[\s-]+)?$/i;

/** Finds the first date in some text, and the text without it. */
export function findDate(text: string, now = new Date()): { date: FuzzyDate; rest: string } | null {
  let found: { date: FuzzyDate; at: number; length: number } | null = null;
  for (const r of chrono.GB.parse(text, now)) {
    // "march" and "sat" in lower case, with nothing else, are more likely verbs.
    if (/^(?:on |in )?(?:march|mar|may|sat|sun)$/.test(r.text)) continue;
    const s = r.start;
    const date: FuzzyDate = { day: null, month: null, year: null };
    if (s.isCertain("day") || s.isCertain("weekday")) {
      date.day = s.get("day");
      date.month = s.get("month");
      date.year = s.get("year");
    } else if (s.isCertain("month")) {
      date.month = s.get("month");
      date.year = s.get("year");
    } else if (s.isCertain("year")) {
      date.year = s.get("year");
    }
    // With no year given, it's this one.
    if (s.isCertain("month") && !s.isCertain("year")) date.year = now.getFullYear();
    // A time on its own ("at 5pm") isn't a date.
    if (date.year === null || !validDate(date)) continue;
    found = { date, at: r.index, length: r.text.length };
    break;
  }
  if (!found) {
    const m = /(^|\b(?:in|by|since|during|from|early|mid|late)[\s-]+)((?:1[5-9]|20)\d\d)(?![\w,.-]*\d)\b/i.exec(text) ?? /()\b((?:1[5-9]|20)\d\d)[.\s]*$/.exec(text);
    if (!m) return null;
    const at = m.index + m[1].length;
    found = { date: { ...NO_DATE, year: Number(m[2]) }, at, length: 4 };
  }
  const before = text.slice(0, found.at).replace(LEAD, " ");
  const rest = `${before} ${text.slice(found.at + found.length).replace(/^[\s,:;•–-]+/, "")}`.replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").trim().replace(/^[,.;:]\s*/, "");
  return { date: found.date, rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

export function validDate({ day, month, year }: FuzzyDate): boolean {
  if (year === null || !Number.isInteger(year) || year < 1000 || year > 2999) return false;
  if (month === null) return day === null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  return day === null || (Number.isInteger(day) && day >= 1 && day <= new Date(year, month, 0).getDate());
}

/** "3 May 2026", "May 2026" or "2026" */
export function dateText({ day, month, year }: FuzzyDate): string {
  return [day, month === null ? null : MONTHS[month - 1], year].filter((p) => p !== null).join(" ");
}

/** The date used for sorting: the start of the month or year where the day or month isn't known. */
export function closestDate({ day, month, year }: FuzzyDate): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${year}-${p(month ?? 1)}-${p(day ?? 1)}`;
}
