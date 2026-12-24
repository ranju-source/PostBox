import { appSettingsSchema, DEFAULT_APP_SETTINGS, type AppSettings } from '@postbox/core';
import type { Db } from './database.ts';

export class SettingsStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  get(): AppSettings {
    const rows = this.#db
      .prepare<[], { key: string; value_json: string }>('SELECT key, value_json FROM settings')
      .all();
    const settings: Record<string, unknown> = { ...DEFAULT_APP_SETTINGS };
    for (const { key, value_json } of rows) {
      const field = appSettingsSchema.shape[key as keyof AppSettings];
      // A value that is no longer valid falls back to its default.
      const parsed = field?.safeParse(JSON.parse(value_json));
      if (parsed?.success) settings[key] = parsed.data;
    }
    return appSettingsSchema.parse(settings);
  }

  update(changes: Partial<AppSettings>): AppSettings {
    const statement = this.#db.prepare(
      'INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)',
    );
    this.#db.transaction(() => {
      for (const [key, value] of Object.entries(changes)) statement.run(key, JSON.stringify(value));
    })();
    return this.get();
  }
}
