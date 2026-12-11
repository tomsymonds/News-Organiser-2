import { Card, isTask, isType } from "./card";

export interface Group {
  label: string;
  cards: Card[];
}

export interface StoryGroup {
  /** null: notes with no story. */
  story: string | null;
  types: Group[];
  count: number;
}

const newest = (a: Card, b: Card) => b.ctime - a.ctime || a.title.localeCompare(b.title);
const byName = (a: string, b: string) => a.localeCompare(b, "en-GB", { sensitivity: "base" });

/** Files to list: not tasks, and not the story's own note. */
export function files(cards: Card[], except?: string): Card[] {
  return cards.filter((c) => !isTask(c) && c.path !== except).sort(newest);
}

export function groupByType(cards: Card[]): Group[] {
  const groups = new Map<string, Group>();
  for (const c of cards) {
    const key = c.type.toLowerCase();
    const g = groups.get(key);
    if (g) g.cards.push(c);
    else groups.set(key, { label: c.type || "Other", cards: [c] });
  }
  return [...groups.values()].sort((a, b) => Number(a.label === "Other") - Number(b.label === "Other") || byName(a.label, b.label));
}

/** Story, then type. A note in two stories is listed under both; a Story note goes under itself. */
export function groupByStory(cards: Card[]): StoryGroup[] {
  const groups = new Map<string, { story: string | null; cards: Card[] }>();
  for (const c of cards) {
    const names: (string | null)[] = isType(c, "Story") ? [c.title] : c.storyNames.length ? c.storyNames : [null];
    for (const story of names) {
      const key = story === null ? "" : story.normalize("NFC").toLowerCase();
      const g = groups.get(key);
      if (g) g.cards.push(c);
      else groups.set(key, { story, cards: [c] });
    }
  }
  return [...groups.values()]
    .sort((a, b) => Number(a.story === null) - Number(b.story === null) || byName(a.story ?? "", b.story ?? ""))
    .map((g) => ({ story: g.story, types: groupByType(g.cards), count: g.cards.length }));
}

export function openTasks(cards: Card[]): Card[] {
  return cards.filter((c) => c.task?.status === "todo" || c.task?.status === "wait").sort(taskOrder);
}

/** Tasks under their sections, as MeTasks has them: those in none first, then each section in order. */
export function groupBySection(tasks: Card[], sections: string[], showEmpty: boolean): { section: string | null; cards: Card[] }[] {
  const none: Card[] = [];
  const groups = new Map<string, { section: string | null; cards: Card[] }>();
  for (const section of sections) groups.set(section.trim().toLowerCase(), { section, cards: [] });
  for (const c of tasks) {
    const section = c.task?.section;
    if (!section) {
      none.push(c);
      continue;
    }
    const key = section.toLowerCase();
    const g = groups.get(key) ?? { section, cards: [] };
    groups.set(key, g);
    g.cards.push(c);
  }
  const out = [...groups.values()].filter((g) => showEmpty || g.cards.length);
  return none.length ? [{ section: null, cards: none }, ...out] : out;
}

/** The same rule as MeTasks' Today list: the do date or deadline has come; for a waiting task, its review date. */
export function isForToday(card: Card, today: string): boolean {
  const t = card.task;
  if (!t) return false;
  const started = t.do !== null && t.do <= today;
  if (t.status === "wait") return started;
  return t.status === "todo" && (started || (t.deadline !== null && t.deadline <= today));
}

function taskOrder(a: Card, b: Card): number {
  const date = (c: Card) => [c.task!.do, c.task!.deadline].filter((d): d is string => d !== null).sort()[0] ?? "9999";
  const wait = (c: Card) => Number(c.task!.status === "wait");
  return wait(a) - wait(b) || date(a).localeCompare(date(b)) || Number(b.task!.priority) - Number(a.task!.priority) || byName(a.title, b.title);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The line shown while a dashboard is closed. `open` is left out of the Today dashboard. */
export function summary(today: number, open: number | null, newFiles: number, short = false): string[] {
  if (short) return [plural(today, "task", "tasks"), ...(open === null ? [] : [`${open} open`]), `${newFiles} new`];
  const out = [plural(today, "task today", "tasks today")];
  if (open !== null) out.push(`${open} open`);
  out.push(plural(newFiles, "new file today", "new files today"));
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "11 Dec", with the year if it isn't this one. */
export function shortDate(iso: string, today: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}${iso.slice(0, 4) === today.slice(0, 4) ? "" : ` ${y}`}`;
}
