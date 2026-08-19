import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as http from 'node:http';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';

import { DownloadPool, DownloadFailedError } from './download-pool.js';

let server: http.Server;
let baseUrl: string;
let requestCount = 0;
let behavior: (req: http.IncomingMessage, res: http.ServerResponse) => void = defaultOk;

function defaultOk(_req: http.IncomingMessage, res: http.ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'image/jpeg' });
  res.end(Buffer.from('fake-image-bytes'));
}

beforeEach(async () => {
  requestCount = 0;
  behavior = defaultOk;
  server = http.createServer((req, res) => {
    requestCount++;
    behavior(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-download-pool-test-'));
}

describe('DownloadPool', () => {
  it('downloads to a unique temp path under .tmp/', async () => {
    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 10, timeoutMs: 5000 });
    const dir = tempDir();

    const tempPath = await pool.downloadToTemp(`${baseUrl}/img.jpg`, dir, new AbortController().signal);

    expect(fs.existsSync(tempPath)).toBe(true);
    expect(path.dirname(tempPath)).toBe(path.join(dir, '.tmp'));
    expect(fs.readFileSync(tempPath, 'utf-8')).toBe('fake-image-bytes');
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('two concurrent downloads never collide on the same temp filename (fixes A5)', async () => {
    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 10, timeoutMs: 5000 });
    const dir = tempDir();

    const [a, b] = await Promise.all([
      pool.downloadToTemp(`${baseUrl}/a.jpg`, dir, new AbortController().signal),
      pool.downloadToTemp(`${baseUrl}/b.jpg`, dir, new AbortController().signal),
    ]);

    expect(a).not.toBe(b);
    expect(fs.existsSync(a)).toBe(true);
    expect(fs.existsSync(b)).toBe(true);
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('retries a 500 and eventually succeeds within retryAttempts', async () => {
    let attempts = 0;
    behavior = (_req, res) => {
      attempts++;
      if (attempts < 3) {
        res.writeHead(500);
        res.end('server error');
      } else {
        defaultOk(_req, res);
      }
    };

    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 3, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();

    const tempPath = await pool.downloadToTemp(`${baseUrl}/flaky.jpg`, dir, new AbortController().signal);

    expect(attempts).toBe(3);
    expect(fs.readFileSync(tempPath, 'utf-8')).toBe('fake-image-bytes');
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('calls onRetry with the current attempt number on each retry', async () => {
    let requestsSeen = 0;
    behavior = (_req, res) => {
      requestsSeen++;
      if (requestsSeen < 3) {
        res.writeHead(500);
        res.end('server error');
      } else {
        defaultOk(_req, res);
      }
    };

    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 3, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();
    const retries: Array<[number, number]> = [];

    await pool.downloadToTemp(`${baseUrl}/flaky2.jpg`, dir, new AbortController().signal, (attempt, max) =>
      retries.push([attempt, max]),
    );

    expect(retries).toEqual([
      [1, 3],
      [2, 3],
    ]);
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('does not retry a 404 (not retryable) and throws immediately', async () => {
    behavior = (_req, res) => {
      res.writeHead(404);
      res.end('not found');
    };

    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 3, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();

    await expect(
      pool.downloadToTemp(`${baseUrl}/missing.jpg`, dir, new AbortController().signal),
    ).rejects.toThrow(DownloadFailedError);
    expect(requestCount).toBe(1); // no retries burned on a non-retryable error
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('gives up after retryAttempts on persistent 500s and reports http-error', async () => {
    behavior = (_req, res) => {
      res.writeHead(500);
      res.end('server error');
    };

    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 2, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();

    await expect(
      pool.downloadToTemp(`${baseUrl}/always-fails.jpg`, dir, new AbortController().signal),
    ).rejects.toMatchObject({ reason: 'http-error', retryable: true });
    expect(requestCount).toBe(3); // 1 initial + 2 retries
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('classifies a 429 as rate-limited (retryable) rather than a generic http-error', async () => {
    behavior = (_req, res) => {
      res.writeHead(429);
      res.end('slow down');
    };

    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 1, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();

    await expect(
      pool.downloadToTemp(`${baseUrl}/limited.jpg`, dir, new AbortController().signal),
    ).rejects.toMatchObject({ reason: 'rate-limited', retryable: true });
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('propagates a typed failure instead of swallowing it (fixes P11)', async () => {
    behavior = (_req, res) => {
      res.writeHead(403);
      res.end('locked');
    };

    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();

    let caught: unknown;
    try {
      await pool.downloadToTemp(`${baseUrl}/locked.jpg`, dir, new AbortController().signal);
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(DownloadFailedError);
    expect((caught as DownloadFailedError).reason).toBe('http-error');
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('respects an already-aborted signal without making a request', async () => {
    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 3, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();
    const controller = new AbortController();
    controller.abort();

    await expect(pool.downloadToTemp(`${baseUrl}/x.jpg`, dir, controller.signal)).rejects.toThrow();
    expect(requestCount).toBe(0);
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('does not leave a partial file behind on failure', async () => {
    behavior = (_req, res) => {
      res.writeHead(500);
      res.end();
    };
    const pool = new DownloadPool({ concurrentImages: 4, retryAttempts: 0, retryBackoffMs: 5, timeoutMs: 5000 });
    const dir = tempDir();

    await expect(
      pool.downloadToTemp(`${baseUrl}/broken.jpg`, dir, new AbortController().signal),
    ).rejects.toThrow();

    const tmpDir = path.join(dir, '.tmp');
    const leftovers = fs.existsSync(tmpDir) ? fs.readdirSync(tmpDir) : [];
    expect(leftovers).toEqual([]);
    await pool.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
