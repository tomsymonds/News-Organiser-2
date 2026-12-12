import { App, FuzzyMatch, FuzzySuggestModal, setIcon } from "obsidian";
import { Choice } from "./fileFilter";

interface Options {
  /** The categories that can be picked, whether or not they have been. */
  offered: () => Choice[];
  picked: () => string[];
  change: (picked: string[]) => void;
}

/** The chosen categories as chips, then a + button that opens a list of the others to pick from. New ones can't be made here. */
export class CategoryPicker {
  private chips: HTMLElement;
  private add: HTMLButtonElement;
  private modal: PickModal | null = null;
  /** The spelling of each category seen, so a chip keeps its name whatever's offered now. */
  private labels = new Map<string, string>();

  constructor(private app: App, el: HTMLElement, private o: Options) {
    el.addClass("no2-picker");
    this.chips = el.createSpan({ cls: "no2-chips" });
    this.add = el.createEl("button", { cls: "no2-add-category", attr: { type: "button", "aria-label": "Add a category" } });
    setIcon(this.add.createSpan({ cls: "no2-add-icon" }), "plus");
    // Shown on an iPhone, where the row has no label, until a category is picked.
    this.add.createSpan({ cls: "no2-add-text", text: "Category" });
    this.add.addEventListener("click", () => this.open());
  }

  private left(): Choice[] {
    const on = new Set(this.o.picked());
    return this.o.offered().filter((c) => !on.has(c.key));
  }

  private open() {
    if (!this.left().length) return;
    this.modal = new PickModal(this.app, () => this.left(), (c) => this.o.change([...this.o.picked(), c.key]));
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
      const chip = this.chips.createSpan({ cls: "no2-chip", text: name });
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
  constructor(app: App, private left: () => Choice[], private pick: (c: Choice) => void) {
    super(app);
    this.setPlaceholder("Pick a category");
    this.limit = 200;
    this.emptyStateText = "No other categories";
  }

  getItems(): Choice[] {
    return this.left();
  }

  getItemText(c: Choice): string {
    return c.label;
  }

  renderSuggestion(m: FuzzyMatch<Choice>, el: HTMLElement) {
    el.addClass("no2-suggestion");
    el.createSpan({ text: m.item.label });
    el.createSpan({ cls: "no2-tally", text: String(m.item.count) });
  }

  onChooseItem(c: Choice) {
    this.pick(c);
  }
}
