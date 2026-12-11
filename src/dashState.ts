export interface DashView {
  open: boolean;
  tab: string;
}

/** How each dashboard was left, by note path. Kept on this device only. */
export class DashState {
  private views: Record<string, DashView>;

  constructor(saved: unknown, private save: (data: Record<string, DashView>) => void) {
    this.views = {};
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    for (const [path, v] of Object.entries(saved as Record<string, Partial<DashView> | null>)) {
      if (v && typeof v.open === "boolean") this.views[path] = { open: v.open, tab: typeof v.tab === "string" ? v.tab : "today" };
    }
  }

  get(path: string): DashView {
    return this.views[path] ?? { open: false, tab: "today" };
  }

  update(path: string, patch: Partial<DashView>) {
    this.views[path] = { ...this.get(path), ...patch };
    this.save(this.views);
  }

  /** Covers a renamed folder too, since every note in it reports its own rename. */
  rename(from: string, to: string) {
    if (!this.views[from]) return;
    this.views[to] = this.views[from];
    this.remove(from);
  }

  remove(path: string) {
    if (!this.views[path]) return;
    delete this.views[path];
    this.save(this.views);
  }
}
