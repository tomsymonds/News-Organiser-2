import { setIcon } from "obsidian";
import { Card, linkKey } from "./card";
import { similar, words } from "./similar";

interface Options {
  label: string;
  type: "Story" | "Person" | "Organisation";
  /** Only the last one picked is kept. */
  single?: boolean;
  cards: () => Iterable<Card>;
  names: string[];
  onChange: (names: string[]) => void;
}

/** Picks notes to link to: type part of a name, then choose with the arrow keys and Enter, or a click. */
export class LinkField {
  private chips: HTMLElement;
  private input: HTMLInputElement;
  private list: HTMLElement;
  private choices: { name: string; label: string }[] = [];
  private at = 0;

  constructor(parent: HTMLElement, private o: Options) {
    const field = parent.createDiv({ cls: "no2-field" });
    const id = `no2-${Math.random().toString(36).slice(2)}`;
    field.createEl("label", { text: o.label, attr: { for: id } });
    const box = field.createDiv({ cls: "no2-links" });
    this.chips = box.createSpan({ cls: "no2-chips" });
    this.input = box.createEl("input", { type: "text", attr: { id, placeholder: "Search", autocomplete: "off", spellcheck: "false" } });
    box.addEventListener("click", (ev) => ev.target === box && this.input.focus());
    this.list = field.createDiv({ cls: "no2-choices" });
    this.input.addEventListener("input", () => this.suggest());
    this.input.addEventListener("focus", () => this.suggest());
    this.input.addEventListener("blur", () => this.close());
    this.input.addEventListener("keydown", (ev) => this.key(ev));
    this.drawChips();
    this.close();
  }

  private set(names: string[]) {
    this.o.names = names;
    this.drawChips();
    this.o.onChange(names);
  }

  private drawChips() {
    this.chips.empty();
    for (const name of this.o.names) {
      const chip = this.chips.createSpan({ cls: "no2-chip", text: name });
      const x = chip.createEl("button", { attr: { type: "button", "aria-label": `Remove ${name}` } });
      setIcon(x, "x");
      x.addEventListener("click", () => this.set(this.o.names.filter((n) => n !== name)));
    }
  }

  private pick(name: string) {
    const rest = this.o.names.filter((n) => linkKey(n) !== linkKey(name));
    this.set(this.o.single ? [name] : [...rest, name]);
    this.input.value = "";
    this.input.focus();
    this.close();
  }

  private suggest() {
    const { type } = this.o;
    const typed = this.input.value.trim();
    const has = new Set(this.o.names.map(linkKey));
    const cards = [...this.o.cards()].filter((c) => c.type.toLowerCase() === type.toLowerCase() && !has.has(linkKey(c.title)));
    // With nothing typed, the ones worked on most recently.
    let found = typed ? similar(cards, typed, type, 8) : cards.sort((a, b) => b.mtime - a.mtime).slice(0, 6);
    if (typed.length === 1) found = cards.filter((c) => words(c.title)[0]?.startsWith(typed.toLowerCase())).slice(0, 8);
    this.choices = found.map((c) => ({ name: c.title, label: c.title }));
    // People and organisations can be linked before they have a note. A story has to exist.
    if (typed && type !== "Story" && !has.has(linkKey(typed)) && !cards.some((c) => linkKey(c.title) === linkKey(typed))) {
      const name = typed.replace(/[[\]|#^\\/:]/g, "").trim();
      if (name) this.choices.push({ name, label: `Add “${name}”, with no note yet` });
    }
    this.at = 0;
    this.list.empty();
    this.list.toggle(this.choices.length > 0 || !!typed);
    if (!this.choices.length && typed) this.list.createDiv({ cls: "no2-empty", text: "No matches" });
    this.choices.forEach((c, i) => {
      const el = this.list.createDiv({ cls: "no2-choice", text: c.label });
      el.toggleClass("is-selected", i === 0 && !!typed);
      // Before the field loses focus, which closes the list.
      el.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        this.pick(c.name);
      });
    });
    if (!typed) this.at = -1;
  }

  private close() {
    this.list.hide();
    this.choices = [];
  }

  private key(ev: KeyboardEvent) {
    if (ev.isComposing || ev.metaKey || ev.ctrlKey) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (!this.choices.length) return this.suggest();
      ev.preventDefault();
      const n = this.choices.length;
      this.at = ev.key === "ArrowDown" ? (this.at + 1) % n : (Math.max(this.at, 0) + n - 1) % n;
      [...this.list.children].forEach((el, i) => el.toggleClass("is-selected", i === this.at));
      this.list.children[this.at].scrollIntoView({ block: "nearest" });
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      if (this.choices[this.at]) this.pick(this.choices[this.at].name);
    } else if (ev.key === "Backspace" && !this.input.value && this.o.names.length) {
      this.set(this.o.names.slice(0, -1));
    }
  }
}
