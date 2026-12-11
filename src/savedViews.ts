import { App, Menu, Modal } from "obsidian";
import type NewsOrganiser from "./main";
import { ListView, SavedView, sameView, viewOf } from "./fileFilter";

/** How long a press on a touchscreen brings up the menu, in milliseconds. */
const HOLD = 500;

interface Options {
  story: string;
  current: () => ListView;
  apply: (view: SavedView | null) => void;
}

/** A row of buttons for a story's saved views. */
export class ViewButtons {
  private signature = "";

  constructor(private plugin: NewsOrganiser, private el: HTMLElement, private o: Options) {}

  private get views(): SavedView[] {
    return this.plugin.views(this.o.story);
  }

  /** Whether the list is as one of the views has it. */
  get matched(): boolean {
    return this.views.some((v) => sameView(v, this.o.current()));
  }

  draw() {
    const views = this.views;
    const signature = JSON.stringify(views.map((v) => v.name));
    if (signature !== this.signature) {
      this.signature = signature;
      this.el.empty();
      this.el.createSpan({ cls: "no2-facet-name", text: "Views" });
      const box = this.el.createDiv({ cls: "no2-pills", attr: { role: "group", "aria-label": "Saved views" } });
      for (const v of views) this.drawButton(box, v.name);
    }
    this.el.toggle(views.length > 0);
    const now = this.o.current();
    this.el.querySelectorAll<HTMLElement>(".no2-pill").forEach((b, i) => b.setAttr("aria-pressed", String(!!views[i] && sameView(views[i], now))));
  }

  save() {
    const { plugin, o } = this;
    new NameModal(plugin.app, "Save view", "", (name) => {
      if (this.taken(name)) return `There's already a view called ${name}.`;
      void plugin.setViews(o.story, [...this.views, { name, ...viewOf(o.current()) }]);
      return null;
    }).open();
  }

  private taken(name: string, except = "") {
    const low = (s: string) => s.toLowerCase();
    return this.views.some((v) => low(v.name) === low(name) && v.name !== except);
  }

  private find(name: string) {
    return this.views.find((v) => v.name === name);
  }

  /** Puts something in a view's place, or takes it out. */
  private replace(name: string, by: SavedView | null) {
    void this.plugin.setViews(this.o.story, this.views.flatMap((v) => (v.name !== name ? [v] : by ? [by] : [])));
  }

  private drawButton(box: HTMLElement, name: string) {
    const b = box.createEl("button", { cls: "no2-pill no2-view", text: name, attr: { type: "button" } });
    let held = false;
    let timer = 0;
    const stop = () => window.clearTimeout(timer);
    b.addEventListener("click", () => {
      if (held) {
        held = false;
        return;
      }
      const v = this.find(name);
      if (v) this.o.apply(sameView(v, this.o.current()) ? null : v);
    });
    b.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      stop();
      // On some touchscreens holding does this too.
      if (!held) this.menu(name, ev.clientX, ev.clientY);
    });
    // An iPhone has no right-click.
    b.addEventListener("touchstart", (ev) => {
      held = false;
      const { clientX, clientY } = ev.touches[0];
      stop();
      timer = window.setTimeout(() => {
        held = true;
        this.menu(name, clientX, clientY);
      }, HOLD);
    }, { passive: true });
    b.addEventListener("touchmove", stop, { passive: true });
    b.addEventListener("touchcancel", stop);
    b.addEventListener("touchend", (ev) => {
      stop();
      // Lifting the finger would press the button, or close the menu.
      if (held && ev.cancelable) {
        ev.preventDefault();
        held = false;
      }
    });
  }

  private menu(name: string, x: number, y: number) {
    const v = this.find(name);
    if (!v) return;
    const menu = new Menu().setUseNativeMenu(false);
    menu.addItem((i) => i.setTitle("Rename").setIcon("pencil").onClick(() =>
      new NameModal(this.plugin.app, "Rename view", name, (to) => {
        if (this.taken(to, name)) return `There's already a view called ${to}.`;
        const now = this.find(name);
        if (now) this.replace(name, { ...now, name: to });
        return null;
      }).open(),
    ));
    menu.addItem((i) => i.setTitle("Update to current filters").setIcon("refresh-cw").setDisabled(sameView(v, this.o.current())).onClick(() => this.replace(name, { name, ...viewOf(this.o.current()) })));
    menu.addItem((i) => i.setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(() => this.replace(name, null)));
    menu.showAtPosition({ x, y });
  }
}

/** Asks for a name. */
class NameModal extends Modal {
  constructor(app: App, private heading: string, private start: string, /** Says what's wrong with the name, if anything. */ private done: (name: string) => string | null) {
    super(app);
  }

  onOpen() {
    this.setTitle(this.heading);
    const form = this.contentEl.createEl("form", { cls: "no2-name" });
    const input = form.createEl("input", { type: "text", value: this.start, attr: { "aria-label": "Name", placeholder: "Name", maxlength: "40", autocomplete: "off" } });
    const wrong = form.createDiv({ cls: "no2-wrong", attr: { role: "alert" } });
    const buttons = form.createDiv({ cls: "modal-button-container" });
    buttons.createEl("button", { cls: "mod-cta", text: "Save", attr: { type: "submit" } });
    buttons.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const name = input.value.trim().replace(/\s+/g, " ");
      const problem = name ? this.done(name) : "Give the view a name.";
      if (problem === null) this.close();
      else wrong.setText(problem);
    });
    input.focus();
    input.select();
  }

  onClose() {
    this.contentEl.empty();
  }
}
