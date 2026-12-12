import { describe, expect, it } from "vitest";
import { copyText, findHighlights, reliability, sourceLine, withIds } from "../src/highlights";

const note = `---
type: Note
category: Call
---
Plain paragraph.

They said ==the pipe burst== on Monday
and it took a week to fix.

- one item
- <mark style="background: #FFF3A3A6;">a marked item</mark> ^abc123
- another

\`\`\`
==not this==
\`\`\`
`;

describe("findHighlights", () => {
  it("finds marked paragraphs and list items, whole, without marks", () => {
    const h = findHighlights(note);
    expect(h.map((x) => [x.from, x.to, x.text, x.id])).toEqual([
      [6, 7, "They said the pipe burst on Monday\nand it took a week to fix.", null],
      [10, 10, "- a marked item", "abc123"],
    ]);
  });
});

describe("withIds", () => {
  it("adds missing block IDs and can take the marks out", () => {
    const { text, highlights } = withIds(note, () => "new001", true);
    const lines = text.split("\n");
    expect(lines[7]).toBe("and it took a week to fix. ^new001");
    expect(lines[6]).toBe("They said the pipe burst on Monday");
    expect(lines[10]).toBe("- a marked item ^abc123");
    expect(highlights.map((h) => h.id)).toEqual(["new001", "abc123"]);
    expect(text).toContain("==not this==");
  });
  it("leaves the marks when asked", () => {
    expect(withIds(note, () => "x1", false).text).toContain("==the pipe burst==");
  });
});

describe("source lines", () => {
  it("rates by category", () => {
    expect(reliability(["Call"])).toBe("#Confirmed");
    expect(reliability(["News report"])).toBe("#Confirmed".replace("Confirmed", "Reported"));
    expect(reliability([])).toBe("#Unconfirmed");
  });
  it("adds the category unless the title already has it", () => {
    expect(sourceLine({ name: "Local paper", categories: ["News report"] })).toBe("👁️‍🗨️ [[Local paper|News report, Local paper]] #Reported");
  });
  it("groups each note's highlights above its source", () => {
    const h = findHighlights(note);
    const src = { name: "Call with Jo", categories: ["Call"] };
    expect(sourceLine(src)).toBe("👁️‍🗨️ [[Call with Jo|Call with Jo]] #Confirmed");
    const ids = withIds(note, () => "new001", false).highlights;
    expect(copyText([{ source: src, highlights: ids }], true)).toBe("![[Call with Jo#^new001]]\n\n![[Call with Jo#^abc123]]\n\n👁️‍🗨️ [[Call with Jo|Call with Jo]] #Confirmed");
    expect(copyText([{ source: src, highlights: h }], false).startsWith("They said the pipe burst")).toBe(true);
  });
});
