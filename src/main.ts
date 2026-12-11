import { MarkdownRenderChild, MarkdownView, Notice, Plugin, TAbstractFile, TFile, debounce } from "obsidian";
import { isoDay, isType, makeCard } from "./card";
import { DashState } from "./dashState";
import { Dashboard } from "./dashboard";
import { NoteIndex } from "./noteIndex";

const STATE_KEY = "news-organiser-2-dashboards";

export default class NewsOrganiser extends Plugin {
  index = new NoteIndex();
  state!: DashState;
  dashboards = new Set<Dashboard>();
  today = isoDay(new Date());
  /** The dashboard drawn under the title of each open Story note. */
  private panels = new Map<MarkdownView, Dashboard>();

  async onload() {
    this.state = new DashState(this.app.loadLocalStorage(STATE_KEY), (d) => this.app.saveLocalStorage(STATE_KEY, d));

    this.registerMarkdownCodeBlockProcessor("news-today", (_source, el, ctx) => {
      const child = new MarkdownRenderChild(el);
      child.addChild(new Dashboard(this, el.createDiv(), { kind: "today", path: ctx.sourcePath }));
      ctx.addChild(child);
    });

    this.addCommand({
      id: "toggle-dashboard",
      name: "Open or close dashboard",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "D" }],
      callback: () => this.toggleDashboard(),
    });

    this.app.workspace.onLayoutReady(() => this.start());
  }

  onunload() {
    for (const d of this.panels.values()) this.dropPanel(d);
    this.panels.clear();
  }

  get hasMeTasks(): boolean {
    const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins;
    return !!plugins?.plugins?.["metasks"];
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
        this.state.remove(f.path);
        this.state.remove(`today:${f.path}`);
        soon();
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, old) => {
        this.index.remove(old);
        this.state.rename(old, f.path);
        this.state.rename(`today:${old}`, `today:${f.path}`);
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
    const frontmatter = this.app.metadataCache.getFileCache(f)?.frontmatter;
    this.index.set(makeCard({ path: f.path, ctime: f.stat.ctime, mtime: f.stat.mtime, frontmatter }));
  }

  private refresh() {
    this.syncPanels();
    for (const d of this.dashboards) d.refresh();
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
