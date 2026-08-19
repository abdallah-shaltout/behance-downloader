import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';

import { resolveExecutablePath, configurePlaywrightBrowsersPath } from './browser-resolver.js';
import type { Config } from '../../shared/config.schema.js';

function baseBrowserConfig(overrides: Partial<Config['browser']> = {}): Config['browser'] {
  return {
    mode: 'bundled',
    headless: true,
    scrollStrategy: 'adaptive',
    ...overrides,
  };
}

const tmpFiles: string[] = [];
afterEach(() => {
  while (tmpFiles.length) {
    const f = tmpFiles.pop()!;
    fs.rmSync(f, { force: true });
  }
});

describe('resolveExecutablePath', () => {
  it('returns undefined for "bundled" (Playwright manages its own browser)', () => {
    expect(resolveExecutablePath(baseBrowserConfig({ mode: 'bundled' }))).toBeUndefined();
  });

  it('returns the customPath for "custom" when it exists', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-browser-test-'));
    const fakeExe = path.join(dir, 'chrome.exe');
    fs.writeFileSync(fakeExe, '');
    tmpFiles.push(fakeExe);

    expect(resolveExecutablePath(baseBrowserConfig({ mode: 'custom', customPath: fakeExe }))).toBe(
      fakeExe,
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('throws a clear error for "custom" when customPath is missing or unset', () => {
    expect(() => resolveExecutablePath(baseBrowserConfig({ mode: 'custom' }))).toThrow(/customPath/);
    expect(() =>
      resolveExecutablePath(baseBrowserConfig({ mode: 'custom', customPath: 'C:\\nope\\chrome.exe' })),
    ).toThrow(/customPath/);
  });

  it('throws a clear, actionable error for "system" when no Chrome is found', () => {
    // No real assumption about the test machine's Chrome install; this may
    // pass silently on a CI box with Chrome present, so only assert the shape
    // when it does throw.
    try {
      const result = resolveExecutablePath(baseBrowserConfig({ mode: 'system' }));
      expect(typeof result === 'string').toBe(true);
    } catch (error) {
      expect((error as Error).message).toMatch(/no installed Chrome was found/);
    }
  });
});

describe('configurePlaywrightBrowsersPath', () => {
  const originalEnv = process.env.PLAYWRIGHT_BROWSERS_PATH;
  afterEach(() => {
    if (originalEnv === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = originalEnv;
  });

  it('sets PLAYWRIGHT_BROWSERS_PATH when packaged', () => {
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    configurePlaywrightBrowsersPath(true, 'C:\\Program Files\\BeDownloader\\resources');
    expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBe(
      path.join('C:\\Program Files\\BeDownloader\\resources', 'playwright-browsers'),
    );
  });

  it('leaves PLAYWRIGHT_BROWSERS_PATH untouched when not packaged (dev mode)', () => {
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    configurePlaywrightBrowsersPath(false, 'C:\\whatever');
    expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBeUndefined();
  });
});
