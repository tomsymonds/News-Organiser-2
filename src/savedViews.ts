import { App, Menu, Modal, Setting, setIcon } from "obsidian";
import type NewsOrganiser from "./main";
import { ListView, SavedView, sameView, viewOf } from "./fileFilter";

/** How long a press on a touchscreen brings up the menu, in milliseconds. */
const HOLD = 500;

interface Options {
  story: string;
  current: () => ListView;
  apply: (view: SavedView | null) => void;
}

/** A view, and whether it's seen in all stories or only this one. */
type Shown = SavedView & { shared: boolean };
/** Two views can have one name, if one was shared from another story. */
type Which = { name: string; shared: boolean };

/** A row of buttons for a story's saved views. */
export class ViewButtons {
  private signature = "";

  constructor(private plugin: NewsOrganiser, private el: HTMLElement, private o: Options) {}

  private get views(): Shown[] {
    const mark = (shared: boolean) => this.plugin.views(shared ? null : this.o.story).map((v) => ({ ...v, shared }));
    return [...mark(true), ...mark(false)];
  }

  /** Whether the list is as one of the views has it. */
  get matched(): boolean {
    return this.views.some((v) => sameView(v, this.o.current()));
  }

  draw() {
    const views = this.views;
    const signature = JSON.stringify(views.map((v) => [v.name, v.shared]));
    if (signature !== this.signature) {
      this.signature = signature;
      this.el.empty();
      this.el.createSpan({ cls: "no2-facet-name", text: "Views" });
      const box = this.el.createDiv({ cls: "no2-pills", attr: { role: "group", "aria-label": "Saved views" } });
      for (const v of views) this.drawButton(box, { name: v.name, shared: v.shared });
    }
    this.el.toggle(views.length > 0);
    const now = this.o.current();
    this.el.querySelectorAll<HTMLElement>(".no2-pill").forEach((b, i) => b.setAttr("aria-pressed", String(!!views[i] && sameView(views[i], now))));
  }

  save() {
    const { plugin, o } = this;
    new NameModal(plugin.app, "Save view", { name: "", shared: false }, (to) => {
      if (this.taken(to.name)) return `There's already a view called ${to.name}.`;
      this.add({ ...viewOf(o.current()), name: to.name }, to.shared);
      return null;
    }).open();
  }

  private taken(name: string, except?: Which) {
    const low = (s: string) => s.toLowerCase();
    return this.views.some((v) => low(v.name) === low(name) && !(except && v.name === except.name && v.shared === except.shared));
  }

  private find(w: Which) {
    return this.views.find((v) => v.name === w.name && v.shared === w.shared);
  }

  private add(view: SavedView, shared: boolean) {
    const at = shared ? null : this.o.story;
    void this.plugin.setViews(at, [...this.plugin.views(at), view]);
  }

  /** Puts something in a view's place, or takes it out. */
  private replace(w: Which, by: SavedView | null) {
    const at = w.shared ? null : this.o.story;
    void this.plugin.setViews(at, this.plugin.views(at).flatMap((v) => (v.name !== w.name ? [v] : by ? [by] : [])));
  }

  private edit(w: Which) {
    new NameModal(this.plugin.app, "Edit view", w, (to) => {
      if (this.taken(to.name, w)) return `There's already a view called ${to.name}.`;
      const now = this.find(w);
      if (!now) return null;
      const view = { ...viewOf({ ...now, shut: [] }), name: to.name };
      if (to.shared === w.shared) this.replace(w, view);
      else {
        this.add(view, to.shared);
        this.replace(w, null);
      }
      return null;
    }).open();
  }

  private drawButton(box: HTMLElement, w: Which) {
    const b = box.createEl("button", { cls: "no2-pill no2-view", attr: { type: "button" } });
    if (w.shared) {
      setIcon(b.createSpan({ cls: "no2-shared" }), "globe");
      b.setAttr("aria-label", `${w.name}, in all stories`);
    }
    b.createSpan({ text: w.name });
    let held = false;
    let timer = 0;
    const stop = () => window.clearTimeout(timer);
    b.addEventListener("click", () => {
      if (held) {
        held = false;
        return;
      }
      const v = this.find(w);
      if (v) this.o.apply(sameView(v, this.o.current()) ? null : v);
    });
    b.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      stop();
      // On some touchscreens holding does this too.
      if (!held) this.menu(w, ev.clientX, ev.clientY);
    });
    // An iPhone has no right-click.
    b.addEventListener("touchstart", (ev) => {
      held = false;
      const { clientX, clientY } = ev.touches[0];
      stop();
      timer = window.setTimeout(() => {
        held = true;
        this.menu(w, clientX, clientY);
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

  private menu(w: Which, x: number, y: number) {
    const v = this.find(w);
    if (!v) return;
    const menu = new Menu().setUseNativeMenu(false);
    menu.addItem((i) => i.setTitle("Edit").setIcon("pencil").onClick(() => this.edit(w)));
    menu.addItem((i) => i.setTitle("Update to current filters").setIcon("refresh-cw").setDisabled(sameView(v, this.o.current())).onClick(() => this.replace(w, { name: w.name, ...viewOf(this.o.current()) })));
    menu.addItem((i) => i.setTitle(w.shared ? "Delete from all stories" : "Delete").setIcon("trash-2").setWarning(true).onClick(() => this.replace(w, null)));
    menu.showAtPosition({ x, y });
  }
}

/** Asks for a view's name, and whether to show it in all stories. */
class NameModal extends Modal {
  constructor(app: App, private heading: string, private start: Which, /** Says what's wrong with the name, if anything. */ private done: (to: Which) => string | null) {
    super(app);
  }

  onOpen() {
    this.setTitle(this.heading);
    const form = this.contentEl.createEl("form", { cls: "no2-name" });
    const input = form.createEl("input", { type: "text", value: this.start.name, attr: { "aria-label": "Name", placeholder: "Name", maxlength: "40", autocomplete: "off" } });
    const wrong = form.createDiv({ cls: "no2-wrong", attr: { role: "alert" } });
    let { shared } = this.start;
    new Setting(form).setName("Show in all stories").addToggle((t) => t.setValue(shared).onChange((v) => (shared = v)));
    const buttons = form.createDiv({ cls: "modal-button-container" });
    buttons.createEl("button", { cls: "mod-cta", text: "Save", attr: { type: "submit" } });
    buttons.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const name = input.value.trim().replace(/\s+/g, " ");
      const problem = name ? this.done({ name, shared }) : "Give the view a name.";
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
