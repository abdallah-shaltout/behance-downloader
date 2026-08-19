import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as http from 'node:http';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';

import { runImageTask } from './image-task.js';
import { DownloadPool } from '../download-pool.js';
import { ExifWorkerPool } from './exif.pool.js';
import type { ProjectData } from '../../../shared/types.js';
import type { Config } from '../../../shared/config.schema.js';

let server: http.Server;
let baseUrl: string;

beforeEach(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    res.end(Buffer.from('fake-jpeg-bytes'));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const project: ProjectData = {
  projectTitle: 'Test Project',
  projectOwners: 'Jane Doe',
  projectUrl: 'https://www.behance.net/gallery/1/x',
  projectId: '1',
  projectImages: [],
};

function downloadConfig(overrides: Partial<Config['download']> = {}, folder: string): Config['download'] {
  return {
    folder,
    concurrentProjects: 4,
    concurrentImages: 4,
    retryAttempts: 0,
    retryBackoffMs: 10,
    timeoutMs: 5000,
    skipExisting: true,
    preferOriginalSize: true,
    ...overrides,
  };
}

function organizeConfig(overrides: Partial<Config['organize']> = {}): Config['organize'] {
  return {
    template: '{owner}-{title}-{index}.{ext}',
    createSubfolders: false,
    writeExif: false, // avoid spinning real worker_threads in this test
    sanitize: 'latin',
    downloadVideos: true,
    ...overrides,
  };
}

// A no-op exif pool stand-in — the .cjs worker script only exists after a
// real electron-vite build, so tests use writeExif: false and never call this.
function fakeExifPool(): ExifWorkerPool {
  return new ExifWorkerPool('unused-in-these-tests.cjs');
}

describe('runImageTask', () => {
  it('downloads and moves the file into its final destination', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-image-task-'));
    const downloadPool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 10, timeoutMs: 5000 });

    const result = await runImageTask(
      { downloadPool, exifPool: fakeExifPool() },
      project,
      `${baseUrl}/img.jpg`,
      1,
      downloadConfig({}, dir),
      organizeConfig(),
      new AbortController().signal,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(fs.existsSync(result.finalPath)).toBe(true);
      expect(result.skipped).toBe(false);
      expect(fs.readFileSync(result.finalPath, 'utf-8')).toBe('fake-jpeg-bytes');
    }
    await downloadPool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('skips the download entirely when skipExisting is true and the file already exists', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-image-task-'));
    const downloadPool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 10, timeoutMs: 5000 });
    const cfg = downloadConfig({ skipExisting: true }, dir);
    const org = organizeConfig();

    // Pre-create the destination file matching what generateFilePath would produce.
    const expectedPath = path.join(dir, 'jane-doe-test-project-01.jpg');
    fs.writeFileSync(expectedPath, 'pre-existing-content');

    const result = await runImageTask(
      { downloadPool, exifPool: fakeExifPool() },
      project,
      `${baseUrl}/img.jpg`,
      1,
      cfg,
      org,
      new AbortController().signal,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.skipped).toBe(true);
      expect(fs.readFileSync(result.finalPath, 'utf-8')).toBe('pre-existing-content'); // untouched
    }
    await downloadPool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('suffixes the filename instead of overwriting when skipExisting is false and a collision occurs', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-image-task-'));
    const downloadPool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 10, timeoutMs: 5000 });
    const cfg = downloadConfig({ skipExisting: false }, dir);
    const org = organizeConfig();

    const expectedPath = path.join(dir, 'jane-doe-test-project-01.jpg');
    fs.writeFileSync(expectedPath, 'pre-existing-content');

    const result = await runImageTask(
      { downloadPool, exifPool: fakeExifPool() },
      project,
      `${baseUrl}/img.jpg`,
      1,
      cfg,
      org,
      new AbortController().signal,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.finalPath).not.toBe(expectedPath);
      expect(fs.readFileSync(expectedPath, 'utf-8')).toBe('pre-existing-content'); // original untouched
      expect(fs.readFileSync(result.finalPath, 'utf-8')).toBe('fake-jpeg-bytes'); // new file kept
    }
    await downloadPool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns a typed failure instead of throwing when the download fails (fixes P11)', async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    server = http.createServer((_req, res) => {
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-image-task-'));
    const downloadPool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 10, timeoutMs: 5000 });

    const result = await runImageTask(
      { downloadPool, exifPool: fakeExifPool() },
      project,
      `${baseUrl}/missing.jpg`,
      1,
      downloadConfig({}, dir),
      organizeConfig(),
      new AbortController().signal,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.reason).toBe('http-error');
      expect(result.error.retryable).toBe(false);
    }
    await downloadPool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
