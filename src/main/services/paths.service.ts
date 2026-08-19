import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';

// Portable mode: a `portable.flag` file sitting next to the executable switches
// user data from the OS profile (userData) to a `./data/` folder beside the app,
// so a portable build never writes outside its own directory.
//
// Paths are computed lazily (not at module load) because `app.getPath` is only
// safe to call once Electron has finished its own startup; calling it from a
// module-level `const` intermittently threw "Cannot read properties of
// undefined (reading 'getPath')" depending on where this module first got
// imported in the load order.
function isPortableMode(): boolean {
  const exeDir = path.dirname(app.getPath('exe'));
  return fs.existsSync(path.join(exeDir, 'portable.flag'));
}

function resolveUserDataDir(): string {
  if (isPortableMode()) {
    const exeDir = path.dirname(app.getPath('exe'));
    return path.join(exeDir, 'data');
  }
  return app.getPath('userData');
}

let cachedUserDataDir: string | null = null;
export function getUserDataDir(): string {
  if (!cachedUserDataDir) cachedUserDataDir = resolveUserDataDir();
  return cachedUserDataDir;
}

export function getConfigFilePath(): string {
  return path.join(getUserDataDir(), 'config.json');
}
export function getInvalidConfigFilePath(): string {
  return path.join(getUserDataDir(), 'config.invalid.json');
}
export function getHistoryDbPath(): string {
  return path.join(getUserDataDir(), 'history.db');
}
export function getSecretFilePath(): string {
  return path.join(getUserDataDir(), 'auth.bin');
}
export function getLogsDir(): string {
  return path.join(getUserDataDir(), 'logs');
}
export function getJobStatePath(): string {
  return path.join(getUserDataDir(), 'job-state.json');
}

// Legacy v3 locations, read once during migration then left untouched.
export const legacyConfigIniPath = path.join(process.cwd(), 'settings', 'config.ini');
export const legacyHistoryTxtPath = path.join(process.cwd(), 'settings', 'history.txt');

export function ensureUserDataDir() {
  fs.mkdirSync(getUserDataDir(), { recursive: true });
  fs.mkdirSync(getLogsDir(), { recursive: true });
}
