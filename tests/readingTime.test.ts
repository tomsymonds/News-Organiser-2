import { describe, expect, it } from "vitest";
import { countWords, formatTime, readingMarks, scriptOptions } from "../src/readingTime";

const doc = `---
type: Script
---
#AMBulls
One two three four
five six.

<b>Seven</b> |PAUSE HERE| eight

#### Next
Nine ten`;

describe("reading times", () => {
  it("counts spoken words only", () => {
    expect(countWords("<b>Seven</b> |PAUSE HERE| eight")).toBe(2);
  });
  it("knows a script", () => {
    expect(scriptOptions(doc)).toEqual({ script: true, showWords: false });
    expect(scriptOptions("---\ntype: Note\n---\n").script).toBe(false);
  });
  it("marks each paragraph, and each heading's or outlet tag's section", () => {
    const marks = readingMarks(doc);
    const at = (p: number) => doc.slice(0, p).split("\n").pop();
    expect(marks.map((m) => [m.words, m.section, at(m.pos)])).toEqual([
      [8, true, "#AMBulls"],
      [6, false, "five six."],
      [2, false, "<b>Seven</b> |PAUSE HERE| eight"],
      [2, true, "#### Next"],
      [2, false, "Nine ten"],
    ]);
  });
  it("formats like version 1", () => {
    expect(formatTime(100, 158, false)).toBe(`38"`);
    expect(formatTime(316, 158, false)).toBe(`2'`);
    expect(formatTime(200, 158, true)).toBe("1 min 16 sec");
  });
});

import { sourceMarkup } from "../src/sourceLine";
describe("sourceMarkup", () => {
  it("writes the vault's source line", () => {
    expect(sourceMarkup("[[Call with Jo|old]]", "Call, Jo", "Confirmed")).toBe("👁️‍🗨️ [[Call with Jo|Call, Jo]] #Confirmed");
    expect(sourceMarkup("👁️‍🗨️ https://bbc.co.uk/x", "BBC News", "Reported")).toBe("👁️‍🗨️ [BBC News](https://bbc.co.uk/x) #Reported");
    expect(sourceMarkup("", "Told by a neighbour", "Unconfirmed")).toBe("👁️‍🗨️ Told by a neighbour #Unconfirmed");
  });
});
