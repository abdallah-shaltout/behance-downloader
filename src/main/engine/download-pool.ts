import * as fs from 'node:fs';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import { Pool, type Dispatcher } from 'undici';

import type { DownloadError, DownloadErrorReason } from '../../shared/types.js';

export class DownloadFailedError extends Error {
  constructor(public readonly reason: DownloadErrorReason, public readonly retryable: boolean, message: string) {
    super(message);
    this.name = 'DownloadFailedError';
  }
}

export type DownloadPoolOptions = {
  concurrentImages: number;
  retryAttempts: number;
  retryBackoffMs: number;
  timeoutMs: number;
};

// Replaces node-fetch (P9: no keep-alive, no HTTP/2, no retry, no timeout — a
// hung socket stalled the whole download queue forever). One undici Pool per
// origin gives connection reuse across every image from the same CDN host
// instead of a fresh TLS handshake per file.
export class DownloadPool {
  private pools = new Map<string, Pool>();

  constructor(private readonly options: DownloadPoolOptions) {}

  private getPool(origin: string): Pool {
    let pool = this.pools.get(origin);
    if (!pool) {
      pool = new Pool(origin, {
        connections: this.options.concurrentImages,
        keepAliveTimeout: 30_000,
        keepAliveMaxTimeout: 60_000,
      });
      this.pools.set(origin, pool);
    }
    return pool;
  }

  // Downloads to a unique temp path under `${destDir}/.tmp/` (fixes A5: v3's
  // fixed `temp-image.jpg` filename meant two concurrent downloads would
  // corrupt each other — the actual blocker for any parallelism at all).
  // Caller is responsible for moving the temp file to its final destination
  // once EXIF processing (if any) has completed. onRetry lets the caller
  // surface "Behance didn't respond. Retrying (2 of 3)." per §6.5's copy
  // standard instead of retries happening silently.
  async downloadToTemp(
    url: string,
    destDir: string,
    signal: AbortSignal,
    onRetry?: (attempt: number, maxAttempts: number) => void,
  ): Promise<string> {
    const tmpDir = path.join(destDir, '.tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const ext = (url.split('.').pop() || 'bin').split('?')[0];
    const tempPath = path.join(tmpDir, `${randomUUID()}.${ext}`);

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.options.retryAttempts; attempt++) {
      if (signal.aborted) throw new DownloadFailedError('unknown', false, 'Aborted');

      try {
        await this.attemptDownload(url, tempPath, signal);
        return tempPath;
      } catch (error) {
        lastError = error as Error;
        const failed = toDownloadFailedError(lastError);
        if (!failed.retryable || attempt === this.options.retryAttempts) {
          throw failed;
        }
        onRetry?.(attempt + 1, this.options.retryAttempts);
        await backoffWithJitter(this.options.retryBackoffMs, attempt, signal);
      }
    }

    throw toDownloadFailedError(lastError ?? new Error('Unknown download failure'));
  }

  private async attemptDownload(url: string, destPath: string, signal: AbortSignal): Promise<void> {
    const parsed = new URL(url);
    const pool = this.getPool(parsed.origin);

    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), this.options.timeoutMs);
    const combinedSignal = anySignal([signal, timeoutController.signal]);

    try {
      const response: Dispatcher.ResponseData = await pool.request({
        path: parsed.pathname + parsed.search,
        method: 'GET',
        signal: combinedSignal,
      });

      if (response.statusCode < 200 || response.statusCode >= 300) {
        // Drain (don't destroy) the body: destroying it mid-flight makes
        // undici reject its own internal read promise asynchronously,
        // outside this try/catch, which surfaces as an unhandled rejection
        // even though the DownloadFailedError below is thrown and handled
        // correctly. Consuming it to completion avoids that entirely.
        await response.body.dump();
        if (response.statusCode === 429) {
          throw new DownloadFailedError('rate-limited', true, `HTTP 429 for ${url}`);
        }
        throw new DownloadFailedError(
          'http-error',
          response.statusCode >= 500,
          `HTTP ${response.statusCode} for ${url}`,
        );
      }

      await pipeline(response.body, fs.createWriteStream(destPath));
    } catch (error) {
      fs.rmSync(destPath, { force: true });
      if (timeoutController.signal.aborted) {
        throw new DownloadFailedError('timeout', true, `Timed out downloading ${url}`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.pools.values()].map((p) => p.close()));
    this.pools.clear();
  }
}

function toDownloadFailedError(error: Error): DownloadFailedError {
  if (error instanceof DownloadFailedError) return error;
  return new DownloadFailedError('network-error', true, error.message);
}

function toDownloadError(url: string, error: DownloadFailedError): DownloadError {
  return { url, reason: error.reason, message: error.message, retryable: error.retryable };
}

async function backoffWithJitter(baseMs: number, attempt: number, signal: AbortSignal): Promise<void> {
  const delay = baseMs * 2 ** attempt * (0.5 + Math.random() * 0.5);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delay);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DownloadFailedError('unknown', false, 'Aborted'));
    });
  });
}

function anySignal(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort();
      break;
    }
    s.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

export { toDownloadError };
