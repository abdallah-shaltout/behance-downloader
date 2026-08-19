import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';

import { HistoryService } from './history.service.js';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-history-test-'));
}

const dirs: string[] = [];
const services: HistoryService[] = [];
afterEach(() => {
  while (services.length) services.pop()!.close();
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function makeService(): HistoryService {
  const dir = tempDir();
  dirs.push(dir);
  const svc = new HistoryService(path.join(dir, 'history.db'));
  services.push(svc);
  return svc;
}

describe('HistoryService', () => {
  it('add + has round-trips a url', () => {
    const svc = makeService();
    expect(svc.has('https://www.behance.net/gallery/1/x')).toBe(false);

    svc.add({
      url: 'https://www.behance.net/gallery/1/x',
      projectId: '1',
      title: 'X',
      owners: 'Jane',
      imageCount: 5,
    });

    expect(svc.has('https://www.behance.net/gallery/1/x')).toBe(true);
  });

  it('list returns newest-first', () => {
    const svc = makeService();
    svc.add({ url: 'a', projectId: null, title: null, owners: null, imageCount: 0, downloadedAt: 1000 });
    svc.add({ url: 'b', projectId: null, title: null, owners: null, imageCount: 0, downloadedAt: 2000 });

    const list = svc.list();
    expect(list.map((r) => r.url)).toEqual(['b', 'a']);
  });

  it('search filters by url/title/owners substring', () => {
    const svc = makeService();
    svc.add({ url: 'https://x/1', projectId: null, title: 'Sunset Poster', owners: 'Alice', imageCount: 1 });
    svc.add({ url: 'https://x/2', projectId: null, title: 'Logo Set', owners: 'Bob', imageCount: 1 });

    expect(svc.list({ search: 'sunset' }).map((r) => r.url)).toEqual(['https://x/1']);
    expect(svc.list({ search: 'Bob' }).map((r) => r.url)).toEqual(['https://x/2']);
  });

  it('count matches list length for the same filter', () => {
    const svc = makeService();
    svc.add({ url: 'a', projectId: null, title: null, owners: null, imageCount: 0 });
    svc.add({ url: 'b', projectId: null, title: null, owners: null, imageCount: 0 });

    expect(svc.count()).toBe(2);
  });

  it('remove deletes a single entry', () => {
    const svc = makeService();
    svc.add({ url: 'a', projectId: null, title: null, owners: null, imageCount: 0 });
    svc.add({ url: 'b', projectId: null, title: null, owners: null, imageCount: 0 });

    svc.remove('a');

    expect(svc.has('a')).toBe(false);
    expect(svc.has('b')).toBe(true);
  });

  it('clear removes everything', () => {
    const svc = makeService();
    svc.add({ url: 'a', projectId: null, title: null, owners: null, imageCount: 0 });
    svc.clear();
    expect(svc.count()).toBe(0);
  });

  it('add() upserts: re-adding the same url updates fields instead of duplicating', () => {
    const svc = makeService();
    svc.add({ url: 'a', projectId: null, title: 'Old', owners: null, imageCount: 1 });
    svc.add({ url: 'a', projectId: null, title: 'New', owners: null, imageCount: 2 });

    expect(svc.count()).toBe(1);
    expect(svc.list()[0].title).toBe('New');
  });

  it('importFromTxt handles LF line endings', () => {
    const svc = makeService();
    const dir = tempDir();
    dirs.push(dir);
    const txtPath = path.join(dir, 'history.txt');
    fs.writeFileSync(txtPath, 'https://x/1\nhttps://x/2\nhttps://x/3', 'utf-8');

    const count = svc.importFromTxt(txtPath);

    expect(count).toBe(3);
    expect(svc.has('https://x/1')).toBe(true);
    expect(svc.has('https://x/2')).toBe(true);
    expect(svc.has('https://x/3')).toBe(true);
  });

  it('importFromTxt handles CRLF line endings without merging lines (fixes P8)', () => {
    const svc = makeService();
    const dir = tempDir();
    dirs.push(dir);
    const txtPath = path.join(dir, 'history.txt');
    fs.writeFileSync(txtPath, 'https://x/1\r\nhttps://x/2\r\nhttps://x/3', 'utf-8');

    const count = svc.importFromTxt(txtPath);

    expect(count).toBe(3);
    expect(svc.has('https://x/1')).toBe(true);
    expect(svc.has('https://x/2')).toBe(true);
    expect(svc.has('https://x/3')).toBe(true);
  });

  it('importFromTxt handles a CRLF file even when read on a Linux-style os.EOL (the actual P8 bug)', () => {
    // The v3 bug: readTextFileToArray split on os.EOL, so a CRLF-written file
    // read on a platform where os.EOL === '\n' produced one giant unsplit line.
    // This importer must not depend on os.EOL at all.
    const svc = makeService();
    const dir = tempDir();
    dirs.push(dir);
    const txtPath = path.join(dir, 'history.txt');
    fs.writeFileSync(txtPath, 'https://x/1\r\nhttps://x/2\r\nhttps://x/3\r\n', 'utf-8');

    svc.importFromTxt(txtPath);

    const all = svc.list();
    expect(all).toHaveLength(3);
    for (const entry of all) {
      expect(entry.url).not.toContain('\r');
      expect(entry.url).not.toContain('\n');
    }
  });

  it('importFromTxt does not duplicate urls already present', () => {
    const svc = makeService();
    svc.add({ url: 'https://x/1', projectId: null, title: 'existing', owners: null, imageCount: 1 });

    const dir = tempDir();
    dirs.push(dir);
    const txtPath = path.join(dir, 'history.txt');
    fs.writeFileSync(txtPath, 'https://x/1\nhttps://x/2', 'utf-8');

    svc.importFromTxt(txtPath);

    expect(svc.count()).toBe(2);
    expect(svc.list().find((r) => r.url === 'https://x/1')?.title).toBe('existing'); // not overwritten
  });

  it('importFromTxt returns 0 when the file does not exist', () => {
    const svc = makeService();
    expect(svc.importFromTxt('C:\\does\\not\\exist.txt')).toBe(0);
  });

  it('exportCsv writes a header and quotes fields containing commas', () => {
    const svc = makeService();
    svc.add({
      url: 'https://x/1',
      projectId: '1',
      title: 'Title, with comma',
      owners: 'Jane',
      imageCount: 3,
    });

    const dir = tempDir();
    dirs.push(dir);
    const csvPath = path.join(dir, 'out.csv');
    svc.exportCsv(csvPath);

    const content = fs.readFileSync(csvPath, 'utf-8');
    expect(content.startsWith('url,project_id,title,owners,image_count,downloaded_at')).toBe(true);
    expect(content).toContain('"Title, with comma"');
  });
});
