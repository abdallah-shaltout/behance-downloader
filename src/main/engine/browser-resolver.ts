import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { Config } from '../../shared/config.schema.js';

// Packaged builds ship Playwright's Chromium under
// process.resourcesPath/playwright-browsers (electron-builder.yml's
// extraResources) instead of the dev-time %LOCALAPPDATA%\ms-playwright
// cache. Setting PLAYWRIGHT_BROWSERS_PATH before the first `chromium.*`
// call redirects Playwright's own resolution there — this must run once,
// early, before any browser launch (main/index.ts calls it at startup).
export function configurePlaywrightBrowsersPath(isPackaged: boolean, resourcesPath: string): void {
  if (isPackaged) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(resourcesPath, 'playwright-browsers');
  }
}

// Chrome resolution order per config.browser.mode (fixes B6: the v3 code
// hardcoded a sibling folder name like `[chrome-win64-140.0.7339.16]` that
// broke on every Chrome version bump):
//   bundled -> Playwright's own downloaded Chromium (no explicit path needed)
//   custom  -> config.browser.customPath, validated to exist
//   system  -> a real installed Chrome, found via well-known OS install paths
export function resolveExecutablePath(config: Config['browser']): string | undefined {
  if (config.mode === 'bundled') {
    return undefined; // let Playwright manage its own browser
  }

  if (config.mode === 'custom') {
    if (!config.customPath || !fs.existsSync(config.customPath)) {
      throw new Error(
        `browser.mode is "custom" but customPath ${config.customPath ? `("${config.customPath}") ` : ''}does not exist.`,
      );
    }
    return config.customPath;
  }

  const systemPath = findSystemChrome();
  if (!systemPath) {
    throw new Error(
      'browser.mode is "system" but no installed Chrome was found. Install Chrome or switch to "bundled" in Settings.',
    );
  }
  return systemPath;
}

function findSystemChrome(): string | null {
  const platform = process.platform;

  const candidates: string[] =
    platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
        ]
      : platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser'];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}
