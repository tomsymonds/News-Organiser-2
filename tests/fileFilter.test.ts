import { describe, expect, it } from "vitest";
import { makeCard } from "../src/card";
import { DashState } from "../src/dashState";
import { NEW_LIST, available, categoriesFor, choices, filter, group, readListView, readOptions, readViews, sameView, viewOf } from "../src/fileFilter";

const card = (title: string, fm: Record<string, unknown> = {}, tags: string[] = []) => makeCard({ path: `x/${title}.md`, ctime: 1, mtime: 1, frontmatter: fm, tags });
const cards = [
  card("Memo", { type: "Note", Category: "Summary", created: "2026-12-01", story: "[[Leak]]", tags: ["Note", "urgent"] }),
  card("Café call", { type: "Note", category: ["Call", "Summary"], created: "2026-12-03", stories: ["[[leak]]", "[[Boats]]"] }),
  card("Jo Bloggs, MP", { type: "Person", aliases: ["Joanna"], created: "2026-12-02", Stories: "[[Leak]]" }),
  card("Six piece", { type: "Script", created: "2026-12-04", stories: "[[Boats]]" }, ["#Six", "#AMBulls"]),
  card("Bulletin 10", { type: "script", created: "2026-12-05" }, ["#AmBulls", "#AmBulls"]),
  card("Bulletin 9", { type: "Script", created: "2026-12-05" }, ["#AmBulls"]),
];
const list = (patch = {}) => filter(cards, { ...NEW_LIST, ...patch }).map((c) => c.title);

describe("filtering", () => {
  it("takes any button in a row, and every row", () => {
    expect(list({ types: ["note", "person"] })).toEqual(["Café call", "Jo Bloggs, MP", "Memo"]);
    expect(list({ types: ["note"], categories: ["call"] })).toEqual(["Café call"]);
    expect(list({ categories: ["summary"] })).toEqual(["Café call", "Memo"]);
    expect(list({ tags: ["ambulls"] })).toEqual(["Bulletin 9", "Bulletin 10", "Six piece"]);
  });
  it("searches titles and other names, whatever the accents, case or word order", () => {
    expect(list({ search: "cafe" })).toEqual(["Café call"]);
    expect(list({ search: "MP blog" })).toEqual(["Jo Bloggs, MP"]);
    expect(list({ search: "joanna" })).toEqual(["Jo Bloggs, MP"]);
    expect(list({ search: " " })).toHaveLength(6);
  });
  it("sorts", () => {
    expect(list({ sort: "oldest" })[0]).toBe("Memo");
    expect(list({ sort: "name" }).slice(0, 2)).toEqual(["Bulletin 9", "Bulletin 10"]);
  });
});

describe("buttons", () => {
  it("offers each value once, in its usual spelling, and not tags that repeat the type", () => {
    expect(choices(cards, "tags").map((c) => [c.label, c.count])).toEqual([["AmBulls", 3], ["Six", 1], ["urgent", 1]]);
    expect(choices(cards, "types").map((c) => [c.label, c.count])).toEqual([["Note", 2], ["Person", 1], ["Script", 3]]);
  });
  it("offers only the categories of the types picked", () => {
    const people = [...cards, card("Ann", { type: "person", category: "Lawyer" })];
    expect(categoriesFor(people, []).map((c) => c.label)).toEqual(["Call", "Lawyer", "Summary"]);
    expect(categoriesFor(people, ["note"]).map((c) => [c.label, c.count])).toEqual([["Call", 1], ["Summary", 2]]);
    expect(categoriesFor(people, ["person", "script"]).map((c) => c.label)).toEqual(["Lawyer"]);
    expect(categoriesFor(people, ["script"])).toEqual([]);
  });
  it("knows which would find nothing", () => {
    const can = available(cards, { ...NEW_LIST, types: ["script"] }, "categories");
    expect([...can]).toEqual([]);
    expect([...available(cards, { ...NEW_LIST, types: ["script"] }, "types")]).toEqual(["note", "person", "script"]);
  });
});

describe("grouping", () => {
  it("goes story, type, category, with the unfiled last", () => {
    const g = group(filter(cards, NEW_LIST), ["story", "type", "category"]);
    expect(g.map((x) => [x.label, x.count, x.story ?? null])).toEqual([["Boats", 2, "Boats"], ["leak", 3, "leak"], ["No story", 2, null]]);
    const leak = g[1];
    expect(leak.groups.map((x) => x.label)).toEqual(["Note", "Person"]);
    expect(leak.groups[0].groups.map((x) => [x.label, x.cards.length])).toEqual([["Call", 1], ["Summary", 2]]);
    expect(leak.groups[1].cards).toHaveLength(1);
  });
  it("finds a story's notes however the property is written", () => {
    expect(cards.filter((c) => c.stories.includes("leak"))).toHaveLength(3);
  });
});

describe("saved views", () => {
  const view = { ...NEW_LIST, types: ["note", "person"], search: "cafe ", shut: ["/note"] };
  it("leave out closed headings, and match whatever order things were picked in", () => {
    expect(viewOf(view)).not.toHaveProperty("shut");
    expect(sameView(viewOf(view), { ...view, types: ["person", "note"] })).toBe(true);
    expect(sameView(viewOf(view), { ...view, sort: "oldest" })).toBe(false);
  });
  it("are read by story, ignoring bad data", () => {
    const saved = JSON.parse(JSON.stringify({ leak: [{ name: "A", ...viewOf(view) }, { name: " " }, null], boats: "no", tides: [] }));
    expect(readViews(saved)).toEqual({ leak: [{ name: "A", ...viewOf(view) }] });
    expect(readViews(null)).toEqual({});
  });
});

describe("a list's state", () => {
  it("is kept for each list, and survives bad data", () => {
    let saved: unknown;
    const s = new DashState(null, (d) => (saved = JSON.parse(JSON.stringify(d))));
    s.updateList("a.md", "files", { ...NEW_LIST, types: ["note"], search: "x" });
    const again = new DashState(saved, () => {});
    expect(again.list("a.md", "files").types).toEqual(["note"]);
    expect(again.list("a.md", "scripts")).toEqual(NEW_LIST);
    expect(readListView({ types: "no", sort: "odd", shut: [1] })).toEqual(NEW_LIST);
  });
  it("reads a block's options", () => {
    expect(readOptions("story: [[Leak]]\nType: Script")).toEqual({ story: "Leak", type: "Script" });
    expect(readOptions("")).toEqual({ story: null, type: null });
  });
});

it("is quick with 20,000 notes", () => {
  const many = Array.from({ length: 20000 }, (_, i) => card(`Bulk note ${i}`, { type: ["Note", "Person", "Event"][i % 3], category: `C${i % 12}`, stories: [`[[S${i % 400}]]`], tags: [`t${i % 60}`] }));
  const t = performance.now();
  const view = { ...NEW_LIST, types: ["note"], search: "note 1" };
  const found = filter(many, view);
  group(found, ["story", "type", "category"]);
  for (const f of ["types", "categories", "tags"] as const) {
    choices(many, f);
    available(many, view, f);
  }
  expect(performance.now() - t).toBeLessThan(800);
});
