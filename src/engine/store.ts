/** Saved progress in localStorage. Works, without saving, if storage is blocked or damaged. */
export class Store<T extends object> {
  data: T;
  private readonly key: string;
  constructor(key: string, defaults: T, valid: (d: T) => T) {
    this.key = key;
    this.data = defaults;
    try {
      const raw = localStorage.getItem(key);
      if (raw) this.data = valid({ ...defaults, ...(JSON.parse(raw) as T) });
    } catch { this.data = defaults; }
  }
  save(): void {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch { /* storage unavailable */ }
  }
}
