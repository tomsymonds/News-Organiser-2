import { describe, expect, it } from "vitest";
import { recentLabel, recentStories } from "../src/lists";
import { Card } from "../src/card";

const card = (p: Partial<Card>): Card => ({ path: "x.md", title: "x", type: "Note", stories: [], storyNames: [], people: [], organisations: [], categories: [], tags: [], aliases: [], created: "2026-12-01", ctime: 0, mtime: 0, task: null, event: null, ...p });
const day = 86400000;
const now = new Date(2026, 11, 12, 13, 0).getTime();

describe("recentStories", () => {
  it("counts changes to the story and to notes in it, newest first", () => {
    const cards = [
      card({ path: "Stories/Leak.md", title: "Leak", type: "Story", mtime: now - 10 * day }),
      card({ path: "Stories/Boats.md", title: "Boats", type: "Story", mtime: now - 2 * day }),
      card({ path: "Stories/Old.md", title: "Old", type: "Story", mtime: now - 9 * day }),
      card({ path: "Notes/a.md", stories: ["leak"], mtime: now - day }),
      card({ path: "Notes/b.md", stories: ["old"], mtime: now - 8 * day }),
      card({ path: "Notes/c.md", stories: ["missing"], mtime: now }),
    ];
    const r = recentStories(cards, now - 5 * day);
    expect(r.map((s) => [s.card.title, s.changed])).toEqual([["Leak", now - day], ["Boats", now - 2 * day]]);
  });
});

describe("recentLabel", () => {
  const at = new Date(2026, 11, 12, 13, 0);
  it("names today, yesterday and weekdays", () => {
    expect(recentLabel(new Date(2026, 11, 12, 9).getTime(), at)).toBe("Today");
    expect(recentLabel(new Date(2026, 11, 11, 23).getTime(), at)).toBe("Yesterday");
    expect(recentLabel(new Date(2026, 11, 9, 9).getTime(), at)).toBe("Wed");
  });
});
