import { Component, setIcon } from "obsidian";
import type NewsOrganiser from "./main";
import { Card } from "./card";
import { CategoryPicker } from "./categoryPicker";
import { FACET_NAMES, Choice, Facet, ListGroup, ListView, NEW_LIST, Sort, available, categoriesFor, choices, filter, group, isFiltered, viewOf } from "./fileFilter";
import { shortDate } from "./lists";
import { ViewButtons } from "./savedViews";
import { Place, empty, link, row } from "./rows";

/** Rows shown at first, and added by "Show more". */
const ROWS = 60;
/** Tag buttons shown before "more": the most used. */
const PILLS = 12;

const FACET_LABELS: Record<Facet, string> = { types: "Type", categories: "Category", tags: "Tags" };
const SORTS: [Sort, string][] = [["newest", "Newest"], ["oldest", "Oldest"], ["name", "A–Z"]];

interface Options {
  cards: () => Card[];
  /** All the notes are of one type, so there's no need to choose or group by it. */
  oneType: boolean;
  /** They're from more than one story. */
  byStory: boolean;
  /** The story whose saved views it offers. */
  viewsFor?: string;
  path: string;
  load: () => ListView;
  save: (view: ListView) => void;
}

/** A list of notes with buttons to filter it, a search and a choice of order. */
export class FileList extends Component {
  private view: ListView;
  private cards: Card[] = [];
  private rows: { facet: Facet; el: HTMLElement; signature: string }[] = [];
  private picker!: CategoryPicker;
  private pickerRow!: HTMLElement;
  private tagPicker!: CategoryPicker;
  private tagRow!: HTMLElement;
  private views: ViewButtons | null = null;
  private saveView: HTMLElement | null = null;
  private sort!: HTMLSelectElement;
  private grouped!: HTMLElement;
  private search!: HTMLInputElement;
  private clear!: HTMLElement;
  private count!: HTMLElement;
  private results!: HTMLElement;
  private drawn = "";
  private limit = ROWS;
  /** The rows of buttons shown in full. */
  private full = new Set<Facet>();
  private timer = 0;
  private at: Place;

  constructor(private plugin: NewsOrganiser, private el: HTMLElement, private o: Options) {
    super();
    this.view = o.load();
    if (o.oneType) this.view.types = [];
    this.at = { app: plugin.app, path: o.path, owner: this };
  }

  onload() {
    this.el.addClass("no2-files");
    if (this.o.viewsFor) {
      this.views = new ViewButtons(this.plugin, this.el.createDiv({ cls: "no2-facet no2-views" }), {
        story: this.o.viewsFor,
        current: () => this.view,
        apply: (v) => this.apply(v ?? NEW_LIST),
      });
    }
    const top = this.el.createDiv({ cls: "no2-files-top" });
    this.search = top.createEl("input", { type: "search", attr: { placeholder: "Search titles", "aria-label": "Search titles", autocomplete: "off", spellcheck: "false" } });
    this.search.value = this.view.search;
    this.registerDomEvent(this.search, "input", () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.change({ search: this.search.value }), 100);
    });
    const sort = this.sort = top.createEl("select", { cls: "dropdown", attr: { "aria-label": "Order" } });
    for (const [value, text] of SORTS) sort.createEl("option", { value, text });
    sort.value = this.view.sort;
    this.registerDomEvent(sort, "change", () => this.change({ sort: sort.value as Sort }));
    const grouped = this.grouped = top.createEl("button", { cls: "no2-pill", text: "Grouped", attr: { type: "button", "aria-pressed": String(this.view.grouped) } });
    this.registerDomEvent(grouped, "click", () => {
      this.change({ grouped: !this.view.grouped });
      grouped.setAttr("aria-pressed", String(this.view.grouped));
    });
    // Type, Category and Tags share a line on a Mac or iPad (on a phone this wrapper does nothing).
    const pair = this.el.createDiv({ cls: "no2-facet-line" });
    for (const facet of FACET_NAMES) {
      if (facet === "types" && this.o.oneType) continue;
      const parent = pair;
      if (facet === "tags") {
        this.tagRow = parent.createDiv({ cls: "no2-facet is-tags" });
        this.tagRow.createSpan({ cls: "no2-facet-name", text: FACET_LABELS[facet] });
        this.tagPicker = new CategoryPicker(this.plugin.app, this.tagRow.createDiv(), {
          offered: () => choices(this.cards, "tags"),
          picked: () => this.view.tags,
          change: (tags) => this.change({ tags }),
          noun: "tag",
          prefix: "#",
        });
        continue;
      }
      if (facet === "categories") {
        this.pickerRow = parent.createDiv({ cls: "no2-facet is-categories" });
        this.pickerRow.createSpan({ cls: "no2-facet-name", text: FACET_LABELS[facet] });
        this.picker = new CategoryPicker(this.plugin.app, this.pickerRow.createDiv(), {
          offered: () => categoriesFor(this.cards, this.view.types),
          picked: () => this.view.categories,
          change: (categories) => this.change({ categories }),
        });
        continue;
      }
      this.rows.push({ facet, el: parent.createDiv({ cls: `no2-facet is-${facet}` }), signature: "" });
    }
    const line = this.el.createDiv({ cls: "no2-files-count" });
    this.count = line.createSpan();
    const right = line.createDiv();
    const { views } = this;
    if (views) {
      this.saveView = right.createEl("button", { cls: "no2-clear", text: "Save view", attr: { type: "button" } });
      this.registerDomEvent(this.saveView, "click", () => {
        this.readSearch();
        views.save();
      });
    }
    this.clear = right.createEl("button", { cls: "no2-clear", text: "Clear filters", attr: { type: "button" } });
    this.registerDomEvent(this.clear, "click", () => {
      window.clearTimeout(this.timer);
      this.search.value = "";
      this.change({ types: [], categories: [], tags: [], search: "" });
    });
    this.results = this.el.createDiv({ cls: "no2-results" });
    this.refresh();
  }

  onunload() {
    window.clearTimeout(this.timer);
    this.picker.close();
    this.tagPicker.close();
    this.el.empty();
  }

  private change(patch: Partial<ListView>) {
    this.view = { ...this.view, ...patch };
    // A category that none of the types picked have would leave nothing to show.
    if (patch.types?.length) {
      const can = new Set(categoriesFor(this.cards, patch.types).map((c) => c.key));
      this.view.categories = this.view.categories.filter((k) => can.has(k));
    }
    this.limit = ROWS;
    this.o.save(this.view);
    this.draw();
  }

  /** Takes in anything just typed, without waiting. */
  private readSearch() {
    window.clearTimeout(this.timer);
    if (this.search.value !== this.view.search) this.change({ search: this.search.value });
  }

  /** Sets everything at once, from a saved view. */
  private apply(view: Omit<ListView, "shut">) {
    window.clearTimeout(this.timer);
    this.picker.close();
    this.tagPicker.close();
    this.view = { ...this.view, ...viewOf({ ...view, shut: [] }) };
    this.search.value = this.view.search;
    this.sort.value = this.view.sort;
    this.grouped.setAttr("aria-pressed", String(this.view.grouped));
    this.limit = ROWS;
    this.o.save(this.view);
    this.draw();
  }

  refresh() {
    this.cards = this.o.cards();
    this.draw();
  }

  private draw() {
    if (!this.plugin.index.ready) return;
    for (const r of this.rows) this.drawFacet(r);
    this.pickerRow.toggle(this.view.categories.length > 0 || this.cards.some((c) => c.categories.length > 0));
    this.picker.draw();
    this.tagRow.toggle(this.view.tags.length > 0 || this.cards.some((c) => c.tags.length > 0));
    this.tagPicker.draw();
    this.views?.draw();
    const found = filter(this.cards, this.view);
    const all = this.cards.length;
    this.count.setText(found.length === all ? `${n(all)} ${all === 1 ? "file" : "files"}` : `${n(found.length)} of ${n(all)} files`);
    this.clear.style.visibility = isFiltered(this.view) ? "visible" : "hidden";
    if (this.saveView) {
      const { sort, grouped } = this.view;
      const plain = !isFiltered(this.view) && sort === NEW_LIST.sort && grouped === NEW_LIST.grouped;
      this.saveView.style.visibility = plain || this.views!.matched ? "hidden" : "visible";
    }
    // Most changes in the vault don't alter what's listed, so it's left alone.
    const { shut, grouped, sort } = this.view;
    const signature = JSON.stringify([shut, grouped, sort, this.limit, this.plugin.today, found.map((c) => [c.path, c.type, c.categories, c.storyNames, c.created, c.tags])]);
    if (signature === this.drawn) return;
    this.drawn = signature;
    this.results.empty();
    if (!found.length) return empty(this.results, all ? "Nothing matches" : "No files yet");
    let left = this.limit;
    const rows = (parent: HTMLElement, cards: Card[]) => {
      for (const c of cards.slice(0, Math.max(0, left))) this.drawRow(parent, c);
      left -= cards.length;
    };
    const groups = (parent: HTMLElement, list: ListGroup[], depth: number) => {
      for (const g of list) {
        if (left <= 0) {
          left -= shut.includes(g.key) ? 0 : size(g, shut);
          continue;
        }
        const open = !shut.includes(g.key);
        this.drawHeading(parent, g, depth, open);
        if (!open) continue;
        const inner = parent.createDiv({ cls: "no2-group" });
        groups(inner, g.groups, depth + 1);
        rows(inner, g.cards);
      }
    };
    // With one type and no categories, the only heading would be "No category".
    if (grouped && (!this.o.oneType || this.o.byStory || found.some((c) => c.categories.length))) groups(this.results, group(found, [...(this.o.byStory ? (["story"] as const) : []), ...(this.o.oneType ? [] : (["type"] as const)), "category"]), 0);
    else rows(this.results, found);
    if (left < 0) {
      const more = this.results.createEl("button", { cls: "no2-more", text: `Show more (${-left})`, attr: { type: "button" } });
      more.addEventListener("click", () => {
        this.limit += ROWS * 2;
        this.draw();
      });
    }
  }

  private drawHeading(parent: HTMLElement, g: ListGroup, depth: number, open: boolean) {
    const head = parent.createDiv({ cls: `no2-group-head is-level-${depth}` });
    head.toggleClass("is-open", open);
    const b = head.createEl("button", { cls: "no2-fold", attr: { type: "button", "aria-expanded": String(open), "aria-label": `${open ? "Close" : "Open"} ${g.label}` } });
    setIcon(b, "chevron-right");
    const { shut } = this.view;
    const fold = () => {
      const limit = this.limit;
      this.change({ shut: open ? [...shut, g.key] : shut.filter((k) => k !== g.key) });
      if (this.limit !== limit) this.limit = limit;
    };
    b.addEventListener("click", fold);
    if (g.story) link(this.at, head.createSpan(), g.label, g.story);
    else head.createSpan({ cls: "no2-fold-name", text: g.label }).addEventListener("click", fold);
  }

  private drawRow(parent: HTMLElement, c: Card) {
    const text = row(this.at, parent, c);
    const about = text.createSpan({ cls: "no2-about" });
    about.createSpan({ text: shortDate(c.created, this.plugin.today) });
    // A script's tags are the outlets it's for.
    if (c.type.toLowerCase() === "script") for (const t of c.tags) if (t.toLowerCase() !== "script") about.createSpan({ text: `#${t}` });
  }

  /** The buttons stay put as others are pressed: one that would find nothing is dimmed, not taken away. */
  private drawFacet(r: { facet: Facet; el: HTMLElement; signature: string }) {
    const { facet, el } = r;
    const all = choices(this.cards, facet);
    const on = this.view[facet];
    // Something picked earlier that no note has any more still needs a button, to be able to unpick it.
    for (const key of on) if (!all.some((c) => c.key === key)) all.push({ key, label: key, count: 0 });
    const signature = JSON.stringify([all.map((c) => [c.key, c.label]), this.full.has(facet)]);
    if (signature !== r.signature) {
      r.signature = signature;
      el.empty();
      el.toggle(all.length > 1 || on.length > 0);
      el.createSpan({ cls: "no2-facet-name", text: FACET_LABELS[facet] });
      const box = el.createDiv({ cls: "no2-pills", attr: { role: "group", "aria-label": FACET_LABELS[facet] } });
      const top = new Set([...all].sort((a, b) => b.count - a.count).slice(0, PILLS));
      const short = facet === "types" || this.full.has(facet) ? all : all.filter((c) => top.has(c) || on.includes(c.key));
      for (const c of short) this.drawPill(box, facet, c);
      if (short.length < all.length) {
        const more = box.createEl("button", { cls: "no2-more-tags", text: `${all.length - short.length} more`, attr: { type: "button" } });
        more.addEventListener("click", () => {
          this.full.add(facet);
          this.draw();
        });
      }
    }
    const can = available(this.cards, this.view, facet);
    for (const b of Array.from(el.querySelectorAll<HTMLElement>(".no2-pill"))) {
      const key = b.dataset.key!;
      b.setAttr("aria-pressed", String(on.includes(key)));
      b.toggleClass("is-dim", !can.has(key));
    }
  }

  private drawPill(box: HTMLElement, facet: Facet, c: Choice) {
    const b = box.createEl("button", { cls: "no2-pill", text: facet === "tags" ? `#${c.label}` : c.label, attr: { type: "button" } });
    b.dataset.key = c.key;
    b.addEventListener("click", () => {
      // On an iPhone, pressing a button doesn't close the list of categories, which may no longer be right.
      this.picker.close();
      this.tagPicker.close();
      const on = this.view[facet];
      this.change({ [facet]: on.includes(c.key) ? on.filter((k) => k !== c.key) : [...on, c.key] });
    });
  }
}

const n = (x: number) => x.toLocaleString("en-GB");

/** The rows under a heading, leaving out those under any closed one. */
function size(g: ListGroup, shut: string[]): number {
  if (shut.includes(g.key)) return 0;
  return g.cards.length + g.groups.reduce((n, x) => n + size(x, shut), 0);
}

