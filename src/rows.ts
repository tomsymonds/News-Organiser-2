import { App, Component, Keymap, setIcon } from "obsidian";
import { Card } from "./card";

export const ICONS: Record<string, string> = {
  story: "newspaper",
  note: "notepad-text",
  person: "user",
  organisation: "building-2",
  event: "calendar",
  script: "scroll-text",
  log: "logs",
};

export const typeIcon = (type: string) => ICONS[type.toLowerCase()] ?? "file";

/** What a row of links needs to know about where it is. */
export interface Place {
  app: App;
  /** The note it's in. */
  path: string;
  owner: Component;
}

export function row(at: Place, parent: HTMLElement, c: Card, icon = typeIcon(c.type)): HTMLElement {
  const el = parent.createDiv({ cls: "no2-row" });
  setIcon(el.createSpan({ cls: "no2-icon" }), icon);
  const text = el.createDiv({ cls: "no2-text" });
  link(at, text, c.title, c.path);
  return text;
}

/** A link that opens like any other in Obsidian: Cmd-click for a new tab, hover for a preview. */
export function link({ app, path, owner }: Place, parent: HTMLElement, text: string, target: string, line: number | null = null) {
  const a = parent.createEl("a", { cls: "internal-link", text, href: target });
  const open = (ev: MouseEvent) => {
    if (ev.type === "auxclick" && ev.button !== 1) return;
    ev.preventDefault();
    ev.stopPropagation();
    void app.workspace.openLinkText(target, path, Keymap.isModEvent(ev), line === null ? undefined : { eState: { line } });
  };
  a.addEventListener("click", open);
  a.addEventListener("auxclick", open);
  a.addEventListener("mouseover", (event) => {
    app.workspace.trigger("hover-link", { event, source: "preview", hoverParent: owner, targetEl: a, linktext: target, sourcePath: path, ...(line === null ? {} : { state: { scroll: line } }) });
  });
}

export function empty(el: HTMLElement, text: string) {
  el.createDiv({ cls: "no2-empty", text });
}

/** In Live Preview a click in a code block would open its source: keeps clicks inside. */
export function keepClicks(owner: Component, el: HTMLElement) {
  for (const type of ["mousedown", "mouseup", "click", "pointerdown"] as const) owner.registerDomEvent(el, type, (ev) => ev.stopPropagation());
}
