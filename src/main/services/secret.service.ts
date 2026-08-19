import * as fs from 'node:fs';
import * as path from 'node:path';
import { safeStorage } from 'electron';

// Behance auth token, encrypted at rest via OS-level safeStorage (DPAPI on
// Windows, user-scoped). Fixes C7: the token used to sit in plaintext in
// config.ini, a file the README told users to open by hand.
export class SecretService {
  constructor(private readonly secretFilePath: string) {}

  getToken(): string | null {
    if (!fs.existsSync(this.secretFilePath)) return null;
    if (!safeStorage.isEncryptionAvailable()) return null;

    const encrypted = fs.readFileSync(this.secretFilePath);
    try {
      return safeStorage.decryptString(encrypted);
    } catch {
      return null;
    }
  }

  setToken(token: string): void {
    fs.mkdirSync(path.dirname(this.secretFilePath), { recursive: true });
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS-level encryption is not available on this system.');
    }
    const encrypted = safeStorage.encryptString(token);
    const tempPath = `${this.secretFilePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, encrypted);
    fs.renameSync(tempPath, this.secretFilePath);
  }

  clearToken(): void {
    if (fs.existsSync(this.secretFilePath)) {
      fs.unlinkSync(this.secretFilePath);
    }
  }

  hasToken(): boolean {
    return fs.existsSync(this.secretFilePath);
  }
}
