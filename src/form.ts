import { Keymap, Modal, Notice, Platform, TFile, setIcon } from "obsidian";
import type NewsOrganiser from "./main";
import { Card, linkKey } from "./card";
import { NO_DATE, dateText, findDate, validDate } from "./eventDate";
import { LinkField } from "./linkField";
import { Draft, FORM_TYPES, FormType, addStory, appendEntry, emptyDraft, logEntry, noteFile, notePath, noteTitle, problem } from "./newNote";
import { similar } from "./similar";

const LABELS: Record<FormType, string> = { Note: "Note", Person: "Person", Organisation: "Organisation", Event: "Event", Script: "Script", Log: "Log entry" };

/** The notes you go straight into after making them. */
const OPENS: FormType[] = ["Note", "Script"];

/** One form for every type of note. Switching type keeps what's been typed. */
export class NoteForm extends Modal {
  private fields!: HTMLElement;
  private errorEl!: HTMLElement;
  private likeEl: HTMLElement | null = null;
  private titleEl2: HTMLInputElement | HTMLTextAreaElement | null = null;
  private dateEls: HTMLInputElement[] = [];
  private dateNote: HTMLElement | null = null;
  /** Set once a date box is typed in, after which the description no longer fills them. */
  private ownDate = false;
  private timer = 0;
  private saving = false;
  private done = false;

  constructor(private plugin: NewsOrganiser, private type: FormType, private draft: Draft, private restored = false) {
    super(plugin.app);
    this.ownDate = draft.date.year !== null;
  }

  onOpen() {
    this.modalEl.addClass("no2-form");
    this.setTitle("New");
    const types = this.contentEl.createDiv({ cls: "no2-types", attr: { role: "tablist" } });
    for (const type of FORM_TYPES) {
      const b = types.createEl("button", { cls: "no2-tab", text: LABELS[type], attr: { type: "button" } });
      b.dataset.type = type;
      b.addEventListener("click", () => this.switchTo(type));
    }
    if (this.restored) {
      const note = this.contentEl.createDiv({ cls: "no2-restored", text: "Picking up where you left off." });
      note.createEl("button", { text: "Start again", attr: { type: "button" } }).addEventListener("click", () => {
        const { stories, source } = this.draft;
        this.draft = { ...emptyDraft(), stories, source };
        this.ownDate = false;
        note.remove();
        this.draw();
      });
    }
    this.fields = this.contentEl.createDiv();
    this.errorEl = this.contentEl.createDiv({ cls: "no2-error", attr: { role: "alert" } });
    const buttons = this.contentEl.createDiv({ cls: "no2-buttons" });
    buttons.createEl("button", { cls: "no2-other", attr: { type: "button" } }).addEventListener("click", () => void this.save(!OPENS.includes(this.type)));
    buttons.createEl("button", { cls: "mod-cta", attr: { type: "button" } }).addEventListener("click", () => void this.save(OPENS.includes(this.type)));
    this.scope.register(["Mod"], "Enter", () => {
      void this.save(OPENS.includes(this.type));
      return false;
    });
    this.draw();
  }

  onClose() {
    window.clearTimeout(this.timer);
    // Escape or a stray tap shouldn't lose what was typed.
    const typed = this.draft.title.trim() || this.draft.text.trim();
    this.plugin.unfinished = !this.done && typed ? { type: this.type, draft: this.draft } : null;
    this.contentEl.empty();
  }

  private switchTo(type: FormType) {
    if (type === this.type) return;
    this.type = type;
    this.draw();
  }

  private draw() {
    const { type, draft: d } = this;
    for (const b of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".no2-types button"))) b.toggleClass("is-active", b.dataset.type === type);
    this.setTitle(type === "Log" ? "Add log entry" : `New ${LABELS[type].toLowerCase()}`);
    const [other, main] = Array.from(this.contentEl.querySelectorAll<HTMLElement>(".no2-buttons button"));
    main.setText(type === "Log" ? "Add" : OPENS.includes(type) ? "Create and open" : "Create");
    other.setText(OPENS.includes(type) ? "Create" : type === "Log" ? "Add and open" : "Create and open");
    this.error(null);
    const el = this.fields;
    el.empty();
    this.likeEl = this.dateNote = null;
    this.dateEls = [];

    if (type === "Log") {
      this.titleEl2 = this.text(el, "Entry", d.text, (v) => (d.text = v), { rows: 4 });
    } else {
      const label = type === "Person" ? "Name" : type === "Event" ? "Description" : "Title";
      const hint = type === "Person" ? "First Last, Role" : type === "Event" ? "3 May 2026 What happened" : "";
      this.titleEl2 = this.text(el, label, d.title, (v) => this.titled(v), { rows: type === "Event" ? 2 : 0, hint });
      this.likeEl = el.createDiv({ cls: "no2-like" });
      this.drawLike();
    }
    if (type === "Event") this.drawDate(el);
    if (type === "Organisation") this.text(el, "Short name", d.alias, (v) => (d.alias = v), { hint: "Such as an acronym" });

    this.links(el, type === "Log" ? "Story" : "Stories", "Story", d.stories, (v) => (d.stories = v), type === "Log");
    if (type === "Note" || type === "Person" || type === "Organisation") this.category(el, this.plugin.settings.categories[type]);
    if (type === "Script") this.script(el);
    if (type === "Note") this.text(el, "Text", d.text, (v) => (d.text = v), { rows: 4 });

    if (type !== "Log") {
      const more = el.createEl("details", { cls: "no2-more-fields" });
      more.open = d.people.length + d.organisations.length > 0 || !!d.tags;
      more.createEl("summary", { text: type === "Person" ? "Organisations and tags" : "People, organisations and tags" });
      if (type !== "Person") this.links(more, "People", "Person", d.people, (v) => (d.people = v));
      this.links(more, "Organisations", "Organisation", d.organisations, (v) => (d.organisations = v));
      this.text(more, "Tags", d.tags, (v) => (d.tags = v), { hint: "Separated by spaces" });
    }
    if (!Platform.isPhone || !d.title) window.setTimeout(() => this.focusTitle(), 50);
  }

  private focusTitle() {
    const t = this.titleEl2;
    if (!t?.isConnected) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }

  private field(parent: HTMLElement, label: string): { el: HTMLElement; id: string } {
    const el = parent.createDiv({ cls: "no2-field" });
    const id = `no2-${Math.random().toString(36).slice(2)}`;
    el.createEl("label", { text: label, attr: { for: id } });
    return { el, id };
  }

  private text(parent: HTMLElement, label: string, value: string, set: (v: string) => void, o: { rows?: number; hint?: string } = {}) {
    const { el, id } = this.field(parent, label);
    const attr = { id, placeholder: o.hint ?? "", autocomplete: "off" };
    const input = o.rows ? el.createEl("textarea", { attr: { ...attr, rows: String(o.rows) } }) : el.createEl("input", { type: "text", attr });
    input.value = value;
    input.addEventListener("input", () => {
      set(input.value);
      this.error(null);
    });
    if (!o.rows)
      input.addEventListener("keydown", (ev) => {
        const e = ev as KeyboardEvent;
        if (e.key === "Enter" && !e.isComposing && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          void this.save(OPENS.includes(this.type));
        }
      });
    return input;
  }

  private links(parent: HTMLElement, label: string, type: "Story" | "Person" | "Organisation", names: string[], set: (v: string[]) => void, single = false) {
    new LinkField(parent, {
      label, type, single, names: single ? names.slice(0, 1) : names,
      cards: () => this.plugin.index.all(),
      onChange: (v) => {
        set(v);
        this.error(null);
        this.drawLike();
      },
    });
  }

  private category(parent: HTMLElement, choices: string[]) {
    if (!choices.length) return;
    const { el, id } = this.field(parent, "Category");
    const select = el.createEl("select", { cls: "dropdown", attr: { id } });
    select.createEl("option", { text: "None", value: "" });
    for (const c of choices) select.createEl("option", { text: c, value: c });
    // A category picked for another type of note may not be in this one's list.
    if (!choices.includes(this.draft.category)) this.draft.category = "";
    select.value = this.draft.category;
    select.addEventListener("change", () => (this.draft.category = select.value));
  }

  private script(parent: HTMLElement) {
    const d = this.draft;
    const el = parent.createDiv({ cls: "no2-field" });
    el.createEl("label", { text: "Outlets" });
    const box = el.createDiv({ cls: "no2-outlets" });
    for (const o of this.plugin.settings.outlets) {
      const b = box.createEl("button", { cls: "no2-outlet", text: o, attr: { type: "button", "aria-pressed": String(d.outlets.includes(o)) } });
      b.addEventListener("click", () => {
        d.outlets = d.outlets.includes(o) ? d.outlets.filter((x) => x !== o) : [...d.outlets, o];
        b.setAttr("aria-pressed", String(d.outlets.includes(o)));
      });
    }
    const check = (label: string, value: boolean, set: (v: boolean) => void) => {
      const l = parent.createEl("label", { cls: "no2-check" });
      const c = l.createEl("input", { type: "checkbox" });
      c.checked = value;
      c.addEventListener("change", () => set(c.checked));
      l.createSpan({ text: label });
    };
    check("Original journalism", d.oj, (v) => (d.oj = v));
    check("Show word counts", d.showWords, (v) => (d.showWords = v));
  }

  private drawDate(parent: HTMLElement) {
    const { el } = this.field(parent, "Date");
    el.querySelector("label")?.removeAttribute("for");
    const row = el.createDiv({ cls: "no2-date" });
    for (const part of ["day", "month", "year"] as const) {
      const input = row.createEl("input", { type: "text", attr: { inputmode: "numeric", placeholder: part[0].toUpperCase() + part.slice(1), "aria-label": part, autocomplete: "off" } });
      input.addEventListener("input", () => {
        this.ownDate = true;
        const v = input.value.trim();
        this.draft.date[part] = v ? (/^\d+$/.test(v) ? Number(v) : NaN) : null;
        this.drawDateNote();
      });
      this.dateEls.push(input);
    }
    const today = row.createEl("button", { text: "Today", attr: { type: "button" } });
    today.addEventListener("click", () => {
      const now = new Date();
      this.draft.date = { day: now.getDate(), month: now.getMonth() + 1, year: now.getFullYear() };
      this.ownDate = true;
      this.fillDate();
    });
    this.dateNote = el.createDiv({ cls: "no2-sub" });
    // What's been typed for another type of note may have a date in it.
    if (!this.ownDate) this.readDate();
    this.fillDate();
  }

  private fillDate() {
    const { day, month, year } = this.draft.date;
    [day, month, year].forEach((v, i) => {
      if (this.dateEls[i]) this.dateEls[i].value = v === null ? "" : String(v);
    });
    this.drawDateNote();
  }

  private drawDateNote() {
    const { date } = this.draft;
    this.dateNote?.setText(validDate(date) ? `Saved as ${dateText(date)}` : date.year === null ? "Leave the day, or the day and month, blank if you don't know them." : "That date doesn't exist.");
    this.error(null);
  }

  private readDate() {
    this.draft.date = findDate(this.draft.title)?.date ?? { ...NO_DATE };
  }

  private titled(value: string) {
    this.draft.title = value;
    if (this.type === "Event" && !this.ownDate) {
      this.readDate();
      this.fillDate();
    }
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.drawLike(), 120);
  }

  /** The draft as it will be saved: an event's description loses the date that's now in its own boxes. */
  private final(): Draft {
    const d = this.draft;
    if (this.type !== "Event") return d;
    const found = findDate(d.title);
    const same = found && found.date.day === d.date.day && found.date.month === d.date.month && found.date.year === d.date.year;
    return { ...d, title: (same && found.rest) || d.title };
  }

  private drawLike() {
    const el = this.likeEl;
    if (!el) return;
    el.empty();
    const d = this.type === "Event" ? this.final() : this.draft;
    const found = similar(this.plugin.index.all(), d.title, this.type);
    if (!found.length) return;
    el.createDiv({ cls: "no2-heading", text: `Similar ${this.type === "Person" ? "people" : `${this.type.toLowerCase()}s`}` });
    for (const c of found) {
      const row = el.createDiv({ cls: "no2-like-row" });
      const open = row.createEl("button", { cls: "no2-like-open", attr: { type: "button" } });
      open.createSpan({ text: c.title });
      if (c.storyNames.length) open.createSpan({ cls: "no2-sub", text: c.storyNames.slice(0, 2).join(" · ") });
      open.addEventListener("click", (ev) => {
        this.close();
        void this.app.workspace.openLinkText(c.path, "", Keymap.isModEvent(ev));
      });
      const story = this.draft.stories.find((s) => !c.stories.includes(linkKey(s)));
      if (story) {
        const b = row.createEl("button", { text: "Add to story", attr: { type: "button", "aria-label": `Add ${c.title} to ${story}` } });
        b.addEventListener("click", () => void this.addToStory(c, story, b));
      }
    }
  }

  private async addToStory(c: Card, story: string, button: HTMLButtonElement) {
    const file = this.app.vault.getFileByPath(c.path);
    if (!file) return;
    button.disabled = true;
    try {
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => void addStory(fm, story));
      button.empty();
      setIcon(button, "check");
      button.appendText("Added");
      new Notice(`Added “${c.title}” to ${story}.`);
    } catch (e) {
      button.disabled = false;
      this.error(`That note couldn't be changed. ${String(e)}`);
    }
  }

  private error(message: string | null) {
    this.errorEl.setText(message ?? "");
  }

  private async save(open: boolean) {
    if (this.saving) return;
    const d = this.final();
    const wrong = problem(this.type, d);
    if (wrong) return this.error(wrong);
    this.saving = true;
    try {
      const file = this.type === "Log" ? await this.saveLog(d) : await this.saveNote(d);
      this.done = true;
      this.close();
      if (open) await this.app.workspace.getLeaf(false).openFile(file);
      const link = this.type === "Log" ? null : `[[${file.basename}]]`;
      const copied = !open && link ? await navigator.clipboard.writeText(link).then(() => true, () => false) : false;
      new Notice(this.type === "Log" ? `Added to ${file.basename}.` : `Created “${file.basename}”.${copied ? " Its link is on the clipboard." : ""}`);
    } catch (e) {
      this.error(e instanceof Error ? e.message : String(e));
    } finally {
      this.saving = false;
    }
  }

  private async makeFile(path: string, text: string): Promise<TFile> {
    const folder = path.slice(0, path.lastIndexOf("/"));
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    return this.app.vault.create(path, text);
  }

  private async saveNote(d: Draft): Promise<TFile> {
    const path = notePath(this.type, d);
    // Macs and iPhones treat "a.md" and "A.md" as the same file.
    const taken = this.app.vault.getFiles().find((f) => f.path.normalize("NFC").toLowerCase() === path.toLowerCase());
    if (taken) throw new Error(`There's already a note called “${taken.basename}”. Change the title to make a new one.`);
    return this.makeFile(path, noteFile(this.type, d));
  }

  private async saveLog(d: Draft): Promise<TFile> {
    const name = noteTitle("Log", d);
    const story = d.stories[0];
    const logs = [...this.plugin.index.all()].filter((c) => linkKey(c.title) === linkKey(name));
    const card = logs.find((c) => c.stories.includes(linkKey(story))) ?? logs.find((c) => c.path.startsWith("Notes/")) ?? logs[0];
    const path = notePath("Log", d);
    const file = (card && this.app.vault.getFileByPath(card.path)) ?? this.app.vault.getFileByPath(path);
    const entry = logEntry(d);
    if (!file) return this.makeFile(path, appendEntry(noteFile("Log", d), entry));
    await this.app.vault.process(file, (text) => appendEntry(text, entry));
    return file;
  }
}
