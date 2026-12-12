import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";

/** A reading time to show: after a paragraph, or after a heading for its whole section. */
export interface Mark {
  /** Where in the document it goes. */
  pos: number;
  words: number;
  section: boolean;
}

/** Words read aloud: HTML tags and |…| asides (directions to the presenter) don't count. */
export function countWords(text: string): number {
  const clean = text.replace(/<[^>]*>/g, "").replace(/\|[^|]*\|/g, "");
  return clean.split(/\s+/).filter(Boolean).length;
}

/** Whether a note's frontmatter makes it a script, and whether it asks for word counts too. */
export function scriptOptions(doc: string): { script: boolean; showWords: boolean } {
  const fm = /^---\n([\s\S]*?)\n---/.exec(doc);
  if (!fm) return { script: false, showWords: false };
  return { script: /^type:\s*["']?script["']?\s*$/im.test(fm[1]), showWords: /^showWords:\s*true\s*$/im.test(fm[1]) };
}

/** Reading times for each paragraph and each heading's section, as in version 1. */
export function readingMarks(doc: string): Mark[] {
  const fm = /^---\n[\s\S]*?\n---/.exec(doc);
  let pos = fm ? fm[0].length : 0;
  const lines = doc.slice(pos).split("\n");
  const marks: Mark[] = [];
  let para: string[] = [];
  let paraEnd = pos;
  let sectionWords = 0;
  let heading = -1;
  const endPara = () => {
    const words = countWords(para.join(" "));
    if (words) {
      marks.push({ pos: paraEnd, words, section: false });
      sectionWords += words;
    }
    para = [];
  };
  const endSection = () => {
    if (heading >= 0 && sectionWords) marks.push({ pos: heading, words: sectionWords, section: true });
    sectionWords = 0;
  };
  for (const line of lines) {
    // Outlet tags such as #AMBulls start a section, like headings, so each outlet gets its own total.
    const isHeading = line.trim().startsWith("#");
    if (!line.trim() || isHeading) {
      endPara();
      if (isHeading) {
        endSection();
        heading = pos + line.length;
      }
    } else {
      para.push(line);
      paraEnd = pos + line.length;
    }
    pos += line.length + 1;
  }
  endPara();
  endSection();
  return marks.sort((a, b) => a.pos - b.pos);
}

/** `45"`, `1'20"` or `2'` for a paragraph; `45 sec`, `1 min 20 sec` for a section. */
export function formatTime(words: number, wpm: number, section: boolean): string {
  const total = Math.ceil((words / wpm) * 60);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (section) return m ? (s ? `${m} min ${s} sec` : `${m} min`) : `${s} sec`;
  return m ? (s ? `${m}'${s}"` : `${m}'`) : `${s}"`;
}

class TimeWidget extends WidgetType {
  constructor(private text: string, private section: boolean) {
    super();
  }
  eq(other: TimeWidget) {
    return other.text === this.text && other.section === this.section;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.section ? "no2-reading-time is-section" : "no2-reading-time";
    span.textContent = this.text;
    return span;
  }
}

/** Shows reading times in Script notes while editing, as version 1 did. */
export function readingTimeExtension(wpm: () => number) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view);
      }
      build(view: EditorView): DecorationSet {
        const doc = view.state.doc.toString();
        const { script, showWords } = scriptOptions(doc);
        if (!script) return Decoration.none;
        const b = new RangeSetBuilder<Decoration>();
        const rate = wpm();
        for (const m of readingMarks(doc)) {
          const text = formatTime(m.words, rate, m.section) + (showWords ? ` ${m.words}w` : "");
          b.add(m.pos, m.pos, Decoration.widget({ widget: new TimeWidget(text, m.section), side: 1 }));
        }
        return b.finish();
      }
    },
    { decorations: (v) => v.decorations },
  );
}
