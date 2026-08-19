import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ini from 'ini';

import { ConfigSchema, defaultConfig, type Config } from '../../../shared/config.schema.js';

type LegacyIniShape = {
  downloadFolder?: string;
  skipProjectsByHistory?: boolean;
  downloadModulesAsGalleries?: boolean;
  showBrowser?: boolean;
  useSystemInstalledChrome?: boolean;
  localStorageToken?: string;
  // turboMode / timeoutBetweenPagesInTurboMode intentionally dropped (C4: dead settings)
};

export type MigrationResult = {
  migrated: boolean;
  config: Config;
  token: string | null;
};

// Reads the v3 settings/config.ini (if present), maps its keys onto the v4 schema,
// and returns the token separately so the caller can route it into SecretService
// instead of the config file (C7 — token must not live in plaintext JSON either).
// iniPath is required (not defaulted to an Electron `app.getPath` location) so this
// module stays importable outside an Electron process, e.g. under Vitest.
export function migrateV3IniToV4(iniPath: string): MigrationResult {
  if (!fs.existsSync(iniPath)) {
    return { migrated: false, config: defaultConfig, token: null };
  }

  const raw = fs.readFileSync(iniPath, 'utf-8');
  const parsed = ini.parse(raw);
  const main: LegacyIniShape = parsed.main ?? {};

  const merged: Config = ConfigSchema.parse({
    ...defaultConfig,
    download: {
      ...defaultConfig.download,
      folder:
        typeof main.downloadFolder === 'string' && main.downloadFolder.length > 0
          ? main.downloadFolder
          : defaultConfig.download.folder,
    },
    organize: { ...defaultConfig.organize },
    behance: {
      ...defaultConfig.behance,
      skipByHistory:
        typeof main.skipProjectsByHistory === 'boolean'
          ? main.skipProjectsByHistory
          : defaultConfig.behance.skipByHistory,
      modulesAsGalleries:
        typeof main.downloadModulesAsGalleries === 'boolean'
          ? main.downloadModulesAsGalleries
          : defaultConfig.behance.modulesAsGalleries,
    },
    browser: {
      ...defaultConfig.browser,
      mode: main.useSystemInstalledChrome === true ? 'system' : defaultConfig.browser.mode,
      headless: main.showBrowser === true ? false : defaultConfig.browser.headless,
    },
    ui: { ...defaultConfig.ui },
    advanced: { ...defaultConfig.advanced },
  });

  const token =
    typeof main.localStorageToken === 'string' &&
    main.localStorageToken !== '' &&
    main.localStorageToken !== 'none'
      ? main.localStorageToken
      : null;

  return { migrated: true, config: merged, token };
}

// Archives the INI beside itself so a re-run of the app never re-migrates or
// silently loses the file the README told users to hand-edit for years.
export function archiveLegacyIni(iniPath: string) {
  if (!fs.existsSync(iniPath)) return;
  const archivedPath = path.join(path.dirname(iniPath), 'config.ini.v3-migrated');
  if (!fs.existsSync(archivedPath)) {
    fs.renameSync(iniPath, archivedPath);
  }
}
