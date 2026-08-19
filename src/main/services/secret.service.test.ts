import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach, vi } from 'vitest';

// safeStorage isn't available outside a running Electron process; mock it with
// a reversible XOR "encryption" so the round-trip logic can be tested for real.
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(plain, 'utf-8').map((b) => b ^ 0xaa),
    decryptString: (buf: Buffer) => Buffer.from(buf.map((b) => b ^ 0xaa)).toString('utf-8'),
  },
}));

const { SecretService } = await import('./secret.service.js');

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-secret-test-'));
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('SecretService', () => {
  it('returns null when no secret file exists yet', () => {
    const dir = tempDir();
    dirs.push(dir);
    const svc = new SecretService(path.join(dir, 'auth.bin'));
    expect(svc.getToken()).toBeNull();
    expect(svc.hasToken()).toBe(false);
  });

  it('round-trips a token through encrypt/decrypt', () => {
    const dir = tempDir();
    dirs.push(dir);
    const svc = new SecretService(path.join(dir, 'auth.bin'));

    svc.setToken('REAUTH_SCOPE-super-secret-token');

    expect(svc.hasToken()).toBe(true);
    expect(svc.getToken()).toBe('REAUTH_SCOPE-super-secret-token');
  });

  it('never writes the raw token to disk in plaintext (fixes C7)', () => {
    const dir = tempDir();
    dirs.push(dir);
    const secretFilePath = path.join(dir, 'auth.bin');
    const svc = new SecretService(secretFilePath);

    svc.setToken('REAUTH_SCOPE-super-secret-token');

    const onDisk = fs.readFileSync(secretFilePath);
    expect(onDisk.toString('utf-8')).not.toContain('REAUTH_SCOPE-super-secret-token');
  });

  it('clearToken removes the file and getToken returns null again', () => {
    const dir = tempDir();
    dirs.push(dir);
    const svc = new SecretService(path.join(dir, 'auth.bin'));

    svc.setToken('a-token');
    svc.clearToken();

    expect(svc.hasToken()).toBe(false);
    expect(svc.getToken()).toBeNull();
  });

  it('leaves no leftover temp file after a successful write (atomic write)', () => {
    const dir = tempDir();
    dirs.push(dir);
    const svc = new SecretService(path.join(dir, 'auth.bin'));

    svc.setToken('a-token');

    const leftovers = fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });
});
