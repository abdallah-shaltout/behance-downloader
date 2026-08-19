import * as fs from 'node:fs';
import * as path from 'node:path';
import { EventEmitter } from 'node:events';

import { ConfigSchema, defaultConfig, type Config } from '../../shared/config.schema.js';
import { migrateV3IniToV4, archiveLegacyIni } from './migrations/v3-ini-to-v4.js';

type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

function deepMerge<T extends Record<string, unknown>>(base: T, patch: DeepPartial<T>): T {
  const result: Record<string, unknown> = { ...base };
  for (const key of Object.keys(patch)) {
    const patchValue = (patch as Record<string, unknown>)[key];
    const baseValue = base[key];
    if (
      patchValue &&
      typeof patchValue === 'object' &&
      !Array.isArray(patchValue) &&
      baseValue &&
      typeof baseValue === 'object' &&
      !Array.isArray(baseValue)
    ) {
      result[key] = deepMerge(baseValue as Record<string, unknown>, patchValue as Record<string, unknown>);
    } else if (patchValue !== undefined) {
      result[key] = patchValue;
    }
  }
  return result as T;
}

export type ConfigLoadResult = {
  config: Config;
  invalid: boolean;
  migratedFromV3: boolean;
  migratedToken: string | null;
};

export class ConfigService extends EventEmitter {
  private config: Config;
  private writeTimer: NodeJS.Timeout | null = null;
  private readonly writeDebounceMs = 250;

  // Non-null only for the one load that migrated a v3 config.ini with a real
  // token in it. main/index.ts consumes this once at startup to seed
  // SecretService, then it's irrelevant for the rest of the process lifetime.
  readonly migratedToken: string | null;

  constructor(
    private readonly configFilePath: string,
    private readonly invalidConfigFilePath: string,
    private readonly legacyIniPath: string,
  ) {
    super();
    const { config, migratedToken } = this.load();
    this.config = config;
    this.migratedToken = migratedToken;
  }

  get(): Config {
    return this.config;
  }

  // Deep-merges `patch` onto the current config, validates, writes (debounced),
  // and broadcasts config:changed so open windows and the engine react live.
  set(patch: DeepPartial<Config>): Config {
    const merged = deepMerge(this.config, patch);
    const parsed = ConfigSchema.parse(merged);
    this.config = parsed;
    this.scheduleWrite();
    this.emit('changed', this.config);
    return this.config;
  }

  reset(): Config {
    this.config = defaultConfig;
    this.scheduleWrite();
    this.emit('changed', this.config);
    return this.config;
  }

  // Loads config.json if present; otherwise migrates settings/config.ini (v3) if
  // present; otherwise falls back to defaults. On a corrupt config.json, the bad
  // file is preserved as config.invalid.json (never silently discarded) and
  // defaults are used instead so the app still starts (fixes C2's silent failure —
  // callers should surface `invalid: true` as a toast).
  private load(): ConfigLoadResult {
    if (fs.existsSync(this.configFilePath)) {
      try {
        const raw = fs.readFileSync(this.configFilePath, 'utf-8');
        const parsed = ConfigSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          return { config: parsed.data, invalid: false, migratedFromV3: false, migratedToken: null };
        }
        fs.copyFileSync(this.configFilePath, this.invalidConfigFilePath);
        return { config: defaultConfig, invalid: true, migratedFromV3: false, migratedToken: null };
      } catch {
        // Malformed JSON throws before safeParse ever runs — still preserve the
        // original file so the user's settings aren't silently discarded (C2).
        try {
          fs.copyFileSync(this.configFilePath, this.invalidConfigFilePath);
        } catch {
          /* best effort */
        }
        return { config: defaultConfig, invalid: true, migratedFromV3: false, migratedToken: null };
      }
    }

    const migration = migrateV3IniToV4(this.legacyIniPath);
    if (migration.migrated) {
      this.writeSync(migration.config);
      archiveLegacyIni(this.legacyIniPath);
      return {
        config: migration.config,
        invalid: false,
        migratedFromV3: true,
        migratedToken: migration.token,
      };
    }

    return { config: defaultConfig, invalid: false, migratedFromV3: false, migratedToken: null };
  }

  private scheduleWrite() {
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => this.writeSync(this.config), this.writeDebounceMs);
  }

  // Atomic write: write to a temp file in the same directory, then rename over
  // the target. A crash mid-write leaves either the old file or the new one
  // intact — never a truncated config.json.
  private writeSync(config: Config) {
    fs.mkdirSync(path.dirname(this.configFilePath), { recursive: true });
    const tempPath = `${this.configFilePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(config, null, 2), 'utf-8');
    fs.renameSync(tempPath, this.configFilePath);
  }

  // Flushes any pending debounced write immediately (e.g. before app quit).
  flush() {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = null;
      this.writeSync(this.config);
    }
  }
}
