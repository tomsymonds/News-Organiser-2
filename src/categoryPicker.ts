import { App, FuzzyMatch, FuzzySuggestModal, setIcon } from "obsidian";
import { Choice } from "./fileFilter";

interface Options {
  /** The categories that can be picked, whether or not they have been. */
  offered: () => Choice[];
  picked: () => string[];
  change: (picked: string[]) => void;
  /** What one of them is called: "category" (the default) or "tag". */
  noun?: string;
  /** Put in front of each name, such as "#" for tags. */
  prefix?: string;
}

/** The chosen categories (or tags) as chips, then a + button that opens a list of the others to pick from. New ones can't be made here. */
export class CategoryPicker {
  private chips: HTMLElement;
  private add: HTMLButtonElement;
  private modal: PickModal | null = null;
  /** The spelling of each category seen, so a chip keeps its name whatever's offered now. */
  private labels = new Map<string, string>();

  constructor(private app: App, el: HTMLElement, private o: Options) {
    el.addClass("no2-picker");
    this.chips = el.createSpan({ cls: "no2-chips" });
    const noun = o.noun ?? "category";
    this.add = el.createEl("button", { cls: "no2-add-category", attr: { type: "button", "aria-label": `Add a ${noun}` } });
    setIcon(this.add.createSpan({ cls: "no2-add-icon" }), "plus");
    // Shown on an iPhone, where the row has no label, until a category is picked.
    this.add.createSpan({ cls: "no2-add-text", text: noun[0].toUpperCase() + noun.slice(1) });
    this.add.addEventListener("click", () => this.open());
  }

  private left(): Choice[] {
    const on = new Set(this.o.picked());
    return this.o.offered().filter((c) => !on.has(c.key));
  }

  private open() {
    if (!this.left().length) return;
    this.modal = new PickModal(this.app, () => this.left(), (c) => this.o.change([...this.o.picked(), c.key]), this.o.noun ?? "category", this.o.prefix ?? "");
    this.modal.open();
  }

  draw() {
    const offered = this.o.offered();
    const on = this.o.picked();
    for (const c of offered) this.labels.set(c.key, c.label);
    const left = offered.some((c) => !on.includes(c.key));
    this.add.toggle(left);
    this.add.toggleClass("is-first", !on.length);
    this.chips.empty();
    for (const key of on) {
      const name = this.labels.get(key) ?? key;
      const chip = this.chips.createSpan({ cls: "no2-chip", text: (this.o.prefix ?? "") + name });
      const x = chip.createEl("button", { attr: { type: "button", "aria-label": `Remove ${name}` } });
      setIcon(x, "x");
      x.addEventListener("click", () => this.o.change(this.o.picked().filter((k) => k !== key)));
    }
    if (!on.length && !left) this.chips.createSpan({ cls: "no2-none", text: "None" });
  }

  close() {
    this.modal?.close();
    this.modal = null;
  }
}

class PickModal extends FuzzySuggestModal<Choice> {
  constructor(app: App, private left: () => Choice[], private pick: (c: Choice) => void, noun: string, private prefix: string) {
    super(app);
    this.setPlaceholder(`Pick a ${noun}`);
    this.limit = 200;
    this.emptyStateText = noun === "category" ? "No other categories" : `No other ${noun}s`;
  }

  getItems(): Choice[] {
    return this.left();
  }

  getItemText(c: Choice): string {
    return c.label;
  }

  renderSuggestion(m: FuzzyMatch<Choice>, el: HTMLElement) {
    el.addClass("no2-suggestion");
    el.createSpan({ text: this.prefix + m.item.label });
    el.createSpan({ cls: "no2-tally", text: String(m.item.count) });
  }

  onChooseItem(c: Choice) {
    this.pick(c);
  }
}
