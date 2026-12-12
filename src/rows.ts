import { App, Component, Keymap, getAllTags, setIcon } from "obsidian";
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

/**
 * Supercharged Links colours links by data-link-* attributes it adds to the links it finds.
 * It doesn't look inside the dashboard, so add the same attributes here, from its own settings.
 */
function supercharge(app: App, a: HTMLElement, target: string, from: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sl = (app as any).plugins?.plugins?.["supercharged-links-obsidian"];
  if (!sl?.settings) return;
  const dest = app.metadataCache.getFirstLinkpathDest(target.split("#")[0], from);
  if (!dest) return;
  const cache = app.metadataCache.getFileCache(dest);
  const fm = cache?.frontmatter ?? {};
  let tags = "";
  for (const attr of (sl.settings.targetAttributes ?? []) as string[]) {
    if (!(attr in fm)) continue;
    if (attr === "tag" || attr === "tags") tags += fm[attr];
    else a.setAttr(`data-link-${attr.toLowerCase()}`, String(fm[attr]));
  }
  if (sl.settings.targetTags && cache) tags += (getAllTags(cache) ?? []).join(" ");
  a.setAttr("data-link-tags", tags);
  a.setAttr("data-link-path", dest.path);
  a.addClasses(["data-link-icon", "data-link-icon-after", "data-link-text"]);
}

/** A link that opens like any other in Obsidian: Cmd-click for a new tab, hover for a preview. */
export function link({ app, path, owner }: Place, parent: HTMLElement, text: string, target: string, line: number | null = null) {
  const a = parent.createEl("a", { cls: "internal-link", text, href: target });
  supercharge(app, a, target, path);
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
