import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect } from 'vitest';

import { ensureSufficientDiskSpace, InsufficientDiskSpaceError } from './disk-space.js';

describe('ensureSufficientDiskSpace', () => {
  it('resolves without throwing when the threshold is trivially small', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-disk-test-'));
    await expect(ensureSufficientDiskSpace(dir, 1)).resolves.toBeUndefined();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('throws InsufficientDiskSpaceError when the threshold is unreasonably high', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-disk-test-'));
    const impossiblyHigh = Number.MAX_SAFE_INTEGER;

    await expect(ensureSufficientDiskSpace(dir, impossiblyHigh)).rejects.toBeInstanceOf(
      InsufficientDiskSpaceError,
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('error message reports both free and required space in human-readable units', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-disk-test-'));
    try {
      await ensureSufficientDiskSpace(dir, Number.MAX_SAFE_INTEGER);
      expect.fail('expected ensureSufficientDiskSpace to throw');
    } catch (error) {
      expect((error as Error).message).toMatch(/available/);
      expect((error as Error).message).toMatch(/recommended/);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
