import { contextBridge, ipcRenderer } from 'electron';
import type { InvokeChannels, EventChannels } from '../main/ipc/channels.js';

// The only surface the renderer ever sees. No Node, no `electron` module,
// no arbitrary ipcRenderer access — fixes S1/S2 (nodeIntegration: true,
// no contextBridge in v3).
const api = {
  invoke<K extends keyof InvokeChannels>(
    channel: K,
    ...args: InvokeChannels[K]['args']
  ): Promise<InvokeChannels[K]['result']> {
    return ipcRenderer.invoke(channel, ...args);
  },

  on<K extends keyof EventChannels>(channel: K, listener: (payload: EventChannels[K]) => void) {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: EventChannels[K]) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
};

export type Api = typeof api;

contextBridge.exposeInMainWorld('api', api);
