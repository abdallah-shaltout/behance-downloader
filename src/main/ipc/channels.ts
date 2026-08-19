import type { Config } from '../../shared/config.schema.js';
import type { DownloadError, HistoryEntry, JobProgress } from '../../shared/types.js';

// Single source of truth for the typed IPC surface. Renderer calls these through
// window.api (preload/index.ts); main registers the matching handlers in ipc/handlers.ts.
// Adding a channel here is the only change needed to keep both sides in sync.

export type InvokeChannels = {
  'config:get': { args: []; result: Config };
  'config:set': { args: [partial: DeepPartial<Config>]; result: Config };
  'config:reset': { args: []; result: Config };

  'secret:getToken': { args: []; result: string | null };
  'secret:setToken': { args: [token: string]; result: void };
  'secret:clearToken': { args: []; result: void };

  'history:list': {
    args: [opts: { search?: string; limit?: number; offset?: number }];
    result: HistoryEntry[];
  };
  'history:count': { args: [opts: { search?: string }]; result: number };
  'history:clear': { args: []; result: void };
  'history:remove': { args: [url: string]; result: void };
  'history:exportCsv': { args: [destPath: string]; result: void };

  'job:start': { args: [urls: string[]]; result: void };
  'job:pause': { args: []; result: void };
  'job:resume': { args: []; result: void };
  'job:stop': { args: []; result: void };
  'job:retryFailed': { args: []; result: void };
  'job:getProgress': { args: []; result: JobProgress };
  'job:getUnfinished': { args: []; result: string[] | null };
  'job:discardUnfinished': { args: []; result: void };

  'dialog:selectFolder': { args: []; result: string | null };
  'dialog:openPath': { args: [path: string]; result: void };
  'dialog:showItemInFolder': { args: [path: string]; result: void };

  'media:readAsDataUrl': { args: [path: string]; result: string | null };

  'app:getVersion': { args: []; result: string };
};

export type EventChannels = {
  'job:progress': JobProgress;
  'job:projectStarted': { projectUrl: string; projectId: string };
  'job:projectCompleted': { projectUrl: string; projectId: string; thumbnailPath: string | null };
  'job:projectFailed': { projectUrl: string; error: DownloadError };
  'job:imageDownloaded': { projectUrl: string; imageIndex: number; imageTotal: number; finalPath: string };
  'config:changed': Config;
};

export type InvokeChannel = keyof InvokeChannels;
export type EventChannel = keyof EventChannels;

type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;
