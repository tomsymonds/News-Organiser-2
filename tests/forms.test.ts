import { describe, expect, it } from "vitest";
import { makeCard } from "../src/card";
import { closestDate, dateText, findDate, validDate } from "../src/eventDate";
import { addStory, appendEntry, emptyDraft, logEntry, noteFile, notePath, problem, safeTitle } from "../src/newNote";
import { similar } from "../src/similar";

const now = new Date(2026, 11, 11, 17, 30); // a Friday
const find = (t: string) => {
  const f = findDate(t, now);
  return f && [f.date.day, f.date.month, f.date.year, f.rest];
};

describe("event dates", () => {
  it("reads full, month and year dates, British way round", () => {
    expect(find("3 May 2025 Police raid a house")).toEqual([3, 5, 2025, "Police raid a house"]);
    expect(find("Police raid a house on 3/5/2025")).toEqual([3, 5, 2025, "Police raid a house"]);
    expect(find("in May 2025 the inquiry opens")).toEqual([null, 5, 2025, "The inquiry opens"]);
    expect(find("Inquiry opens in 2019")).toEqual([null, null, 2019, "Inquiry opens"]);
    expect(find("1987")).toEqual([null, null, 1987, ""]);
    expect(find("March: budget")).toEqual([null, 3, 2026, "Budget"]);
    expect(find("On Tuesday the minister resigns")).toEqual([8, 12, 2026, "The minister resigns"]);
    expect(find("Yesterday, the report leaks")).toEqual([10, 12, 2026, "The report leaks"]);
  });
  it("isn't fooled by words and numbers that aren't dates", () => {
    for (const t of ["The police may appeal", "About 2000 people march on parliament", "Meeting at 5pm", "Fine of £1,950 paid", ""]) expect(find(t), t).toBeNull();
  });
  it("accepts a missing day or month but not an impossible date", () => {
    expect(validDate({ day: 29, month: 2, year: 2024 })).toBe(true);
    for (const d of [{ day: 29, month: 2, year: 2025 }, { day: 3, month: null, year: 2025 }, { day: null, month: 13, year: 2025 }, { day: null, month: null, year: null }]) expect(validDate(d)).toBe(false);
    expect(closestDate({ day: null, month: 4, year: 2026 })).toBe("2026-04-01");
    expect(closestDate({ day: null, month: null, year: 2026 })).toBe("2026-01-01");
    expect(dateText({ day: null, month: 4, year: 2026 })).toBe("Apr 2026");
  });
});

describe("new notes", () => {
  it("makes safe file names", () => {
    expect(safeTitle(' Police: "man/woman" held? [[x]] #tag ')).toBe("Police - man-woman held x tag");
    expect(safeTitle("...")).toBe("");
    expect(new TextEncoder().encode(safeTitle("é".repeat(400))).length).toBeLessThanOrEqual(200);
    expect(safeTitle("Meeting 10:30")).toBe("Meeting 10-30");
  });
  it("writes a note with the standard properties", () => {
    const d = { ...emptyDraft(), title: "Leak memo", stories: ["Leak"], category: "Summary", people: ["Jo Bloggs, Editor"], tags: "#one two", text: "Hello" };
    expect(notePath("Note", d)).toBe("Notes/Leak memo.md");
    expect(noteFile("Note", d, now)).toBe(`---
type: Note
tags:
  - one
  - two
aliases: []
created: 2026-12-11T17:30
stories:
  - "[[Leak]]"
organisations: []
people:
  - "[[Jo Bloggs, Editor]]"
category: Summary
---

Hello
`);
  });
  it("gives a person their name as an alias", () => {
    expect(noteFile("Person", { ...emptyDraft(), title: "Jo Bloggs, Editor: News" }, now)).toContain("aliases:\n  - Jo Bloggs\n");
  });
  it("gives an organisation its short name as an alias, and its tag", () => {
    const f = noteFile("Organisation", { ...emptyDraft(), title: "Home Office", alias: "HO" }, now);
    expect(f).toContain("aliases:\n  - HO\n");
    expect(f).toContain("tags:\n  - Organisation\n");
  });
  it("names an event by its date and keeps its missing parts blank", () => {
    const d = { ...emptyDraft(), title: "Inquiry: part 1/2", date: { day: null, month: 4, year: 2026 }, source: "Memo" };
    expect(notePath("Event", d)).toBe("Events/Apr 2026 • Inquiry - part 1-2.md");
    const f = noteFile("Event", d, now);
    expect(f).toContain('day:\nmonth: 4\nyear: 2026\nclosestDate: 2026-04-01\ndescription: "Inquiry: part 1/2"\nsource: "[[Memo]]"\n');
  });
  it("gives each outlet in a script its own section", () => {
    const f = noteFile("Script", { ...emptyDraft(), title: "Leak", outlets: ["AMBulls", "Six"], oj: true }, now);
    expect(f).toMatch(/OJ: true\nshowWords: false\n---\n\n#AMBulls\n\n\n\n#Six\n\n\n$/);
  });
  it("quotes values that YAML would misread", () => {
    expect(noteFile("Note", { ...emptyDraft(), title: "x", category: "yes" }, now)).toContain('category: "yes"');
    expect(noteFile("Person", { ...emptyDraft(), title: "007" }, now)).toContain('- "007"');
  });
  it("says what's missing", () => {
    const d = emptyDraft();
    expect(problem("Note", d)).toBe("Enter a title.");
    expect(problem("Event", { ...d, title: "x" })).toBe("Enter at least a year.");
    expect(problem("Log", { ...d, text: "x" })).toBe("Choose a story.");
    expect(problem("Log", { ...d, text: "x", stories: ["Leak"] })).toBeNull();
  });
});

describe("logs", () => {
  it("adds to the end without touching the rest", () => {
    const entry = logEntry({ ...emptyDraft(), text: "Rang them", source: "Memo" }, now);
    expect(entry).toBe("**Friday 11 December 2026 17:30**\nRang them\n[[Memo]]\n\n");
    for (const old of ["---\ntype: Note\n---\n", "a", "a\n", "a\n\n"]) expect(appendEntry(old, entry).startsWith(old)).toBe(true);
    expect(appendEntry("a", "b")).toBe("a\n\nb");
  });
});

describe("linking an existing note to a story", () => {
  const add = (fm: Record<string, unknown>) => [addStory(fm, "Leak"), fm];
  it("uses the property the note has, and leaves others alone", () => {
    expect(add({ Stories: ["[[A]]"], Author: "x" })).toEqual([true, { Stories: ["[[A]]", "[[Leak]]"], Author: "x" }]);
    expect(add({ stories: null, story: "[[A]]" })).toEqual([true, { stories: null, story: ["[[A]]", "[[Leak]]"] }]);
    expect(add({ stories: "[[A]], [[B]]" })).toEqual([true, { stories: ["[[A]]", "[[B]]", "[[Leak]]"] }]);
    expect(add({})).toEqual([true, { stories: ["[[Leak]]"] }]);
    expect(add({ story: "[[leak]]" })).toEqual([false, { story: "[[leak]]" }]);
  });
});

describe("similar titles", () => {
  const c = (title: string, type = "Note", extra = {}) => makeCard({ path: `x/${title}.md`, ctime: 1, mtime: 1, frontmatter: { type, ...extra } });
  const cards = [c("Jo Bloggs, Editor", "Person", { aliases: ["Joanna Bloggs"] }), c("Bloggs statement"), c("3 May 2025 • Police raid a house", "Event"), c("Café closure"), c("Unrelated")];
  const find = (t: string, type = "Note") => similar(cards, t, type).map((x) => x.title);
  it("matches part-typed, misspelt and accented titles, and other names", () => {
    expect(find("jo b", "Person")[0]).toBe("Jo Bloggs, Editor");
    expect(find("jo blo", "Person")).toEqual(["Jo Bloggs, Editor"]);
    expect(find("Jo Blogs", "Person")[0]).toBe("Jo Bloggs, Editor");
    expect(find("joanna", "Person")).toEqual(["Jo Bloggs, Editor"]);
    expect(find("cafe closures")).toEqual(["Café closure"]);
    expect(find("police raid on house", "Event")).toEqual(["3 May 2025 • Police raid a house"]);
  });
  it("only finds the same type, and nothing for nothing", () => {
    expect(find("bloggs")).toEqual(["Bloggs statement"]);
    expect(find("bloggs", "Person")).toEqual(["Jo Bloggs, Editor"]);
    expect(find("bloggs", "Organisation")).toEqual([]);
    expect(find("")).toEqual([]);
    expect(find("the")).toEqual([]);
  });
  it("is quick with 20,000 notes", () => {
    const many = Array.from({ length: 20000 }, (_, i) => c(`Bulk note about thing ${i}`));
    similar(many, "bulk thing", "Note");
    const t = performance.now();
    similar(many, "bulk thing 199", "Note");
    expect(performance.now() - t).toBeLessThan(250);
  });
});
