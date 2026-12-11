import { AbstractInputSuggest, App, setIcon } from "obsidian";
import { Choice, plain } from "./fileFilter";

interface Options {
  /** The categories that can be picked, whether or not they have been. */
  offered: () => Choice[];
  picked: () => string[];
  change: (picked: string[]) => void;
}

/** A box to pick categories with: they're chosen from a list that opens over the page, and shown as chips. */
export class CategoryPicker {
  private chips: HTMLElement;
  private input: HTMLInputElement;
  private suggest: Suggest;
  /** The spelling of each category seen, so a chip keeps its name whatever's offered now. */
  private labels = new Map<string, string>();

  constructor(app: App, el: HTMLElement, private o: Options) {
    el.addClass("no2-picker");
    this.chips = el.createSpan({ cls: "no2-chips" });
    this.input = el.createEl("input", { type: "text", attr: { "aria-label": "Add a category", autocomplete: "off", spellcheck: "false" } });
    this.suggest = new Suggest(app, this.input, () => this.left(), (c) => {
      this.o.change([...this.o.picked(), c.key]);
      this.input.value = "";
      // Stays open, to pick another.
      if (this.left().length) this.input.dispatchEvent(new Event("input"));
      else this.suggest.close();
    });
    // Pressing the box again reopens the list, which otherwise needs it to lose its place first.
    this.input.addEventListener("click", () => this.input.dispatchEvent(new Event("input")));
    this.input.addEventListener("keydown", (ev) => {
      const on = this.o.picked();
      if (ev.key === "Backspace" && !this.input.value && on.length) this.o.change(on.slice(0, -1));
    });
  }

  private left(): Choice[] {
    const on = new Set(this.o.picked());
    return this.o.offered().filter((c) => !on.has(c.key));
  }

  draw() {
    const offered = this.o.offered();
    const on = this.o.picked();
    for (const c of offered) this.labels.set(c.key, c.label);
    const left = offered.some((c) => !on.includes(c.key));
    this.input.placeholder = left ? "Add a category" : offered.length ? "All added" : "No categories";
    this.input.disabled = !left;
    this.chips.empty();
    for (const key of on) {
      const name = this.labels.get(key) ?? key;
      const chip = this.chips.createSpan({ cls: "no2-chip", text: name });
      const x = chip.createEl("button", { attr: { type: "button", "aria-label": `Remove ${name}` } });
      setIcon(x, "x");
      x.addEventListener("click", () => this.o.change(this.o.picked().filter((k) => k !== key)));
    }
  }

  close() {
    this.suggest.close();
  }
}

class Suggest extends AbstractInputSuggest<Choice> {
  constructor(app: App, input: HTMLInputElement, private left: () => Choice[], private pick: (c: Choice) => void) {
    super(app, input);
    this.limit = 200;
  }

  protected getSuggestions(typed: string): Choice[] {
    const t = plain(typed.trim());
    return this.left().filter((c) => plain(c.label).includes(t));
  }

  renderSuggestion(c: Choice, el: HTMLElement) {
    el.addClass("no2-suggestion");
    el.createSpan({ text: c.label });
    el.createSpan({ cls: "no2-tally", text: String(c.count) });
  }

  selectSuggestion(c: Choice) {
    this.pick(c);
  }
}
