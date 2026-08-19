import { app, ipcMain, dialog, shell, BrowserWindow } from 'electron';
import log from 'electron-log/main.js';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { ConfigService } from '../services/config.service.js';
import type { SecretService } from '../services/secret.service.js';
import type { HistoryService } from '../services/history.service.js';
import type { Orchestrator } from '../engine/orchestrator.js';
import type { EventChannels } from './channels.js';

export type HandlerDeps = {
  config: ConfigService;
  secret: SecretService;
  history: HistoryService;
  orchestrator: Orchestrator;
  getWindow: () => BrowserWindow | null;
};

export function broadcast<K extends keyof EventChannels>(
  window: BrowserWindow | null,
  channel: K,
  payload: EventChannels[K],
) {
  window?.webContents.send(channel, payload);
}

export function registerIpcHandlers(deps: HandlerDeps) {
  const { config, secret, history, orchestrator, getWindow } = deps;

  ipcMain.handle('config:get', () => config.get());
  ipcMain.handle('config:set', (_e, partial) => config.set(partial));
  ipcMain.handle('config:reset', () => config.reset());

  ipcMain.handle('secret:getToken', () => secret.getToken());
  ipcMain.handle('secret:setToken', (_e, token: string) => secret.setToken(token));
  ipcMain.handle('secret:clearToken', () => secret.clearToken());

  ipcMain.handle('history:list', (_e, opts) => history.list(opts));
  ipcMain.handle('history:count', (_e, opts) => history.count(opts));
  ipcMain.handle('history:clear', () => history.clear());
  ipcMain.handle('history:remove', (_e, url: string) => history.remove(url));
  ipcMain.handle('history:exportCsv', (_e, destPath: string) => history.exportCsv(destPath));

  // Fire-and-forget: orchestrator.start() only resolves once the whole job is
  // done, and job:start must return immediately or the renderer's await would
  // hang for the entire run instead of getting live job:progress events.
  ipcMain.handle('job:start', (_e, urls: string[]) => {
    orchestrator.start(urls).catch((error) => {
      log.error('Job failed:', error);
    });
  });
  ipcMain.handle('job:pause', () => orchestrator.pause());
  ipcMain.handle('job:resume', () => orchestrator.resume());
  ipcMain.handle('job:stop', () => orchestrator.stop());
  ipcMain.handle('job:retryFailed', () => orchestrator.retryFailed());
  ipcMain.handle('job:getProgress', () => orchestrator.getProgress());
  ipcMain.handle('job:getUnfinished', () => orchestrator.getUnfinishedJob());
  ipcMain.handle('job:discardUnfinished', () => orchestrator.discardUnfinishedJob());

  ipcMain.handle('dialog:selectFolder', async () => {
    const window = getWindow();
    if (!window) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
    });
    return canceled ? null : filePaths[0];
  });

  ipcMain.handle('dialog:openPath', (_e, filePath: string) => shell.openPath(filePath));
  ipcMain.handle('dialog:showItemInFolder', (_e, filePath: string) => shell.showItemInFolder(filePath));

  const imageMimeByExt: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
  };

  // Preview thumbnails only — never serves arbitrary files. Scoped to the
  // configured download folder and image extensions only (videos are large
  // and shown as a static icon in the grid instead, opened via
  // dialog:openPath rather than decoded into a data URL here).
  ipcMain.handle('media:readAsDataUrl', (_e, filePath: string) => {
    const downloadFolder = path.resolve(config.get().download.folder);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(downloadFolder + path.sep)) return null;

    const mime = imageMimeByExt[path.extname(resolved).toLowerCase()];
    if (!mime) return null;

    try {
      const buffer = fs.readFileSync(resolved);
      return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  });

  ipcMain.handle('app:getVersion', () => app.getVersion());

  orchestrator.on('progress', (progress) => broadcast(getWindow(), 'job:progress', progress));
  orchestrator.on('projectStarted', (payload) => broadcast(getWindow(), 'job:projectStarted', payload));
  orchestrator.on('projectCompleted', (payload) => broadcast(getWindow(), 'job:projectCompleted', payload));
  orchestrator.on('projectFailed', (payload) => broadcast(getWindow(), 'job:projectFailed', payload));
  orchestrator.on('imageDownloaded', (payload) => broadcast(getWindow(), 'job:imageDownloaded', payload));
  config.on('changed', (nextConfig) => broadcast(getWindow(), 'config:changed', nextConfig));
}
