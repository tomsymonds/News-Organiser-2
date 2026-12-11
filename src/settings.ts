import { App, PluginSettingTab, Setting } from "obsidian";
import type NewsOrganiser from "./main";

export interface Settings {
  /** The category menu for each type of note. A type with none has no menu. */
  categories: { Note: string[]; Person: string[]; Organisation: string[] };
  outlets: string[];
}

const DEFAULTS: Settings = {
  categories: {
    Note: ["Analysis", "Article", "Briefing", "Call", "Clipping", "Copy", "Cutting", "Document", "Hearing", "Interview", "Judgement", "Meeting", "Pitch", "Planning", "Statement", "Statistics", "Summary", "Transcript"],
    Person: ["BBC", "Business Person", "Campaigner", "Civil Servant", "Communications", "Councillor", "Expert", "Family", "Journalist", "Lawyer", "Minister", "Police Officer", "Politician", "Prosecutor", "Royal Family", "Suspect", "Union", "Victim"],
    Organisation: [],
  },
  outlets: ["AMBulls", "Breakfast", "Channel", "Copy", "Midnight", "One", "Online", "PM", "R1300", "R1700", "R1800", "R2200", "RToday", "Six", "Social", "Streaming", "Summs", "Ten", "WATO", "WorldService"],
};

export function readSettings(saved: unknown): Settings {
  const s = (saved ?? {}) as { categories?: Record<string, unknown>; outlets?: unknown };
  const list = (v: unknown, or: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [...or]);
  return {
    categories: {
      Note: list(s.categories?.Note, DEFAULTS.categories.Note),
      Person: list(s.categories?.Person, DEFAULTS.categories.Person),
      Organisation: list(s.categories?.Organisation, DEFAULTS.categories.Organisation),
    },
    outlets: list(s.outlets, DEFAULTS.outlets),
  };
}

export class SettingsTab extends PluginSettingTab {
  constructor(app: App, private plugin: NewsOrganiser) {
    super(app, plugin);
  }

  display() {
    this.containerEl.empty();
    const s = this.plugin.settings;
    const list = (name: string, desc: string, get: () => string[], set: (v: string[]) => void) =>
      new Setting(this.containerEl)
        .setName(name)
        .setDesc(desc)
        .addTextArea((t) => {
          t.inputEl.rows = 8;
          t.setValue(get().join("\n")).onChange((v) => {
            set([...new Set(v.split("\n").map((x) => x.trim()).filter(Boolean))]);
            void this.plugin.saveSettings();
          });
        });
    for (const type of ["Note", "Person", "Organisation"] as const)
      list(`${type} categories`, "One on each line. Leave this blank for no category menu.", () => s.categories[type], (v) => (s.categories[type] = v));
    list("Outlets", "The tags offered for a script. One on each line, without the #.", () => s.outlets, (v) => (s.outlets = v.map((x) => x.replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean)));
  }
}
