import { app, BrowserWindow, Notification, Tray, Menu, nativeImage, shell } from 'electron';
import * as path from 'node:path';

import {
  ensureUserDataDir,
  getConfigFilePath,
  getInvalidConfigFilePath,
  getHistoryDbPath,
  getSecretFilePath,
  getLogsDir,
  getJobStatePath,
  legacyConfigIniPath,
  legacyHistoryTxtPath,
} from './services/paths.service.js';
import { ConfigService } from './services/config.service.js';
import { SecretService } from './services/secret.service.js';
import { HistoryService } from './services/history.service.js';
import { initLogger } from './services/logger.service.js';
import { initAutoUpdater } from './services/updater.service.js';
import { Orchestrator } from './engine/orchestrator.js';
import { registerIpcHandlers } from './ipc/handlers.js';
import { configurePlaywrightBrowsersPath } from './engine/browser-resolver.js';

// Must run before any Playwright chromium.* call — see browser-resolver.ts.
configurePlaywrightBrowsersPath(app.isPackaged, process.resourcesPath);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'BeDownloader',
    width: 1100,
    height: 720,
    minWidth: 860,
    minHeight: 560,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

function resolveIconPath(): string {
  // Dev: build/icon.png sits at the project root, two levels up from
  // out/main/. Packaged: electron-builder.yml ships it via extraResources
  // into process.resourcesPath/build/icon.png instead.
  return app.isPackaged
    ? path.join(process.resourcesPath, 'build', 'icon.png')
    : path.join(__dirname, '../../build/icon.png');
}

function createTray(orchestrator: Orchestrator) {
  const icon = nativeImage.createFromPath(resolveIconPath());
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('BeDownloader');

  function rebuildMenu() {
    const progress = orchestrator.getProgress();
    const menu = Menu.buildFromTemplate([
      { label: 'Show BeDownloader', click: () => mainWindow?.show() },
      { type: 'separator' },
      {
        label: 'Pause',
        enabled: progress.status === 'running',
        click: () => orchestrator.pause(),
      },
      {
        label: 'Resume',
        enabled: progress.status === 'paused',
        click: () => orchestrator.resume(),
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
    tray?.setContextMenu(menu);
  }

  rebuildMenu();
  orchestrator.on('progress', rebuildMenu);
  tray.on('click', () => mainWindow?.show());
}

app.whenReady().then(() => {
  ensureUserDataDir();

  const config = new ConfigService(getConfigFilePath(), getInvalidConfigFilePath(), legacyConfigIniPath);
  const logger = initLogger(config.get().advanced.logLevel, getLogsDir());
  logger.info(`BeDownloader ${app.getVersion()} starting up.`);

  const secret = new SecretService(getSecretFilePath());
  const history = new HistoryService(getHistoryDbPath());
  history.importFromTxt(legacyHistoryTxtPath);

  // A v3 config.ini migration may have surfaced a real Behance token; route it
  // into safeStorage instead of leaving it sitting in the ConfigService's
  // in-memory migration result (fixes C7 — token must never live in config.json).
  if (config.migratedToken && !secret.hasToken()) {
    secret.setToken(config.migratedToken);
  }
  const orchestrator = new Orchestrator({
    getConfig: () => config.get(),
    getToken: () => secret.getToken(),
    history,
    mainDir: __dirname,
    jobStatePath: getJobStatePath(),
  });

  const unfinishedJob = orchestrator.getUnfinishedJob();
  if (unfinishedJob) {
    logger.warn(`Found an unfinished job from a previous run (${unfinishedJob.length} URLs).`);
  }

  registerIpcHandlers({
    config,
    secret,
    history,
    orchestrator,
    getWindow: () => mainWindow,
  });

  // Task 4.16: taskbar progress + a native completion notification, so a job
  // running in the background is visible without the window being focused.
  let wasRunning = false;
  orchestrator.on('progress', (progress) => {
    if (!mainWindow) return;

    if (progress.status === 'running' && progress.projectsTotal > 0) {
      mainWindow.setProgressBar(progress.projectsCompleted / progress.projectsTotal);
      wasRunning = true;
    } else {
      mainWindow.setProgressBar(-1);
    }

    if (wasRunning && (progress.status === 'done' || progress.status === 'aborted')) {
      wasRunning = false;
      if (Notification.isSupported()) {
        const notification = new Notification({
          title: 'BeDownloader',
          body: progress.statusMessage || 'Download finished.',
        });
        // Clicking the notification should take the user straight to their
        // files — the whole point of a background-job notification is "go
        // look at what finished," not just "bring the app to front."
        notification.on('click', () => {
          shell.openPath(config.get().download.folder);
        });
        notification.show();
      }
    }
  });

  app.on('before-quit', () => {
    tray?.destroy();
    config.flush();
    history.close();
  });

  createWindow();
  createTray(orchestrator);
  initAutoUpdater(config.get().advanced.autoUpdate && app.isPackaged);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
