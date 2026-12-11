import { FuzzyDate, NO_DATE, closestDate, dateText, validDate } from "./eventDate";
import { isoDay, linkKey, linkNames } from "./card";

export type FormType = "Note" | "Person" | "Organisation" | "Event" | "Script" | "Log";

export const FORM_TYPES: FormType[] = ["Note", "Person", "Organisation", "Event", "Script", "Log"];

const FOLDERS: Record<FormType, string> = { Note: "Notes", Person: "People", Organisation: "Organisations", Event: "Events", Script: "Scripts", Log: "Notes" };

/** Everything typed into a form. Each kind of note uses the parts it needs. */
export interface Draft {
  /** A person's name, an event's description, or the title of anything else. */
  title: string;
  /** A note's text, or a log entry. */
  text: string;
  /** Names of notes, not links. */
  stories: string[];
  people: string[];
  organisations: string[];
  category: string;
  tags: string;
  alias: string;
  outlets: string[];
  oj: boolean;
  showWords: boolean;
  date: FuzzyDate;
  /** The note the form was opened from, if it's the source of an event or log entry. */
  source: string | null;
}

export const emptyDraft = (): Draft => ({
  title: "", text: "", stories: [], people: [], organisations: [], category: "", tags: "", alias: "",
  outlets: [], oj: false, showWords: false, date: { ...NO_DATE }, source: null,
});

/** Makes a name safe as a file name on every device, and in a link. */
export function safeTitle(title: string): string {
  let out = title
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/\s*:\s+/g, " - ")
    .replace(/[/\\|:]/g, "-")
    .replace(/["*?<>#^[\]\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "");
  // File names are limited to 255 bytes, and an accent or bullet takes more than one.
  const bytes = new TextEncoder();
  while (bytes.encode(out).length > 200) out = [...out].slice(0, -1).join("").trimEnd();
  return out.trim();
}

/** The name the note will have, or "" if there isn't enough to make one. */
export function noteTitle(type: FormType, d: Draft): string {
  if (type === "Log") return d.stories[0] ? `${d.stories[0]} - Log` : "";
  const title = safeTitle(d.title);
  if (type !== "Event") return title;
  return title && validDate(d.date) ? safeTitle(`${dateText(d.date)} • ${d.title}`) : "";
}

/** What has to be put right before saving, or null. */
export function problem(type: FormType, d: Draft): string | null {
  if (type === "Log") {
    if (!d.text.trim()) return "Write the log entry.";
    return d.stories.length ? null : "Choose a story.";
  }
  if (!safeTitle(d.title)) return type === "Person" ? "Enter a name." : type === "Event" ? "Describe the event." : "Enter a title.";
  if (type === "Event" && !validDate(d.date)) return d.date.year === null ? "Enter at least a year." : "That date doesn't exist.";
  return null;
}

export const notePath = (type: FormType, d: Draft) => `${FOLDERS[type]}/${noteTitle(type, d)}.md`;

type Value = string | number | boolean | null | string[] | { raw: string };

export function properties(type: FormType, d: Draft, now = new Date()): [string, Value][] {
  const links = (names: string[]) => names.map((n) => `[[${n}]]`);
  const p2 = (n: number) => String(n).padStart(2, "0");
  const tags = d.tags.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean);
  if (type === "Log") d = { ...d, category: "Log", people: [], organisations: [] };
  if (type === "Organisation" && !tags.some((t) => t.toLowerCase() === "organisation")) tags.unshift("Organisation");
  const aliases = type === "Person" ? [d.title.split(",")[0].trim()] : d.alias.split(",").map((a) => a.trim()).filter(Boolean);
  const out: [string, Value][] = [
    ["type", type === "Log" ? "Note" : type],
    ["tags", type === "Log" ? [] : tags],
    ["aliases", type === "Person" || type === "Organisation" ? aliases : []],
    ["created", { raw: `${isoDay(now)}T${p2(now.getHours())}:${p2(now.getMinutes())}` }],
    ["stories", links(type === "Log" ? d.stories.slice(0, 1) : d.stories)],
    ["organisations", links(d.organisations)],
    ["people", links(d.people)],
    ["category", type === "Event" || type === "Script" ? null : d.category.trim() || null],
  ];
  if (type === "Event")
    out.push(
      ["day", d.date.day],
      ["month", d.date.month],
      ["year", d.date.year],
      ["closestDate", { raw: closestDate(d.date) }],
      ["description", d.title.replace(/\s+/g, " ").trim()],
      ["source", d.source ? `[[${d.source}]]` : null],
    );
  if (type === "Script") out.push(["OJ", d.oj], ["showWords", d.showWords]);
  return out;
}

const scalar = (s: string) =>
  /^[A-Za-z][A-Za-z0-9 _,'’.-]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(s) ? s : JSON.stringify(s);

export function frontmatter(props: [string, Value][]): string {
  const lines = props.map(([key, v]) => {
    if (v === null) return `${key}:`;
    if (Array.isArray(v)) return v.length ? `${key}:\n${v.map((s) => `  - ${scalar(s)}`).join("\n")}` : `${key}: []`;
    if (typeof v === "object") return `${key}: ${v.raw}`;
    return `${key}: ${typeof v === "string" ? scalar(v) : String(v)}`;
  });
  return `---\n${lines.join("\n")}\n---\n`;
}

/** The whole of a new note. */
export function noteFile(type: FormType, d: Draft, now = new Date()): string {
  const top = frontmatter(properties(type, d, now));
  if (type === "Script") return top + (d.outlets.length ? `\n${d.outlets.map((o) => `#${o}\n\n\n`).join("\n")}` : "\n");
  if (type === "Note") return d.text.trim() ? `${top}\n${d.text.trim()}\n` : top;
  return top;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function logEntry(d: Draft, now = new Date()): string {
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const date = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  return `**${date} ${time}**\n${d.text.trim()}${d.source ? `\n[[${d.source}]]` : ""}\n\n`;
}

/** Adds an entry to the end of a Log, leaving all that's there alone. */
export function appendEntry(log: string, entry: string): string {
  const gap = !log || log.endsWith("\n\n") || /---\n$/.test(log) ? "" : log.endsWith("\n") ? "\n" : "\n\n";
  return log + gap + entry;
}

/**
 * Links an existing note to a story, in whichever property it already uses. Every other property is left alone.
 * Returns false if it was linked already.
 */
export function addStory(fm: Record<string, unknown>, story: string): boolean {
  const keys = Object.keys(fm);
  const named = (name: string) => keys.filter((k) => k.toLowerCase() === name);
  const candidates = [...named("stories"), ...named("story")];
  if (candidates.some((k) => linkNames(fm[k]).some((n) => linkKey(n) === linkKey(story)))) return false;
  const key = candidates.find((k) => linkNames(fm[k]).length) ?? candidates[0] ?? "stories";
  const old = fm[key];
  const link = `[[${story}]]`;
  if (Array.isArray(old)) fm[key] = [...old, link];
  else if (typeof old === "string" && old.trim()) {
    const many = old.match(/\[\[[^\]]+\]\]/g);
    fm[key] = [...(many && many.length > 1 ? many : [old]), link];
  } else fm[key] = [link];
  return true;
}
