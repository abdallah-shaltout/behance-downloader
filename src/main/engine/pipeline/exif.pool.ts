import * as os from 'node:os';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';

import type { ExifPayload } from './exif.js';

type Task = {
  filePath: string;
  payload: ExifPayload;
  resolve: () => void;
  reject: (error: Error) => void;
};

type WorkerSlot = {
  worker: Worker;
  busy: boolean;
};

// Persistent worker_threads pool for EXIF writes (fixes P10: v3 did
// readFileSync -> toString('binary') -> piexif -> Buffer.from ->
// writeFileSync synchronously on whichever thread called it — the main/
// orchestrator thread for a large JPEG, blocking the event loop). Pool size
// caps at min(4, cpus-1) per §4.5 so EXIF work never starves the rest of the
// process on small machines. Workers are spawned once and reused across
// calls rather than per-file, since spawning a thread per JPEG would cost
// more than the write itself for a typical project's image count.
export class ExifWorkerPool {
  private readonly poolSize: number;
  private slots: WorkerSlot[] = [];
  private queue: Task[] = [];
  private closed = false;

  constructor(private readonly workerScriptPath: string) {
    this.poolSize = Math.max(1, Math.min(4, os.cpus().length - 1));
  }

  async write(filePath: string, payload: ExifPayload): Promise<void> {
    if (this.closed) throw new Error('ExifWorkerPool is closed.');
    return new Promise((resolve, reject) => {
      this.queue.push({ filePath, payload, resolve, reject });
      this.pump();
    });
  }

  private pump() {
    if (this.queue.length === 0) return;

    let slot = this.slots.find((s) => !s.busy);
    if (!slot && this.slots.length < this.poolSize) {
      slot = { worker: new Worker(this.workerScriptPath), busy: false };
      this.slots.push(slot);
    }
    if (!slot) return; // all busy, wait for one to free up

    const task = this.queue.shift()!;
    slot.busy = true;

    const onMessage = (msg: { ok: boolean; message?: string }) => {
      slot!.worker.off('message', onMessage);
      slot!.worker.off('error', onError);
      slot!.busy = false;
      if (msg.ok) task.resolve();
      else task.reject(new Error(msg.message ?? 'EXIF worker failed'));
      this.pump();
    };
    const onError = (error: Error) => {
      slot!.worker.off('message', onMessage);
      slot!.worker.off('error', onError);
      slot!.busy = false;
      task.reject(error);
      this.pump();
    };

    slot.worker.once('message', onMessage);
    slot.worker.once('error', onError);
    slot.worker.postMessage({ filePath: task.filePath, payload: task.payload });
  }

  getPoolSize(): number {
    return this.poolSize;
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
    this.slots = [];
  }
}

export function defaultExifWorkerScriptPath(mainDir: string): string {
  return path.join(mainDir, 'exif.worker.cjs');
}
