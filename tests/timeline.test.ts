import { describe, expect, it } from "vitest";
import { makeCard } from "../src/card";
import { DashState } from "../src/dashState";
import { Entry, dailyDate, dayLabel, eventEntry, logEntries, parseLog, periods, plainText, taskEntries } from "../src/timeline";

const card = (title: string, frontmatter: Record<string, unknown> = {}) => makeCard({ path: `x/${title}.md`, ctime: 1, mtime: 1, frontmatter });
const ALL = { kinds: [], newest: true };

describe("reading a log", () => {
  const heads = (text: string) => parseLog(text).entries.map((e) => [e.date.day, e.date.month, e.date.year, e.time]);
  it("knows every way an entry's date has been written", () => {
    expect(heads("**Friday 11 December 2026 17:45**\nx")).toEqual([[11, 12, 2026, "17:45"]]);
    expect(heads("**Monday 5 January 2026**\nx")).toEqual([[5, 1, 2026, null]]);
    expect(heads("Monday 5 January 2026\nx")).toEqual([[5, 1, 2026, null]]);
    expect(heads("**[[8-12-2026]] 00:14**\nx")).toEqual([[8, 12, 2026, "00:14"]]);
    expect(heads("**06-01-2026 14:20**: rang them")).toEqual([[6, 1, 2026, "14:20"]]);
    expect(heads("### 3rd Sept 2025\nx")).toEqual([[3, 9, 2025, null]]);
    expect(heads("**2025-03-02 9.05**\nx")).toEqual([[2, 3, 2025, "09:05"]]);
  });
  it("isn't taken in by dates in the writing, or dates that don't exist", () => {
    expect(heads("**1 May 2026**\n5 January 2026 is when it began.\n31 February 2026\n**Bold** 5 January 2026\n12 people in 2026")).toHaveLength(1);
  });
  it("keeps each entry's writing, its line, and what comes before the first date", () => {
    const text = "---\ncreated: 2026-01-01\n---\n\n- A loose entry\n\n**1 May 2026 10:00**\nRang [[Jo Bloggs, MP|Jo]].\nNo reply.\n\n**2 May 2026**\n\n**3 May 2026**: short one\n";
    const { entries, undated } = logEntries(card("Leak - Log"), text);
    expect(entries.map((e) => [e.text, e.line])).toEqual([["Rang Jo.\nNo reply.", 6], ["short one", 12]]);
    expect(undated).toBe(4);
    expect(parseLog("---\na: 1\n---\n## Log\n\n").undated).toBeNull();
  });
  it("takes out Markdown", () => {
    expect(plainText("- [x] **Bold** and ==marked== [site](https://a.b) ![[pic.png]] <mark>hi</mark> [[a/b]] ^abc123")).toBe("Bold and marked site  hi b");
  });
});

describe("tasks", () => {
  const log = "## Subtasks\n- [x] Ring\n## Log\n\n**[[8-12-2026]] 00:14**\nFinished: Ring the office\nFinished: Book it\n\n**[[9-12-2026]] 10:00**\nStatus: Done";
  it("gives finished steps, and the task once it's done", () => {
    expect(taskEntries(card("Plan", { status: "todo" }), log).map((e) => [e.text, e.about, e.line])).toEqual([["Ring the office", "Plan", 5], ["Book it", "Plan", 6]]);
    expect(taskEntries(card("Plan", { status: "done", finished: "2026-12-09" }), log).at(-1)).toMatchObject({ text: "Plan", date: { day: 9, month: 12, year: 2026 } });
    expect(taskEntries(card("Plan", { status: "dropped", finished: "2026-12-09" }), "")).toEqual([]);
  });
});

describe("events", () => {
  const date = (title: string, fm: object) => eventEntry(card(title, { type: "Event", ...fm })).date;
  it("never make up a day or month", () => {
    expect(date("Dec 2026 • A", { day: null, month: 12, year: 2026, closestDate: "2026-12-01T00:00:00.000Z" })).toEqual({ day: null, month: 12, year: 2026 });
    expect(date("2026 • A", { day: "", month: "", year: "2026", closestDate: "2026-01-01" })).toEqual({ day: null, month: null, year: 2026 });
    expect(date("2026 • A", { closestDate: "2026-01-01" })).toEqual({ day: null, month: null, year: 2026 });
    expect(date("3 Dec 2026 • A", {})).toEqual({ day: 3, month: 12, year: 2026 });
    expect(date("A", { closestDate: "2026-12-04" })).toEqual({ day: 4, month: 12, year: 2026 });
    expect(date("A", {})).toBeNull();
  });
  it("show what happened", () => {
    expect(eventEntry(card("3 Dec 2026 • A thing", { type: "Event" })).text).toBe("A thing");
    expect(eventEntry(card("3 Dec 2026 • A thing", { type: "Event", description: "A thing: full" })).text).toBe("A thing: full");
  });
});

it("knows Daily Notes by name", () => {
  expect(dailyDate("11-12-2026")).toEqual({ day: 11, month: 12, year: 2026 });
  expect(dailyDate("31-02-2026")).toBeNull();
  expect(dailyDate("Plan 11-12-2026")).toBeNull();
});

describe("the order", () => {
  const e = (text: string, y: number | null, m: number | null = null, d: number | null = null, time: string | null = null): Entry => ({ kind: "event", text, date: y === null ? null : { day: d, month: m, year: y }, time, about: null, path: text, line: null });
  // Friday; the week began on Monday the 7th.
  const today = "2026-12-11";
  const list = [e("wed", 2026, 12, 9), e("thu late", 2026, 12, 10, "17:00"), e("thu early", 2026, 12, 10, "09:00"), e("sun", 2026, 12, 6), e("mon 30", 2026, 11, 30), e("sun 29", 2026, 11, 29), e("december", 2026, 12), e("jan 1", 2026, 1, 1), e("january", 2026, 1), e("the year", 2026), e("last dec", 2025, 12, 31), e("sunday", 2026, 12, 13), e("next", 2026, 12, 14), e("far", 2027), e("none", null)];
  const shape = (newest: boolean) => periods(list, { kinds: [], newest }, today).map((p) => `${p.label}: ${p.entries.map((x) => x.text).join(", ")}`);
  it("is by week, then month, newest first", () => {
    expect(shape(true)).toEqual(["Later: far", "Next week: next", "This week: sunday, thu late, thu early, wed", "Last week: sun, mon 30", "December 2026: december", "November 2026: sun 29", "January 2026: jan 1, january", "2026: the year", "December 2025: last dec", "No date: none"]);
  });
  it("turns round, with a year or month at its start", () => {
    expect(shape(false)).toEqual(["December 2025: last dec", "2026: the year", "January 2026: january, jan 1", "November 2026: sun 29", "December 2026: december", "Last week: mon 30, sun", "This week: wed, thu early, thu late, sunday", "Next week: next", "Later: far", "No date: none"]);
  });
  it("can show only some kinds", () => {
    expect(periods([...list, { ...e("a log", 2026, 12, 9), kind: "log" }], { kinds: ["log"], newest: true }, today).map((p) => p.entries.length)).toEqual([1]);
    expect(periods(list, { ...ALL, kinds: [] }, today)).toHaveLength(10);
  });
  it("labels days, months and years", () => {
    expect([{ day: 11, month: 12, year: 2026 }, { day: 1, month: 2, year: 2025 }, { day: null, month: 2, year: 2025 }, { day: null, month: null, year: 2025 }].map((d) => dayLabel(d, today))).toEqual(["Fri 11 Dec", "Sat 1 Feb 2025", "Feb 2025", "2025"]);
  });
});

it("remembers how a timeline was left", () => {
  let saved: unknown;
  new DashState(null, (d) => (saved = JSON.parse(JSON.stringify(d)))).update("a.md", { open: true, timeline: { kinds: ["log"], newest: false } });
  expect(new DashState(saved, () => {}).timeline("a.md")).toEqual({ kinds: ["log"], newest: false });
  expect(new DashState({ "a.md": { open: true, timeline: { kinds: "x" } } }, () => {}).timeline("a.md")).toEqual(ALL);
});

import { sectionUnder } from "../src/timeline";
describe("sectionUnder", () => {
  it("takes what's under a heading, up to the next heading of any level", () => {
    const t = "Shift: Late\n#### [[Leak]]\n\nCouncil confirmed.\n- [[Call Jo]]\n\n##### Tasks\n- done\n#### [[Other]]\nx";
    expect(sectionUnder(t, 1)).toBe("Council confirmed.\n- [[Call Jo]]");
    expect(sectionUnder(t, 8)).toBe("x");
  });
});
