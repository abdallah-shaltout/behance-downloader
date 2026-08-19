import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';

import { migrateV3IniToV4 } from './v3-ini-to-v4.js';

const tmpFiles: string[] = [];

function writeTempIni(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-migration-test-'));
  const file = path.join(dir, 'config.ini');
  fs.writeFileSync(file, content, 'utf-8');
  tmpFiles.push(file);
  return file;
}

afterEach(() => {
  while (tmpFiles.length) {
    const file = tmpFiles.pop()!;
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
});

describe('migrateV3IniToV4', () => {
  it('returns unmigrated defaults when no ini file exists', () => {
    const result = migrateV3IniToV4('C:\\does\\not\\exist\\config.ini');
    expect(result.migrated).toBe(false);
    expect(result.token).toBeNull();
    expect(result.config.version).toBe(4);
  });

  it('maps the repo real-world config.ini shape onto the v4 schema', () => {
    const file = writeTempIni(
      [
        '[main]',
        'downloadFolder=C:\\Users\\abdal\\Downloads\\behance-2',
        'skipProjectsByHistory=false',
        'downloadModulesAsGalleries=false',
        'showBrowser=true',
        'useSystemInstalledChrome=false',
        'turboMode=false',
        'timeoutBetweenPagesInTurboMode=10000',
        'localStorageToken=none',
      ].join('\n'),
    );

    const result = migrateV3IniToV4(file);

    expect(result.migrated).toBe(true);
    expect(result.config.download.folder).toBe('C:\\Users\\abdal\\Downloads\\behance-2');
    expect(result.config.behance.skipByHistory).toBe(false);
    expect(result.config.browser.headless).toBe(false); // showBrowser=true -> headless=false
    expect(result.config.browser.mode).toBe('bundled'); // useSystemInstalledChrome=false
    // 'none' is the v3 sentinel for "no token" and must not become a real value (C7)
    expect(result.token).toBeNull();
  });

  it('extracts a real token and keeps it out of the returned config object', () => {
    const file = writeTempIni(
      ['[main]', 'downloadFolder=C:\\out', 'localStorageToken=REAUTH_SCOPE-abc123'].join('\n'),
    );

    const result = migrateV3IniToV4(file);

    expect(result.token).toBe('REAUTH_SCOPE-abc123');
    expect(JSON.stringify(result.config)).not.toContain('REAUTH_SCOPE');
  });

  it('maps useSystemInstalledChrome=true to browser.mode "system"', () => {
    const file = writeTempIni(
      ['[main]', 'downloadFolder=C:\\out', 'useSystemInstalledChrome=true'].join('\n'),
    );

    expect(migrateV3IniToV4(file).config.browser.mode).toBe('system');
  });

  it('migrates the actual settings/config.ini shipped in this repo without throwing', () => {
    const repoIniPath = path.join(import.meta.dirname, '..', '..', '..', '..', 'settings', 'config.ini');
    if (!fs.existsSync(repoIniPath)) return; // not present in a fresh checkout

    const result = migrateV3IniToV4(repoIniPath);
    expect(result.migrated).toBe(true);
    expect(result.config.version).toBe(4);
    expect(typeof result.config.download.folder).toBe('string');
  });

  it('drops the dead turboMode / timeoutBetweenPagesInTurboMode fields (C4)', () => {
    const file = writeTempIni(
      ['[main]', 'downloadFolder=C:\\out', 'turboMode=true', 'timeoutBetweenPagesInTurboMode=99'].join(
        '\n',
      ),
    );

    const config = migrateV3IniToV4(file).config as unknown as Record<string, unknown>;
    expect(config).not.toHaveProperty('turboMode');
    expect(config).not.toHaveProperty('timeoutBetweenPagesInTurboMode');
  });
});
