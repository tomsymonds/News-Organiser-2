import { MarkdownRenderChild, MarkdownView, Notice, Plugin, TAbstractFile, TFile, debounce } from "obsidian";
import { baseName, isTask, isoDay, isType, linkKey, linkName, makeCard } from "./card";
import { DashState } from "./dashState";
import { Dashboard } from "./dashboard";
import { SavedView, readOptions } from "./fileFilter";
import { FileList } from "./fileList";
import { NoteForm } from "./form";
import { Draft, FORM_TYPES, FormType, emptyDraft } from "./newNote";
import { Settings, SettingsTab, readSettings } from "./settings";
import { files } from "./lists";
import { keepClicks } from "./rows";
import { NoteIndex } from "./noteIndex";
import { readingTimeExtension } from "./readingTime";
import { SourceModal, type Reliability } from "./source";
import { Highlight, reliability, copyText, findHighlights, newId, withIds } from "./highlights";

const STATE_KEY = "news-organiser-2-dashboards";

/** The parts of MeTasks used here. */
interface MeTasks {
  settings?: { mode?: string };
  sectionsFor?: (story: string) => string[];
  /** What its code block can do, beyond a single list. */
  embedOptions?: string[];
  openNewTask?: (initial: { area?: string; title?: string }) => void;
}

/** What goes before a note's path to keep the state of its different parts. */
const KINDS = ["", "today:", "files:"];

export default class NewsOrganiser extends Plugin {
  index = new NoteIndex();
  state!: DashState;
  dashboards = new Set<Dashboard>();
  /** The lists made by news-files blocks. */
  private lists = new Set<FileList>();
  today = isoDay(new Date());
  settings!: Settings;
  /** What was in a form that was closed without saving, until Obsidian is closed. */
  unfinished: { type: FormType; draft: Draft } | null = null;
  /** The dashboard drawn under the title of each open Story note. */
  private panels = new Map<MarkdownView, Dashboard>();

  async onload() {
    this.settings = readSettings(await this.loadData());
    this.addSettingTab(new SettingsTab(this.app, this));
    this.state = new DashState(this.app.loadLocalStorage(STATE_KEY), (d) => this.app.saveLocalStorage(STATE_KEY, d));

    this.registerMarkdownCodeBlockProcessor("news-today", (_source, el, ctx) => {
      const child = new MarkdownRenderChild(el);
      child.addChild(new Dashboard(this, el.createDiv(), { kind: "today", path: ctx.sourcePath }));
      ctx.addChild(child);
    });

    this.registerMarkdownCodeBlockProcessor("news-files", (source, el, ctx) => {
      const { story, type } = readOptions(source);
      const path = ctx.sourcePath;
      const key = `files:${path}`;
      const name = source.trim().toLowerCase();
      const box = el.createDiv({ cls: "no2-files-block" });
      const child = new MarkdownRenderChild(el);
      const list = child.addChild(
        new FileList(this, box, {
          cards: () => files(story ? this.index.forStory(story) : [...this.index.all()]).filter((c) => (!type || isType(c, type)) && !(story && isType(c, "Story") && linkKey(c.title) === linkKey(baseName(story)))),
          oneType: !!type,
          byStory: !story,
          viewsFor: story && !type ? linkName(story) : undefined,
          path,
          load: () => this.state.list(key, name),
          save: (v) => this.state.updateList(key, name, v),
        }),
      );
      keepClicks(child, box);
      this.lists.add(list);
      child.register(() => this.lists.delete(list));
      ctx.addChild(child);
    });

    this.addCommand({
      id: "toggle-dashboard",
      name: "Open or close dashboard",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "D" }],
      callback: () => this.toggleDashboard(),
    });

    this.registerEditorExtension(readingTimeExtension(() => this.settings.wpm));

    this.addCommand({
      id: "add-source",
      name: "Add source",
      editorCallback: async (editor) => {
        const clip = await navigator.clipboard.readText().catch(() => "");
        const link = /^(https?:\/\/\S+|\[\[[^\]]+\]\]|👁️‍🗨️.*)$/u.test(clip.trim()) ? clip.trim() : "";
        new SourceModal(this.app, { link, description: "", reliability: "Confirmed", action: "Add source" }, (m) => editor.replaceSelection(`${m}\n`)).open();
      },
    });
    this.addCommand({
      id: "copy-source",
      name: "Copy source for this note",
      callback: () => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return new Notice("Open a note first.");
        const card = this.index.get(file.path);
        const cat = card?.categories[0];
        const description = cat && !file.basename.toLowerCase().includes(cat.toLowerCase()) ? `${cat}, ${file.basename}` : file.basename;
        const rel = reliability(card?.categories ?? []).slice(1) as Reliability;
        new SourceModal(this.app, { link: `[[${this.app.metadataCache.fileToLinktext(file, "", true)}]]`, description, reliability: rel, action: "Copy source" }, (m) =>
          void navigator.clipboard.writeText(m).then(() => new Notice("Source copied.")),
        ).open();
      },
    });

    for (const embeds of [false, true])
      this.addCommand({
        id: embeds ? "copy-highlights-as-embeds" : "copy-highlights",
        name: embeds ? "Copy highlights as embeds" : "Copy highlights",
        callback: () => void this.copyHighlights(embeds),
      });

    this.addCommand({ id: "new-task", name: "New task", callback: () => this.newTask({ text: this.selection() }) });
    for (const type of FORM_TYPES)
      this.addCommand({
        id: `new-${type.toLowerCase()}`,
        name: type === "Log" ? "Add log entry" : `New ${type.toLowerCase()}`,
        callback: () => this.openForm(type, { text: this.selection() }),
      });
    for (const type of ["Note", "Log"] as const)
      this.addCommand({
        id: `new-${type.toLowerCase()}-from-clipboard`,
        name: type === "Log" ? "Add log entry from clipboard" : "New note from clipboard",
        callback: async () => {
          const text = await navigator.clipboard.readText().catch(() => null);
          if (text === null) new Notice("The clipboard couldn't be read.");
          else this.openForm(type, { text, body: true });
        },
      });

    this.app.workspace.onLayoutReady(() => this.start());
  }

  onunload() {
    for (const d of this.panels.values()) this.dropPanel(d);
    this.panels.clear();
  }

  private get meTasks(): MeTasks | undefined {
    const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins;
    return plugins?.plugins?.["metasks"] as MeTasks | undefined;
  }

  get hasMeTasks(): boolean {
    return !!this.meTasks;
  }

  /** The sections a story's tasks are divided into, in the order MeTasks has them. */
  sections(story: string): string[] {
    const meTasks = this.meTasks;
    if (meTasks?.settings?.mode !== "work" || typeof meTasks.sectionsFor !== "function") return [];
    return meTasks.sectionsFor(story);
  }

  /** Whether MeTasks' code block can show one story's tasks. */
  get storyLists(): boolean {
    const m = this.meTasks;
    return m?.settings?.mode === "work" && Array.isArray(m.embedOptions) && m.embedOptions.includes("story") && m.embedOptions.includes("tabs-list");
  }

  /**
   * Copies the highlighted paragraphs of the open note, or of every note in the open Story, with a source line after
   * each note's group. As embeds, each highlight gets a block ID in its note (if it has none) and loses its marks.
   */
  async copyHighlights(embeds: boolean) {
    const file = this.app.workspace.getActiveFile();
    if (!file) return new Notice("Open a note first.");
    const card = this.index.get(file.path);
    const story = card && isType(card, "Story");
    const notes = story ? files(this.index.forStory(file.basename), file.path).sort((a, b) => a.created.localeCompare(b.created) || a.ctime - b.ctime) : card ? [card] : [];
    const groups: { source: { name: string; categories: string[] }; highlights: Highlight[] }[] = [];
    for (const c of notes) {
      const f = this.app.vault.getFileByPath(c.path);
      if (!f || f.extension !== "md") continue;
      let highlights = findHighlights(await this.app.vault.cachedRead(f));
      if (!highlights.length) continue;
      if (embeds)
        await this.app.vault.process(f, (text) => {
          const done = withIds(text, newId, true);
          highlights = done.highlights;
          return done.text;
        });
      groups.push({ source: { name: this.app.metadataCache.fileToLinktext(f, file.path, true), categories: c.categories }, highlights });
    }
    const n = groups.reduce((sum, g) => sum + g.highlights.length, 0);
    if (!n) return new Notice(story ? "No highlights in this story's notes." : "No highlights in this note.");
    await navigator.clipboard.writeText(copyText(groups, embeds));
    new Notice(`Copied ${n} highlight${n === 1 ? "" : "s"} from ${groups.length} note${groups.length === 1 ? "" : "s"}${embeds ? " as embeds" : ""}.`);
  }

  /** The stories of the note being worked on: itself, if it's a Story. */
  private currentStories(): string[] {
    const file = this.app.workspace.getActiveFile();
    const card = file && this.index.get(file.path);
    return !card ? [] : isType(card, "Story") ? [card.title] : card.storyNames;
  }

  /** Opens MeTasks' own form, for a given story or the one being worked on. */
  newTask(o: { story?: string; text?: string } = {}) {
    const meTasks = this.meTasks;
    if (typeof meTasks?.openNewTask !== "function") {
      new Notice("Turn on the MeTasks plugin to add tasks.");
      return;
    }
    // A task belongs to one story.
    const story = o.story ?? this.currentStories()[0];
    if (story && meTasks.settings?.mode !== "work") {
      new Notice("MeTasks is in Home mode, where tasks don't have stories. In its settings, change Mode to Work.", 10_000);
      return;
    }
    const title = o.text?.replace(/\s+/g, " ");
    meTasks.openNewTask({ ...(story ? { area: story } : {}), ...(title ? { title } : {}) });
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  /** Another device's changes have arrived. */
  async onExternalSettingsChange() {
    this.settings = readSettings(await this.loadData());
    this.refresh();
  }

  /** A story's own saved views of its files, or with no story, those seen in all of them. */
  views(story: string | null): SavedView[] {
    return story === null ? this.settings.sharedViews : this.settings.views[linkKey(story)] ?? [];
  }

  async setViews(story: string | null, views: SavedView[]) {
    const all = this.settings.views;
    if (story === null) this.settings.sharedViews = views;
    else if (views.length) all[linkKey(story)] = views;
    else delete all[linkKey(story)];
    this.refresh();
    await this.saveSettings();
  }

  /** Views follow a renamed story. A deleted one's are kept: a sync can delete a note and bring it back under another name. */
  private renameViews(old: string, now: string) {
    const all = this.settings.views;
    const [from, to] = [linkKey(baseName(old)), linkKey(baseName(now))];
    if (from === to || !all[from] || all[to]) return;
    all[to] = all[from];
    delete all[from];
    void this.saveSettings();
  }

  private selection(): string {
    return this.app.workspace.getActiveViewOfType(MarkdownView)?.editor.getSelection().trim() ?? "";
  }

  /** Opens a form, for a given story or the one being worked on. Text goes in the title if it's short, else the body. */
  openForm(type: FormType, o: { story?: string; text?: string; body?: boolean } = {}) {
    const file = this.app.workspace.getActiveFile();
    const card = file && this.index.get(file.path);
    const draft = emptyDraft();
    if (o.story) draft.stories = [o.story];
    else draft.stories = [...this.currentStories()];
    if (card && isType(card, "Note") && !isTask(card) && !/ - Log$/i.test(card.title)) draft.source = card.title;
    const left = this.unfinished;
    if (left && !o.text) {
      this.unfinished = null;
      // Where it goes is decided by the note that's open now, not the one that was.
      const stories = draft.stories.length ? draft.stories : left.draft.stories;
      new NoteForm(this, type, { ...left.draft, stories, source: draft.source }, true).open();
      return;
    }
    const text = o.text ?? "";
    if (type === "Log" || o.body || (type !== "Event" && (text.includes("\n") || text.length > 150))) draft.text = text;
    else draft.title = text.replace(/\s+/g, " ");
    new NoteForm(this, type, draft).open();
  }

  private start() {
    for (const f of this.app.vault.getMarkdownFiles()) this.read(f);
    this.index.ready = true;

    const soon = debounce(() => this.refresh(), 250, true);
    const changed = (f: TAbstractFile) => {
      if (f instanceof TFile && f.extension === "md") {
        this.read(f);
        soon();
      }
    };
    this.registerEvent(this.app.metadataCache.on("changed", changed));
    this.registerEvent(this.app.vault.on("create", changed));
    this.registerEvent(
      this.app.vault.on("delete", (f) => {
        this.index.remove(f.path);
        for (const kind of KINDS) this.state.remove(kind + f.path);
        soon();
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, old) => {
        const was = this.index.get(old);
        if (was && isType(was, "Story")) this.renameViews(old, f.path);
        this.index.remove(old);
        for (const kind of KINDS) this.state.rename(kind + old, kind + f.path);
        changed(f);
      }),
    );
    const panels = () => this.syncPanels();
    this.registerEvent(this.app.workspace.on("file-open", panels));
    this.registerEvent(this.app.workspace.on("layout-change", panels));
    // Switching between editing and reading moves the title a moment after Obsidian says so.
    this.registerEvent(this.app.workspace.on("layout-change", debounce(panels, 30, true)));
    this.registerInterval(
      window.setInterval(() => {
        const today = isoDay(new Date());
        if (today === this.today) return;
        this.today = today;
        this.refresh();
      }, 30_000),
    );
    this.refresh();
  }

  private read(f: TFile) {
    const cache = this.app.metadataCache.getFileCache(f);
    this.index.set(makeCard({ path: f.path, ctime: f.stat.ctime, mtime: f.stat.mtime, frontmatter: cache?.frontmatter, tags: cache?.tags?.map((t) => t.tag) }));
  }

  private refresh() {
    this.syncPanels();
    for (const d of this.dashboards) d.refresh();
    for (const l of this.lists) l.refresh();
  }

  /** Puts a dashboard under the title of every open Story note, and takes it off any other. */
  private syncPanels() {
    const open = new Set<MarkdownView>();
    this.app.workspace.iterateAllLeaves(({ view }) => {
      if (!(view instanceof MarkdownView)) return;
      open.add(view);
      const card = view.file && this.index.get(view.file.path);
      const wanted = card && isType(card, "Story") ? card.path : null;
      const panel = this.panels.get(view);
      if (panel && panel.scope.path !== wanted) {
        this.dropPanel(panel);
        this.panels.delete(view);
      }
      if (wanted && !this.panels.has(view)) {
        const el = createDiv({ cls: "no2-panel" });
        this.panels.set(view, this.addChild(new Dashboard(this, el, { kind: "story", path: wanted })));
      }
      if (wanted) this.place(view);
    });
    for (const [view, panel] of this.panels) {
      if (open.has(view)) continue;
      this.dropPanel(panel);
      this.panels.delete(view);
    }
  }

  /**
   * Puts a note's dashboard under its title, in whichever of the editing and reading views is showing.
   * A reading view may not have drawn its title yet, so this tries again for a couple of seconds.
   */
  private place(view: MarkdownView, tries = 20) {
    const el = this.panels.get(view)?.el;
    if (!el) return;
    const mode = view.getMode() === "preview" ? ".markdown-reading-view" : ".markdown-source-view";
    const title = view.contentEl.querySelector(`${mode} .inline-title`);
    if (!title) {
      if (tries) window.setTimeout(() => this.place(view, tries - 1), 100);
    } else if (title.nextElementSibling !== el) title.after(el);
  }

  private dropPanel(panel: Dashboard) {
    this.removeChild(panel);
    panel.el.remove();
  }

  private toggleDashboard() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const here = [...this.dashboards].filter((d) => view?.contentEl.contains(d.el) && d.el.isShown());
    if (!here.length) {
      new Notice("There's no dashboard in this note.");
      return;
    }
    const open = !here.some((d) => d.isOpen);
    for (const d of here) d.toggle(open);
  }
}
