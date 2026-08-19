import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import type BetterSqlite3 from 'better-sqlite3';

import type { HistoryEntry } from '../../shared/types.js';

// better-sqlite3 is a native (.node) addon. Electron's main-process ESM loader
// cannot `import` it directly — Node's cjs/esm interop throws
// "Cannot read properties of undefined (reading 'exports')" for native addons
// specifically, even outside asar. Loading it via createRequire sidesteps the
// ESM translator entirely, which is the documented workaround for native
// modules under `"type": "module"`.
const require = createRequire(import.meta.url);
const Database: typeof BetterSqlite3 = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  url           TEXT PRIMARY KEY,
  project_id    TEXT,
  title         TEXT,
  owners        TEXT,
  image_count   INTEGER,
  downloaded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_downloaded_at ON projects(downloaded_at);
`;

// Replaces settings/history.txt (fixes P7: whole-file read+scan+rewrite per
// project, and P8: os.EOL-based line splitting corrupting cross-platform files).
// SQLite gives O(log n) lookup/insert and a real query surface for the History
// screen (search, filter, export) instead of a flat newline-delimited list.
export class HistoryService {
  private db: BetterSqlite3.Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
  }

  has(url: string): boolean {
    const row = this.db.prepare('SELECT 1 FROM projects WHERE url = ?').get(url);
    return row !== undefined;
  }

  add(entry: Omit<HistoryEntry, 'downloadedAt'> & { downloadedAt?: number }): void {
    this.db
      .prepare(
        `INSERT INTO projects (url, project_id, title, owners, image_count, downloaded_at)
         VALUES (@url, @projectId, @title, @owners, @imageCount, @downloadedAt)
         ON CONFLICT(url) DO UPDATE SET
           project_id = excluded.project_id,
           title = excluded.title,
           owners = excluded.owners,
           image_count = excluded.image_count,
           downloaded_at = excluded.downloaded_at`,
      )
      .run({
        url: entry.url,
        projectId: entry.projectId,
        title: entry.title,
        owners: entry.owners,
        imageCount: entry.imageCount,
        downloadedAt: entry.downloadedAt ?? Date.now(),
      });
  }

  list(opts: { search?: string; limit?: number; offset?: number } = {}): HistoryEntry[] {
    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;

    const rows = opts.search
      ? this.db
          .prepare(
            `SELECT * FROM projects
             WHERE url LIKE @q OR title LIKE @q OR owners LIKE @q
             ORDER BY downloaded_at DESC LIMIT @limit OFFSET @offset`,
          )
          .all({ q: `%${opts.search}%`, limit, offset })
      : this.db
          .prepare('SELECT * FROM projects ORDER BY downloaded_at DESC LIMIT @limit OFFSET @offset')
          .all({ limit, offset });

    return (rows as RawRow[]).map(rowToEntry);
  }

  count(opts: { search?: string } = {}): number {
    const row = opts.search
      ? (this.db
          .prepare(
            `SELECT COUNT(*) as c FROM projects WHERE url LIKE @q OR title LIKE @q OR owners LIKE @q`,
          )
          .get({ q: `%${opts.search}%` }) as { c: number })
      : (this.db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number });
    return row.c;
  }

  remove(url: string): void {
    this.db.prepare('DELETE FROM projects WHERE url = ?').run(url);
  }

  clear(): void {
    this.db.prepare('DELETE FROM projects').run();
  }

  // One-time import from the v3 history.txt. Rows already present (matched by
  // url) are left alone; new rows get downloadedAt = now since the txt format
  // never recorded a timestamp.
  importFromTxt(txtPath: string): number {
    if (!fs.existsSync(txtPath)) return 0;

    const lines = fs
      .readFileSync(txtPath, 'utf-8')
      .split(/\r\n|\r|\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO projects (url, project_id, title, owners, image_count, downloaded_at)
       VALUES (?, NULL, NULL, NULL, NULL, ?)`,
    );

    const now = Date.now();
    const insertMany = this.db.transaction((urls: string[]) => {
      for (const url of urls) insert.run(url, now);
    });
    insertMany(lines);

    return lines.length;
  }

  exportCsv(destPath: string): void {
    const rows = this.db.prepare('SELECT * FROM projects ORDER BY downloaded_at DESC').all() as RawRow[];
    const header = 'url,project_id,title,owners,image_count,downloaded_at\n';
    const body = rows
      .map((r) =>
        [r.url, r.project_id, r.title, r.owners, r.image_count, r.downloaded_at]
          .map(csvCell)
          .join(','),
      )
      .join('\n');
    fs.writeFileSync(destPath, header + body, 'utf-8');
  }

  close(): void {
    this.db.close();
  }
}

type RawRow = {
  url: string;
  project_id: string | null;
  title: string | null;
  owners: string | null;
  image_count: number | null;
  downloaded_at: number;
};

function rowToEntry(row: RawRow): HistoryEntry {
  return {
    url: row.url,
    projectId: row.project_id,
    title: row.title,
    owners: row.owners,
    imageCount: row.image_count ?? 0,
    downloadedAt: row.downloaded_at,
  };
}

function csvCell(value: string | number | null): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
