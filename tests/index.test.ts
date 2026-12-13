import { describe, expect, it } from "vitest";
import { linkKey, linkNames, makeCard } from "../src/card";
import { NoteIndex } from "../src/noteIndex";
import { DashState } from "../src/dashState";
import { files, groupBySection, groupByStory, isForToday, openTasks, shortDate, summary } from "../src/lists";

const at = new Date(2026, 11, 11, 9).getTime();
const card = (path: string, frontmatter: Record<string, unknown> | null = {}, ctime = at) => makeCard({ path, frontmatter, ctime, mtime: ctime });

describe("links", () => {
  it("reads every way a story link is written", () => {
    expect(linkNames("[[Leak]]")).toEqual(["Leak"]);
    expect(linkNames(["[[Leak]]", "[[Stories/Boats|The boats]]"])).toEqual(["Leak", "Boats"]);
    expect(linkNames([["Leak"]])).toEqual(["Leak"]); // unquoted [[Leak]] in YAML
    expect(linkNames("[[Leak]], [[Boats]]")).toEqual(["Leak", "Boats"]);
    expect(linkNames("Smith, Jones and others")).toEqual(["Smith, Jones and others"]);
    expect(linkNames([null, "", "[[Leak#Part]]", "[[leak]]"])).toEqual(["Leak"]);
    expect(linkNames(undefined)).toEqual([]);
  });
  it("matches names whatever their case or accents' encoding", () => {
    expect(linkKey("Stories/Café.md")).toBe(linkKey("café"));
  });
});

describe("cards", () => {
  it("accepts story, stories and Stories", () => {
    for (const key of ["story", "stories", "Stories", "Story"]) expect(card("Notes/a.md", { [key]: "[[Leak]]" }).stories).toEqual(["leak"]);
    expect(card("a.md", { Stories: [], stories: ["[[Leak]]"] }).stories).toEqual(["leak"]);
  });
  it("accepts properties it doesn't know, of any kind, and leaves them alone and out of the index", () => {
    const spec = { type: "Note", stories: ["[[Leak]]"], created: "2026-12-10" };
    const extra = { Author: ["[[Jo Bloggs]]"], source: "https://example.com", rating: 4, odd: { deep: [null, { a: 1 }] }, constructor: "x", empty: null };
    const fm = { ...spec, ...extra };
    const before = JSON.stringify(fm);
    expect(card("Clippings/a.md", fm)).toEqual(card("Clippings/a.md", spec));
    expect(JSON.stringify(fm)).toBe(before);
  });
  it("uses the created property, else the file's date", () => {
    expect(card("a.md", { created: "2025-03-02T10:00" }).created).toBe("2025-03-02");
    expect(card("a.md", { created: "2025-02-31" }).created).toBe("2026-12-11");
    const utc = new Date(2026, 6, 2, 0, 30).toISOString();
    expect(card("a.md", { created: utc }).created).toBe("2026-07-02");
    expect(card("a.md", null).created).toBe("2026-12-11");
  });
  it("knows a task from a note that happens to have a status", () => {
    expect(card("t.md", { status: "todo" }).task).not.toBeNull();
    expect(card("n.md", { type: "Note", status: "todo" }).task).toBeNull();
    expect(card("n.md", { status: "draft" }).task).toBeNull();
    expect(card("o.md", { type: "News Task", status: "done", finished: "2025-08-23T18:22" }).task?.finished).toBe("2025-08-23");
  });
});

describe("index", () => {
  it("moves a note between stories when its property changes", () => {
    const ix = new NoteIndex();
    ix.set(card("a.md", { stories: ["[[Leak]]"] }));
    expect(ix.forStory("LEAK")).toHaveLength(1);
    ix.set(card("a.md", { stories: ["[[Boats]]"] }));
    expect(ix.forStory("Leak")).toHaveLength(0);
    expect(ix.forStory("Boats")).toHaveLength(1);
    ix.remove("a.md");
    expect(ix.forStory("Boats")).toHaveLength(0);
    expect(ix.createdOn("2026-12-11")).toHaveLength(0);
    expect(ix.size).toBe(0);
  });
});

describe("state", () => {
  it("remembers each story apart, follows renames and survives bad data", () => {
    let saved: unknown = null;
    const s = new DashState({ bad: 3, worse: null }, (d) => (saved = JSON.parse(JSON.stringify(d))));
    s.update("a.md", { open: true, tab: "tasks" });
    expect(s.get("b.md").open).toBe(false);
    s.rename("a.md", "c.md");
    expect(new DashState(saved, () => {}).get("c.md")).toEqual({ open: true, tab: "tasks" });
    expect(s.get("a.md").open).toBe(false);
  });
});

describe("lists", () => {
  it("groups by story then type, listing a shared note twice and no-story last", () => {
    const g = groupByStory(files([
      card("Stories/Leak.md", { type: "Story" }),
      card("n.md", { type: "Note", stories: ["[[leak]]", "[[Boats]]"] }),
      card("x.md"),
      card("t.md", { status: "todo", story: "[[Leak]]" }),
    ]));
    expect(g.map((x) => [x.story, x.count])).toEqual([["Boats", 1], ["Leak", 2], [null, 1]]);
    expect(g[1].types.map((t) => t.label)).toEqual(["Note", "Story"]);
  });
  it("puts the right tasks in today", () => {
    const t = (fm: object) => isForToday(card("t.md", { status: "todo", ...fm }), "2026-12-11");
    expect(t({ do: "2026-12-11" })).toBe(true);
    expect(t({ deadline: "2026-12-01" })).toBe(true);
    expect(t({ do: "2026-12-12" })).toBe(false);
    expect(t({})).toBe(false);
    expect(t({ status: "wait", deadline: "2026-12-01" })).toBe(false);
    expect(t({ status: "wait", do: "2026-12-01" })).toBe(true);
    expect(t({ status: "done", do: "2026-12-01" })).toBe(false);
  });
  it("puts tasks under their sections, in the order MeTasks has them", () => {
    const tasks = ["A", "B", "C", "D"].map((n, i) => card(`${n}.md`, { status: "todo", section: ["gather", "", " Scope ", "Odd"][i] }));
    const names = (all: boolean) => groupBySection(tasks, ["Scope", "Gather", "Write"], all).map((g) => [g.section, g.cards.map((c) => c.title).join()]);
    expect(names(true)).toEqual([[null, "B"], ["Scope", "C"], ["Gather", "A"], ["Write", ""], ["Odd", "D"]]);
    expect(names(false).map((g) => g[0])).toEqual([null, "Scope", "Gather", "Odd"]);
  });
  it("orders open tasks: soonest first, waiting last", () => {
    const list = openTasks([
      card("wait.md", { status: "wait", do: "2026-01-01" }),
      card("none.md", { status: "todo" }),
      card("pri.md", { status: "todo", priority: true }),
      card("soon.md", { status: "todo", deadline: "2026-12-12" }),
      card("done.md", { status: "done" }),
    ]);
    expect(list.map((c) => c.title)).toEqual(["soon", "pri", "none", "wait"]);
  });
  it("writes the summary line", () => {
    expect(summary(1, 4, 0)).toEqual(["1 task today", "4 open", "0 new files today"]);
    expect(summary(1, 4, 0, true)).toEqual(["1 task", "4 open", "0 new"]);
    expect(shortDate("2027-02-01", "2026-12-11")).toBe("1 Feb 2027");
  });
});

describe("speed", () => {
  it("handles 20,000 notes", () => {
    const ix = new NoteIndex();
    const t0 = performance.now();
    for (let i = 0; i < 20000; i++) ix.set(card(`Notes/${i}.md`, { type: "Note", tags: ["a"], stories: [`[[Story ${i % 400}]]`], people: ["[[A]]", "[[B]]"] }));
    const built = performance.now() - t0;
    const t1 = performance.now();
    expect(ix.forStory("Story 7")).toHaveLength(50);
    const found = performance.now() - t1;
    console.log(`build ${built.toFixed(0)} ms, one story ${found.toFixed(2)} ms`);
    expect(built).toBeLessThan(2000);
  });
});
