// Copies Playwright's downloaded Chromium build from its actual cache
// location into build/playwright-browsers/, a project-relative path
// electron-builder.yml's extraResources can reliably reference. Needed
// because electron-builder does not correctly resolve an absolute Windows
// path (e.g. %LOCALAPPDATA%\ms-playwright) passed via `from:` — see
// electron-builder.yml's comment on this for the full story (§7.4).
//
// Only stages the exact chromium revision this project's playwright-core
// dependency actually requires (browsers.json), not every cached version —
// a stale extra Chromium build in the cache would otherwise roughly double
// the installer size for nothing.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

function findPlaywrightCache() {
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA, 'ms-playwright');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  }
  return path.join(os.homedir(), '.cache', 'ms-playwright');
}

const browsersManifestPath = path.join(
  import.meta.dirname,
  '..',
  'node_modules',
  'playwright-core',
  'browsers.json',
);
const browsersManifest = JSON.parse(fs.readFileSync(browsersManifestPath, 'utf-8'));
const chromiumEntry = browsersManifest.browsers.find((b) => b.name === 'chromium');
if (!chromiumEntry) {
  console.error('Could not find a "chromium" entry in playwright-core/browsers.json.');
  process.exit(1);
}

const requiredDirName = `chromium-${chromiumEntry.revision}`;
const cacheDir = findPlaywrightCache();
const sourceDir = path.join(cacheDir, requiredDirName);
const destDir = path.join(import.meta.dirname, '..', 'build', 'playwright-browsers');

if (!fs.existsSync(sourceDir)) {
  console.error(
    `${requiredDirName} not found under ${cacheDir}. Run "npx playwright install chromium" first.`,
  );
  process.exit(1);
}

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });
fs.cpSync(sourceDir, path.join(destDir, requiredDirName), { recursive: true });

console.log(`Staged ${requiredDirName} (chromium ${chromiumEntry.browserVersion}) at ${destDir}`);
