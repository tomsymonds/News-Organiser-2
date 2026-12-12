import { App, Modal, Notice, Setting } from "obsidian";
import { RELIABILITY, Reliability, cleanLink, sourceMarkup } from "./sourceLine";

export type { Reliability };

interface Start {
  link: string;
  description: string;
  reliability: Reliability;
  /** What the button says: "Add source" or "Copy source". */
  action: string;
}

/** Link, description and reliability, then the source line is handed back. */
export class SourceModal extends Modal {
  constructor(app: App, private start: Start, private done: (markup: string) => void) {
    super(app);
  }

  onOpen() {
    this.setTitle("Source");
    let { link, description, reliability } = this.start;
    const form = this.contentEl.createEl("form", { cls: "no2-source" });
    new Setting(form).setName("Link").setDesc("A web address or [[Note]]").addText((t) => {
      t.setPlaceholder("https://… or [[Note]]").setValue(link).onChange((v) => (link = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(form).setName("Description").setDesc("Shown as the link's text").addText((t) => t.setValue(description).onChange((v) => (description = v)));
    const rel = new Setting(form).setName("Reliability");
    const pills = rel.controlEl.createDiv({ cls: "no2-pills" });
    for (const r of RELIABILITY) {
      const b = pills.createEl("button", { cls: "no2-pill", text: r, attr: { type: "button", "aria-pressed": String(r === reliability) } });
      b.addEventListener("click", () => {
        reliability = r;
        for (const x of Array.from(pills.children)) x.setAttr("aria-pressed", String(x === b));
      });
    }
    const buttons = form.createDiv({ cls: "modal-button-container" });
    buttons.createEl("button", { cls: "mod-cta", text: this.start.action, attr: { type: "submit" } });
    buttons.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!cleanLink(link) && !description.trim()) return new Notice("Add a link or a description.");
      this.done(sourceMarkup(link, description, reliability));
      this.close();
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}
