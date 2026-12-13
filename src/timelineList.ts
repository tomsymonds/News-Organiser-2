import { Component, MarkdownRenderer, TFile, setIcon } from "obsidian";
import type NewsOrganiser from "./main";
import { Card, isType, linkKey } from "./card";
import { Place, empty, link, typeIcon } from "./rows";
import { Entry, KINDS_IN_ORDER, KIND_NAMES, TimelineView, dailyDate, dayLabel, eventEntry, isLog, logEntries, logKey, periods, sectionUnder, taskEntries } from "./timeline";

/** Entries shown at first, and added by "Show more". */
const ROWS = 60;

const KIND_ICONS = { event: typeIcon("event"), log: typeIcon("log"), task: "circle-check", daily: "calendar-days" };

interface Read {
  mtime: number;
  entries: Entry[];
  undated: number | null;
}

interface Options {
  story: string;
  path: string;
  load: () => TimelineView;
  save: (view: TimelineView) => void;
}

/** A story's events, log entries, finished tasks and Daily Notes in one list. */
export class TimelineList extends Component {
  private view: TimelineView;
  /** What's been read from each log and task. */
  private read = new Map<string, Read>();
  private pills: HTMLElement[] = [];
  private results!: HTMLElement;
  private drawn = "";
  /** Owns the Daily Note sections drawn last time, so they're let go when the list is drawn again. */
  private rendered: Component | null = null;
  private limit = ROWS;
  /** Counts refreshes, so that a slow one can tell it's been overtaken. */
  private turn = 0;
  private entries: Entry[] = [];
  private undated: { card: Card; line: number }[] = [];
  private loaded = false;
  private at: Place;

  constructor(private plugin: NewsOrganiser, private el: HTMLElement, private o: Options) {
    super();
    this.view = o.load();
    this.at = { app: plugin.app, path: o.path, owner: this };
  }

  onload() {
    this.el.addClass("no2-files", "no2-timeline");
    const top = this.el.createDiv({ cls: "no2-files-top" });
    const box = top.createDiv({ cls: "no2-pills", attr: { role: "group", "aria-label": "Show" } });
    for (const kind of KINDS_IN_ORDER) {
      const b = box.createEl("button", { cls: "no2-pill", text: KIND_NAMES[kind], attr: { type: "button" } });
      this.pills.push(b);
      this.registerDomEvent(b, "click", () => {
        const on = this.view.kinds;
        this.change({ kinds: on.includes(kind) ? on.filter((k) => k !== kind) : [...on, kind] });
      });
    }
    const sort = top.createEl("select", { cls: "dropdown", attr: { "aria-label": "Order" } });
    sort.createEl("option", { value: "newest", text: "Newest" });
    sort.createEl("option", { value: "oldest", text: "Oldest" });
    sort.value = this.view.newest ? "newest" : "oldest";
    this.registerDomEvent(sort, "change", () => this.change({ newest: sort.value === "newest" }));
    this.results = this.el.createDiv({ cls: "no2-results" });
    this.refresh();
  }

  onunload() {
    this.rendered?.unload();
    this.turn++;
    this.el.empty();
  }

  private change(patch: Partial<TimelineView>) {
    this.view = { ...this.view, ...patch };
    this.limit = ROWS;
    this.o.save(this.view);
    this.draw();
  }

  refresh() {
    if (this.plugin.index.ready) void this.gather();
  }

  private async gather() {
    const turn = ++this.turn;
    const { index, app } = this.plugin;
    const cards = index.forStory(this.o.story);
    const own = logKey(this.o.story);
    const daily: Entry[] = [];
    const logs = new Map<string, Card>();
    for (const c of cards) if (isLog(c)) logs.set(c.path, c);
    for (const c of index.all()) {
      if (isLog(c) && linkKey(c.title) === own) logs.set(c.path, c);
      const date = dailyDate(c.title);
      if (!date) continue;
      const line = this.mention(c);
      if (line !== null) daily.push({ kind: "daily", date, time: null, text: "Daily Note", about: null, path: c.path, line });
    }
    if (this.plugin.settings.dailyEmbed)
      await Promise.all(
        daily.map(async (e) => {
          const heading = this.storyHeading(e.path);
          if (heading === null) return;
          const f = app.vault.getAbstractFileByPath(e.path);
          const text = f instanceof TFile ? await app.vault.cachedRead(f).catch(() => null) : null;
          const body = text === null ? "" : sectionUnder(text, heading);
          e.line = heading;
          if (body) e.body = body;
        }),
      );
    const texts = [...logs.values(), ...cards.filter((c) => c.task && !logs.has(c.path))];
    await Promise.all(
      texts.map(async (c) => {
        if (this.read.get(c.path)?.mtime === c.mtime) return;
        const f = app.vault.getAbstractFileByPath(c.path);
        if (!(f instanceof TFile)) return;
        const text = await app.vault.cachedRead(f).catch(() => null);
        if (text === null) return;
        this.read.set(c.path, { mtime: c.mtime, ...(c.task ? { entries: taskEntries(c, text), undated: null } : logEntries(c, text)) });
      }),
    );
    if (turn !== this.turn) return;
    this.undated = [...logs.values()].flatMap((card) => {
      const line = this.read.get(card.path)?.undated ?? null;
      return line === null ? [] : [{ card, line }];
    });
    this.entries = [...cards.filter((c) => isType(c, "Event")).map(eventEntry), ...texts.flatMap((c) => this.read.get(c.path)?.entries ?? []), ...daily];
    this.loaded = true;
    this.draw();
  }

  /** The line of the first heading in a note that links to the story, if there is one. */
  private storyHeading(path: string): number | null {
    const cache = this.plugin.app.metadataCache.getCache(path);
    const key = linkKey(this.o.story);
    const lines = new Set((cache?.links ?? []).filter((l) => linkKey(l.link) === key).map((l) => l.position.start.line));
    return cache?.headings?.find((h) => lines.has(h.position.start.line))?.position.start.line ?? null;
  }

  /** Where a note first mentions the story, if it does. */
  private mention(c: Card): number | null {
    const cache = this.plugin.app.metadataCache.getCache(c.path);
    const key = linkKey(this.o.story);
    const lines = [...(cache?.links ?? []), ...(cache?.embeds ?? [])].filter((l) => linkKey(l.link) === key).map((l) => l.position.start.line);
    if (lines.length) return Math.min(...lines);
    return cache?.frontmatterLinks?.some((l) => linkKey(l.link) === key) ? 0 : null;
  }

  private draw() {
    KINDS_IN_ORDER.forEach((k, i) => {
      this.pills[i].setAttr("aria-pressed", String(this.view.kinds.includes(k)));
      this.pills[i].toggleClass("is-dim", !this.entries.some((e) => e.kind === k));
    });
    if (!this.loaded) return;
    const { today } = this.plugin;
    const list = periods(this.entries, this.view, today);
    const undated = this.view.kinds.length && !this.view.kinds.includes("log") ? [] : this.undated;
    const signature = JSON.stringify([list, undated.map((u) => [u.card.path, u.line]), this.limit, today]);
    if (signature === this.drawn) return;
    this.drawn = signature;
    this.rendered?.unload();
    this.rendered = new Component();
    this.rendered.load();
    const scroll = this.results.scrollTop;
    this.results.empty();
    if (!list.length && !undated.length) return empty(this.results, this.entries.length ? "Nothing matches" : "Nothing in the timeline yet");
    let left = this.limit;
    for (const p of list) {
      if (left > 0) {
        this.results.createDiv({ cls: "no2-task-section", text: p.label });
        let last = "";
        for (const e of p.entries.slice(0, left)) {
          const day = dayLabel(e.date, today);
          // "2025" under the heading "2025" says nothing new.
          this.drawEntry(e, day === last || day === p.label ? "" : day);
          last = day;
        }
      }
      left -= p.entries.length;
    }
    if (left < 0) {
      const more = this.results.createEl("button", { cls: "no2-more", text: `Show more (${-left})`, attr: { type: "button" } });
      more.addEventListener("click", () => {
        this.limit += ROWS * 2;
        this.draw();
      });
    }
    for (const u of undated) {
      const note = this.results.createDiv({ cls: "no2-undated" });
      note.createSpan({ text: "Some writing has no date, so it isn't shown: " });
      link(this.at, note, u.card.title, u.card.path, u.line);
    }
    this.results.scrollTop = scroll;
  }

  private drawEntry(e: Entry, day: string) {
    const el = this.results.createDiv({ cls: `no2-entry is-${e.kind}` });
    const when = el.createDiv({ cls: "no2-when", text: day });
    if (e.time) when.createDiv({ cls: "no2-time", text: e.time });
    const icon = el.createSpan({ cls: "no2-icon" });
    setIcon(icon, KIND_ICONS[e.kind]);
    const text = el.createDiv({ cls: "no2-text" });
    link(this.at, text, e.text, e.path, e.line);
    if (e.about) text.createDiv({ cls: "no2-sub", text: e.about });
    if (e.body && this.rendered) void MarkdownRenderer.render(this.at.app, e.body, text.createDiv({ cls: "no2-daily-body markdown-rendered" }), e.path, this.rendered);
  }
}
