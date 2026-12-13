import { App, PluginSettingTab, Setting } from "obsidian";
import { SavedView, readViewList, readViews } from "./fileFilter";
import type NewsOrganiser from "./main";

export interface Settings {
  /** The category menu for each type of note. A type with none has no menu. */
  categories: { Note: string[]; Person: string[]; Organisation: string[] };
  /** Each story's saved views of its files, by its linkKey. */
  views: Record<string, SavedView[]>;
  /** Saved views seen in every story. */
  sharedViews: SavedView[];
  /** Reading speed for script timings, in words a minute. */
  wpm: number;
  /** Show the Daily Note's section on the story in the timeline, where its heading links to the story. */
  dailyEmbed: boolean;
}

const DEFAULTS: Pick<Settings, "categories"> = {
  categories: {
    Note: ["Analysis", "Article", "Briefing", "Call", "Clipping", "Copy", "Cutting", "Document", "Hearing", "Interview", "Judgement", "Meeting", "Pitch", "Planning", "Statement", "Statistics", "Summary", "Transcript"],
    Person: ["BBC", "Business Person", "Campaigner", "Civil Servant", "Communications", "Councillor", "Expert", "Family", "Journalist", "Lawyer", "Minister", "Police Officer", "Politician", "Prosecutor", "Royal Family", "Suspect", "Union", "Victim"],
    Organisation: [],
  },
};

export function readSettings(saved: unknown): Settings {
  const s = (saved ?? {}) as { categories?: Record<string, unknown>; views?: unknown; sharedViews?: unknown; wpm?: unknown; dailyEmbed?: unknown };
  const list = (v: unknown, or: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [...or]);
  return {
    categories: {
      Note: list(s.categories?.Note, DEFAULTS.categories.Note),
      Person: list(s.categories?.Person, DEFAULTS.categories.Person),
      Organisation: list(s.categories?.Organisation, DEFAULTS.categories.Organisation),
    },
    views: readViews(s.views),
    sharedViews: readViewList(s.sharedViews),
    wpm: typeof s.wpm === "number" && s.wpm >= 60 && s.wpm <= 400 ? s.wpm : 158,
    dailyEmbed: s.dailyEmbed === true,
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
    new Setting(this.containerEl)
      .setName("Daily Notes in the timeline")
      .setDesc("Where a Daily Note has a heading that links to the story, show what's under it, up to the next heading.")
      .addToggle((t) =>
        t.setValue(s.dailyEmbed).onChange((v) => {
          s.dailyEmbed = v;
          void this.plugin.saveSettings();
          this.plugin.refresh();
        }),
      );
    new Setting(this.containerEl)
      .setName("Reading speed")
      .setDesc("Words a minute, for the reading times shown in Script notes.")
      .addText((t) =>
        t.setValue(String(s.wpm)).onChange((v) => {
          const n = Number(v);
          if (n >= 60 && n <= 400) {
            s.wpm = n;
            void this.plugin.saveSettings();
          }
        }),
      );
  }
}
