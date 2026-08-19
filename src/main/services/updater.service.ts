import { autoUpdater } from 'electron-updater';
import log from 'electron-log/main.js';

// §7.5: check on launch + every 4h; never force a restart mid-download —
// the renderer decides when to apply the update via the toast/prompt.
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

export function initAutoUpdater(enabled: boolean): void {
  if (!enabled) return;

  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('error', (error) => log.error('Auto-update error:', error));
  autoUpdater.on('update-downloaded', () => {
    log.info('Update downloaded; will install on quit.');
  });

  autoUpdater.checkForUpdatesAndNotify().catch((error) => log.error('checkForUpdates failed:', error));
  setInterval(() => {
    autoUpdater.checkForUpdatesAndNotify().catch((error) => log.error('checkForUpdates failed:', error));
  }, FOUR_HOURS_MS);
}
