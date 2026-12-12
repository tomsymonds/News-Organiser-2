import { Component, MarkdownRenderer, Menu, Platform, setIcon } from "obsidian";
import type NewsOrganiser from "./main";
import { Card, baseName, isType } from "./card";
import { FileList } from "./fileList";
import { TimelineList } from "./timelineList";
import { Place, empty, keepClicks, link, row, typeIcon } from "./rows";
import { FORM_TYPES } from "./newNote";
import { files, recentLabel, recentStories, groupBySection, groupByStory, groupByType, isForToday, openTasks, shortDate, summary } from "./lists";

export type Scope = { kind: "story"; path: string } | { kind: "today"; path: string };

type Tab = "today" | "tasks" | "timeline" | "files" | "scripts";
const TABS: { id: Tab; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tasks", label: "Tasks" },
  { id: "timeline", label: "Timeline" },
  { id: "files", label: "Files" },
  { id: "scripts", label: "Scripts" },
];

/** How many rows a list shows before "Show all". */
const ROWS = 40;
/** Recent stories shown before "Show more". */
const RECENT = 10;

/** A dashboard: a bar that is always there, with a summary, and a body that slides open under it. */
export class Dashboard extends Component {
  private bar!: HTMLElement;
  private summaryEl!: HTMLElement;
  private body!: HTMLElement;
  private filesEl: HTMLElement | null = null;
  private recentEl: HTMLElement | null = null;
  private tasksEl: HTMLElement | null = null;
  /** The MeTasks list, which redraws itself, so it is drawn once and left alone. */
  private meTasks: Component | null = null;
  private list: FileList | TimelineList | null = null;
  private drawnTab: string | null = null;
  private showAll = false;
  private showAllRecent = false;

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
    keepClicks(this, this.el);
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
    const at = this.scope.kind === "story" ? { story: baseName(this.scope.path) } : {};
    if (this.plugin.hasMeTasks) menu.addItem((item) => item.setTitle("Task").setIcon("circle-check").onClick(() => this.plugin.newTask(at)));
    for (const type of FORM_TYPES)
      menu.addItem((item) =>
        item
          .setTitle(type === "Log" ? "Log entry" : type)
          .setIcon(typeIcon(type))
          .onClick(() => this.plugin.openForm(type, at)),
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
    const tab = (this.scope.kind === "story" && TABS.find((t) => t.id === this.view.tab)?.id) || "today";
    // MeTasks may gain story lists, or be turned off, while the dashboard is open.
    if (this.drawnTab !== `${tab}:${this.plugin.storyLists}`) this.drawBody(tab);
    this.drawRecent();
    this.drawFiles();
    this.drawTasks(tab);
    this.list?.refresh();
  }

  private get at(): Place {
    return { app: this.plugin.app, path: this.scope.path, owner: this };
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
    if (this.list) this.removeChild(this.list);
    this.list = null;
    this.body.empty();
    this.filesEl = this.tasksEl = this.recentEl = null;
    this.drawnTab = `${tab}:${this.plugin.storyLists}`;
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
    if (tab === "timeline") {
      this.list = this.addChild(
        new TimelineList(this.plugin, this.body.createDiv(), {
          story: baseName(this.scope.path),
          path: this.scope.path,
          load: () => this.plugin.state.timeline(this.key),
          save: (timeline) => this.plugin.state.update(this.key, { timeline }),
        }),
      );
      return;
    }
    if (tab === "files" || tab === "scripts") {
      this.list = this.addChild(
        new FileList(this.plugin, this.body.createDiv(), {
          cards: () => files(this.storyCards(), this.scope.path).filter((c) => tab === "files" || isType(c, "Script")),
          oneType: tab === "scripts",
          byStory: false,
          viewsFor: tab === "files" ? baseName(this.scope.path) : undefined,
          path: this.scope.path,
          load: () => this.plugin.state.list(this.key, tab),
          save: (v) => this.plugin.state.updateList(this.key, tab, v),
        }),
      );
      return;
    }
    const story = this.scope.kind === "story" ? baseName(this.scope.path) : null;
    // MeTasks' own lists for the story, once it can show them.
    if (tab === "tasks" && story && this.plugin.storyLists) {
      this.drawMeTasks(this.body.createDiv({ cls: "no2-metasks-full" }), `story: ${story}\ntabs: upcoming, someday, all, done`);
      return;
    }
    const columns = this.body.createDiv({ cls: "no2-columns" });
    const tasks = this.section(columns, tab === "tasks" ? "All open tasks" : "Tasks");
    if (!story) this.drawMeTasks(tasks, "tab: today\ntabs: false");
    else if (this.plugin.storyLists) this.drawMeTasks(tasks, `story: ${story}\ntab: today\ntabs: false`);
    else this.tasksEl = tasks;
    if (tab === "today") {
      // On the Today dashboard the right column starts with the stories worked on lately.
      const right = story ? columns : columns.createDiv({ cls: "no2-stack" });
      if (!story) this.recentEl = this.section(right, "Recent stories");
      this.filesEl = this.section(right, "Files created today");
    }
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
  private drawMeTasks(el: HTMLElement, options: string) {
    if (!this.plugin.hasMeTasks) {
      empty(el, "Turn on the MeTasks plugin to see your tasks here.");
      return;
    }
    this.meTasks = this.addChild(new Component());
    void MarkdownRenderer.render(this.plugin.app, "```metasks\n" + options + "\n```", el, this.scope.path, this.meTasks);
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
    const sections = this.plugin.sections(baseName(this.scope.path));
    for (const g of groupBySection(list, sections, tab === "tasks")) {
      if (g.section !== null) {
        const head = el.createDiv({ cls: "no2-task-section", text: g.section });
        head.createSpan({ cls: "no2-tally", text: String(g.cards.length) });
      }
      for (const c of g.cards) this.drawTask(el, c);
    }
  }

  private drawTask(el: HTMLElement, c: Card) {
    const today = this.plugin.today;
    const t = c.task!;
    const text = row(this.at, el, c, t.status === "wait" ? "pause" : "circle");
    if (t.next) text.createDiv({ cls: "no2-sub", text: t.next });
    const notes = text.createDiv({ cls: "no2-sub" });
    if (t.status === "wait") notes.createSpan({ text: "Waiting" });
    if (t.do) notes.createSpan({ text: `${t.status === "wait" ? "Review" : "Do"} ${shortDate(t.do, today)}` });
    if (t.deadline) notes.createSpan({ text: `Deadline ${shortDate(t.deadline, today)}`, cls: t.deadline <= today ? "is-late" : "" });
    if (!notes.hasChildNodes()) notes.remove();
  }

  /** Stories whose note, or any note or task in them, changed in the last five days (today and the four before). */
  private drawRecent() {
    const el = this.recentEl;
    if (!el) return;
    el.empty();
    const now = new Date();
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 4).getTime();
    const list = recentStories(this.plugin.index.all(), since);
    if (!list.length) return empty(el, "None in the last five days");
    const shown = this.showAllRecent ? list : list.slice(0, RECENT);
    for (const s of shown) {
      const text = row(this.at, el, s.card);
      text.addClass("no2-recent");
      text.createSpan({ cls: "no2-about", text: recentLabel(s.changed, now) });
    }
    if (shown.length < list.length) {
      const more = el.createEl("button", { cls: "no2-more", text: `Show ${list.length - shown.length} more` });
      more.addEventListener("click", () => {
        this.showAllRecent = true;
        this.drawRecent();
      });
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
      for (const c of shown) row(this.at, parent, c);
    };
    if (this.scope.kind === "story") for (const g of groupByType(list)) draw(g.cards, g.label, el);
    else
      for (const s of groupByStory(list)) {
        if (left > 0) {
          const head = el.createDiv({ cls: "no2-story" });
          if (s.story === null) head.setText("No story");
          else link(this.at, head, s.story, s.story);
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
}
