// Thin typed wrapper over window.api (exposed by preload/index.ts). The type
// itself is duplicated (not imported) from main/ipc/channels.ts because main
// and renderer are separate Vite build targets and the renderer bundle must
// never pull in main-process-only code (electron, better-sqlite3, etc).
import type { InvokeChannels, EventChannels } from '../../main/ipc/channels.js';

declare global {
  interface Window {
    api: {
      invoke<K extends keyof InvokeChannels>(
        channel: K,
        ...args: InvokeChannels[K]['args']
      ): Promise<InvokeChannels[K]['result']>;
      on<K extends keyof EventChannels>(
        channel: K,
        listener: (payload: EventChannels[K]) => void,
      ): () => void;
    };
  }
}

export const api = window.api;
