import * as fs from 'node:fs';
import * as path from 'node:path';

export type PersistedJobState = {
  urls: string[];
  startedAt: number;
};

// Task 3.2: persists the in-flight job's URL list to userData so an app
// crash or unexpected quit mid-run doesn't lose a 200-project job outright.
// This is deliberately minimal — it does not snapshot per-project progress,
// since that's already durable via HistoryService (completed galleries are
// recorded incrementally) and skipExisting (completed images are skipped on
// re-download). Resuming a crashed job is just: re-run the same URL list;
// history + skipExisting make the re-run cheap instead of a full redo.
export class JobStateStore {
  constructor(private readonly filePath: string) {}

  save(urls: string[]): void {
    const state: PersistedJobState = { urls, startedAt: Date.now() };
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state), 'utf-8');
    fs.renameSync(tempPath, this.filePath);
  }

  load(): PersistedJobState | null {
    if (!fs.existsSync(this.filePath)) return null;
    try {
      return JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
    } catch {
      return null;
    }
  }

  clear(): void {
    if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
  }
}
