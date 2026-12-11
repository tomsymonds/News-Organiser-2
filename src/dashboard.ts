import { Component, Keymap, MarkdownRenderer, Menu, Platform, setIcon } from "obsidian";
import type NewsOrganiser from "./main";
import { Card, baseName } from "./card";
import { FORM_TYPES } from "./newNote";
import { files, groupByStory, groupByType, isForToday, openTasks, shortDate, summary } from "./lists";

export type Scope = { kind: "story"; path: string } | { kind: "today"; path: string };

type Tab = "today" | "tasks";
const TABS: { id: Tab; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tasks", label: "Tasks" },
];

/** How many rows a list shows before "Show all". */
const ROWS = 40;

const ICONS: Record<string, string> = {
  story: "newspaper",
  note: "notepad-text",
  person: "user",
  organisation: "building-2",
  event: "calendar",
  script: "scroll-text",
  log: "logs",
};

/** A dashboard: a bar that is always there, with a summary, and a body that slides open under it. */
export class Dashboard extends Component {
  private bar!: HTMLElement;
  private summaryEl!: HTMLElement;
  private body!: HTMLElement;
  private filesEl: HTMLElement | null = null;
  private tasksEl: HTMLElement | null = null;
  /** The MeTasks list, which redraws itself, so it is drawn once and left alone. */
  private meTasks: Component | null = null;
  private drawnTab: string | null = null;
  private showAll = false;

  constructor(private plugin: NewsOrganiser, readonly el: HTMLElement, readonly scope: Scope) {
    super();
  }

  /** Where this dashboard's state is kept: a Today dashboard is separate from a Story's in the same note. */
  private get key() {
    return this.scope.kind === "today" ? `today:${this.scope.path}` : this.scope.path;
  }

  private get view() {
    return this.plugin.state.get(this.key);
  }

  onload() {
    this.plugin.dashboards.add(this);
    this.el.addClass("no2-dash", `is-${this.scope.kind}`);
    // In Live Preview a click in a code block would open its source: keep clicks in here.
    for (const type of ["mousedown", "mouseup", "click", "pointerdown"] as const) {
      this.registerDomEvent(this.el, type, (ev) => ev.stopPropagation());
    }
    const head = this.el.createDiv({ cls: "no2-head" });
    this.bar = head.createEl("button", { cls: "no2-bar" });
    setIcon(this.bar.createSpan({ cls: "no2-chevron" }), "chevron-right");
    this.bar.createSpan({ cls: "no2-name", text: this.scope.kind === "today" ? "Today" : "Story" });
    this.summaryEl = this.bar.createSpan({ cls: "no2-summary" });
    this.registerDomEvent(this.bar, "click", () => this.toggle());
    const add = head.createEl("button", { cls: "no2-add clickable-icon", attr: { "aria-label": "New" } });
    setIcon(add, "plus");
    this.registerDomEvent(add, "click", (ev) => this.addMenu(ev));
    const slide = this.el.createDiv({ cls: "no2-slide" });
    this.body = slide.createDiv({ cls: "no2-body" });
    this.refresh();
  }

  onunload() {
    this.plugin.dashboards.delete(this);
    this.dropMeTasks();
    this.el.empty();
  }

  private addMenu(ev: MouseEvent) {
    const menu = new Menu().setUseNativeMenu(false);
    for (const type of FORM_TYPES)
      menu.addItem((item) =>
        item
          .setTitle(type === "Log" ? "Log entry" : type)
          .setIcon(ICONS[type.toLowerCase()] ?? "file")
          .onClick(() => this.plugin.openForm(type, this.scope.kind === "story" ? { story: baseName(this.scope.path) } : {})),
      );
    menu.showAtMouseEvent(ev);
  }

  get isOpen() {
    return this.view.open;
  }

  toggle(open = !this.isOpen) {
    this.plugin.state.update(this.key, { open });
    // The same note may be open twice.
    for (const d of this.plugin.dashboards) if (d.key === this.key) d.refresh();
  }

  /** Brings everything up to date. Cheap when closed: only the summary is worked out. */
  refresh() {
    const open = this.isOpen;
    this.el.toggleClass("is-open", open);
    this.bar.setAttr("aria-expanded", String(open));
    this.drawSummary();
    if (!open || !this.plugin.index.ready) return;
    const tab = this.scope.kind === "story" && this.view.tab === "tasks" ? "tasks" : "today";
    if (this.drawnTab !== tab) this.drawBody(tab);
    this.drawFiles();
    this.drawTasks(tab);
  }

  private storyCards(): Card[] {
    return this.plugin.index.forStory(baseName(this.scope.path));
  }

  private filesToday(): Card[] {
    const day = this.plugin.today;
    if (this.scope.kind === "today") return files(this.plugin.index.createdOn(day));
    return files(this.storyCards().filter((c) => c.created === day), this.scope.path);
  }

  private drawSummary() {
    this.summaryEl.empty();
    if (!this.plugin.index.ready) {
      this.summaryEl.createSpan({ text: "Reading notes…" });
      return;
    }
    const story = this.scope.kind === "story";
    const tasks = openTasks(story ? this.storyCards() : [...this.plugin.index.all()]);
    const today = tasks.filter((c) => isForToday(c, this.plugin.today)).length;
    for (const part of summary(today, story ? tasks.length : null, this.filesToday().length, Platform.isPhone)) this.summaryEl.createSpan({ text: part });
  }

  private drawBody(tab: Tab) {
    this.dropMeTasks();
    this.body.empty();
    this.filesEl = this.tasksEl = null;
    this.drawnTab = tab;
    if (this.scope.kind === "story") {
      const tabs = this.body.createDiv({ cls: "no2-tabs" });
      for (const t of TABS) {
        const btn = tabs.createEl("button", { text: t.label, cls: "no2-tab" });
        btn.toggleClass("is-active", t.id === tab);
        btn.addEventListener("click", () => {
          this.plugin.state.update(this.key, { tab: t.id });
          this.refresh();
        });
      }
    }
    const columns = this.body.createDiv({ cls: "no2-columns" });
    const tasks = this.section(columns, tab === "tasks" ? "All open tasks" : "Tasks");
    if (this.scope.kind === "today") this.drawMeTasks(tasks);
    else this.tasksEl = tasks;
    if (tab === "today") this.filesEl = this.section(columns, "Files created today");
  }

  private section(parent: HTMLElement, title: string): HTMLElement {
    const s = parent.createDiv({ cls: "no2-section" });
    s.createDiv({ cls: "no2-heading", text: title });
    return s.createDiv();
  }

  private dropMeTasks() {
    if (this.meTasks) this.removeChild(this.meTasks);
    this.meTasks = null;
  }

  /** MeTasks' own list, through the code block anyone can put in a note. */
  private drawMeTasks(el: HTMLElement) {
    if (!this.plugin.hasMeTasks) {
      empty(el, "Turn on the MeTasks plugin to see your tasks here.");
      return;
    }
    this.meTasks = this.addChild(new Component());
    void MarkdownRenderer.render(this.plugin.app, "```metasks\ntab: today\ntabs: false\n```", el, this.scope.path, this.meTasks);
  }

  /**
   * A story's tasks. MeTasks can't yet limit its list to one story, so this is a plain list;
   * a click opens the task.
   */
  private drawTasks(tab: Tab) {
    const el = this.tasksEl;
    if (!el) return;
    el.empty();
    const today = this.plugin.today;
    const all = openTasks(this.storyCards());
    const list = tab === "tasks" ? all : all.filter((c) => isForToday(c, today));
    if (!list.length) empty(el, tab === "tasks" ? "No open tasks" : "No tasks today");
    for (const c of list) {
      const t = c.task!;
      const row = this.row(el, c, t.status === "wait" ? "pause" : "circle");
      if (t.next) row.createDiv({ cls: "no2-sub", text: t.next });
      const notes = row.createDiv({ cls: "no2-sub" });
      if (t.status === "wait") notes.createSpan({ text: "Waiting" });
      if (t.do) notes.createSpan({ text: `${t.status === "wait" ? "Review" : "Do"} ${shortDate(t.do, today)}` });
      if (t.deadline) notes.createSpan({ text: `Deadline ${shortDate(t.deadline, today)}`, cls: t.deadline <= today ? "is-late" : "" });
      if (!notes.hasChildNodes()) notes.remove();
    }
  }

  private drawFiles() {
    const el = this.filesEl;
    if (!el) return;
    el.empty();
    const list = this.filesToday();
    if (!list.length) return empty(el, "None yet");
    let left = this.showAll ? Infinity : ROWS;
    let hidden = 0;
    const draw = (cards: Card[], label: string, parent: HTMLElement) => {
      const shown = cards.slice(0, left);
      hidden += cards.length - shown.length;
      left -= shown.length;
      if (!shown.length) return;
      parent.createDiv({ cls: "no2-type", text: label });
      for (const c of shown) this.row(parent, c, ICONS[c.type.toLowerCase()] ?? "file");
    };
    if (this.scope.kind === "story") for (const g of groupByType(list)) draw(g.cards, g.label, el);
    else
      for (const s of groupByStory(list)) {
        if (left > 0) {
          const head = el.createDiv({ cls: "no2-story" });
          if (s.story === null) head.setText("No story");
          else this.link(head, s.story, s.story);
        }
        for (const g of s.types) draw(g.cards, g.label, el);
      }
    if (hidden) {
      const more = el.createEl("button", { cls: "no2-more", text: `Show ${hidden} more` });
      more.addEventListener("click", () => {
        this.showAll = true;
        this.drawFiles();
      });
    }
  }

  private row(parent: HTMLElement, c: Card, icon: string): HTMLElement {
    const row = parent.createDiv({ cls: "no2-row" });
    setIcon(row.createSpan({ cls: "no2-icon" }), icon);
    const text = row.createDiv({ cls: "no2-text" });
    this.link(text, c.title, c.path);
    return text;
  }

  /** A link that opens like any other in Obsidian: Cmd-click for a new tab, hover for a preview. */
  private link(parent: HTMLElement, text: string, target: string) {
    const app = this.plugin.app;
    const a = parent.createEl("a", { cls: "internal-link", text, href: target });
    const open = (ev: MouseEvent) => {
      if (ev.type === "auxclick" && ev.button !== 1) return;
      ev.preventDefault();
      ev.stopPropagation();
      void app.workspace.openLinkText(target, this.scope.path, Keymap.isModEvent(ev));
    };
    a.addEventListener("click", open);
    a.addEventListener("auxclick", open);
    a.addEventListener("mouseover", (event) => {
      app.workspace.trigger("hover-link", { event, source: "preview", hoverParent: this, targetEl: a, linktext: target, sourcePath: this.scope.path });
    });
  }
}

function empty(el: HTMLElement, text: string) {
  el.createDiv({ cls: "no2-empty", text });
}
