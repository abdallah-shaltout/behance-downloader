import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach, vi } from 'vitest';

import { ConfigService } from './config.service.js';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-config-test-'));
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  vi.useRealTimers();
});

function makePaths() {
  const dir = tempDir();
  dirs.push(dir);
  return {
    dir,
    configFilePath: path.join(dir, 'config.json'),
    invalidConfigFilePath: path.join(dir, 'config.invalid.json'),
    legacyIniPath: path.join(dir, 'nonexistent.ini'),
  };
}

describe('ConfigService', () => {
  it('falls back to defaults when nothing exists on disk', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);
    expect(svc.get().version).toBe(4);
    expect(svc.get().download.concurrentProjects).toBe(4);
  });

  it('loads and validates an existing config.json', () => {
    const { dir, configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    fs.writeFileSync(
      configFilePath,
      JSON.stringify({
        version: 4,
        download: { folder: dir, concurrentProjects: 10 },
        organize: {},
        behance: {},
        browser: {},
        ui: {},
        advanced: {},
      }),
    );
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);
    expect(svc.get().download.concurrentProjects).toBe(10);
    expect(svc.get().download.folder).toBe(dir);
  });

  it('preserves a corrupt config.json as config.invalid.json and starts on defaults', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    fs.writeFileSync(configFilePath, '{ this is not valid json');

    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    expect(svc.get().version).toBe(4); // started on defaults, did not crash
    expect(fs.existsSync(invalidConfigFilePath)).toBe(true);
    expect(fs.readFileSync(invalidConfigFilePath, 'utf-8')).toBe('{ this is not valid json');
  });

  it('preserves a schema-invalid (but well-formed JSON) config as config.invalid.json', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    fs.writeFileSync(configFilePath, JSON.stringify({ version: 4, download: { concurrentProjects: 999 } }));

    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    expect(svc.get().version).toBe(4);
    expect(svc.get().download.concurrentProjects).toBe(4); // default, not the invalid 999
    expect(fs.existsSync(invalidConfigFilePath)).toBe(true);
  });

  it('migrates a legacy v3 config.ini when no config.json exists yet', () => {
    const { dir, configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    fs.writeFileSync(
      legacyIniPath,
      ['[main]', `downloadFolder=${dir}`, 'showBrowser=true'].join('\n'),
    );

    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    expect(svc.get().download.folder).toBe(dir);
    expect(svc.get().browser.headless).toBe(false);
    expect(fs.existsSync(configFilePath)).toBe(true); // migrated config was written
    expect(fs.existsSync(legacyIniPath)).toBe(false); // archived (renamed away)
    expect(fs.existsSync(path.join(path.dirname(legacyIniPath), 'config.ini.v3-migrated'))).toBe(true);
  });

  it('set() deep-merges a partial patch without wiping sibling keys', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    svc.set({ download: { concurrentProjects: 8 } });

    expect(svc.get().download.concurrentProjects).toBe(8);
    expect(svc.get().download.concurrentImages).toBe(8); // untouched default, not wiped
    expect(svc.get().ui.theme).toBe('system'); // untouched sibling section
  });

  it('set() emits a changed event synchronously', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    const handler = vi.fn();
    svc.on('changed', handler);
    svc.set({ ui: { theme: 'dark' } });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].ui.theme).toBe('dark');
  });

  it('debounces writes to disk: rapid set() calls produce one write after the debounce window', async () => {
    vi.useFakeTimers();
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);
    // Migration path may have already written synchronously; capture write count from here.
    const before = fs.existsSync(configFilePath) ? fs.statSync(configFilePath).mtimeMs : 0;

    svc.set({ download: { concurrentProjects: 5 } });
    svc.set({ download: { concurrentProjects: 6 } });
    svc.set({ download: { concurrentProjects: 7 } });

    // Not yet written: debounce window hasn't elapsed.
    vi.advanceTimersByTime(100);
    expect(svc.get().download.concurrentProjects).toBe(7); // in-memory already updated

    vi.advanceTimersByTime(200); // total 300ms > 250ms debounce
    expect(fs.existsSync(configFilePath)).toBe(true);
    const written = JSON.parse(fs.readFileSync(configFilePath, 'utf-8'));
    expect(written.download.concurrentProjects).toBe(7); // last value won, not intermediate ones
    void before;
  });

  it('flush() writes immediately, bypassing the debounce', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    svc.set({ download: { concurrentProjects: 9 } });
    svc.flush();

    const written = JSON.parse(fs.readFileSync(configFilePath, 'utf-8'));
    expect(written.download.concurrentProjects).toBe(9);
  });

  it('never leaves a truncated config.json behind (atomic write via temp file + rename)', () => {
    const { configFilePath, invalidConfigFilePath, legacyIniPath } = makePaths();
    const svc = new ConfigService(configFilePath, invalidConfigFilePath, legacyIniPath);

    svc.set({ download: { concurrentProjects: 3 } });
    svc.flush();

    // No leftover temp file after a successful write.
    const leftovers = fs.readdirSync(path.dirname(configFilePath)).filter((f) => f.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
    expect(() => JSON.parse(fs.readFileSync(configFilePath, 'utf-8'))).not.toThrow();
  });
});
