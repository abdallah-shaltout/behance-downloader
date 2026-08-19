import * as checkDiskSpaceModule from 'check-disk-space';

// check-disk-space's CJS build exports the function as `exports.default`,
// not as `module.exports` itself. The primary fix is in electron.vite.config.ts
// (this package is excluded from externalizeDepsPlugin so Rollup bundles and
// transpiles it directly instead of leaving a raw require() for the bundler's
// interop to mishandle) — this defensive unwrap is a second layer in case
// that config setting ever regresses, since it's a one-line guard either way.
const checkDiskSpace = (
  'default' in checkDiskSpaceModule ? checkDiskSpaceModule.default : checkDiskSpaceModule
) as typeof import('check-disk-space').default;

export class InsufficientDiskSpaceError extends Error {
  constructor(
    public readonly freeBytes: number,
    public readonly requiredBytes: number,
  ) {
    super(
      `Not enough free disk space: ${formatBytes(freeBytes)} available, ` +
        `at least ${formatBytes(requiredBytes)} recommended before starting a large job.`,
    );
    this.name = 'InsufficientDiskSpaceError';
  }
}

// Task 3.4: precheck before a large job so a run doesn't die 90% through
// with a full disk. Threshold is deliberately conservative (a flat minimum,
// not a per-project estimate) since project image counts aren't known until
// scraping happens — the goal is catching the "disk is basically full"
// case, not precise capacity planning.
const MIN_FREE_BYTES = 500 * 1024 * 1024; // 500 MB

export async function ensureSufficientDiskSpace(
  downloadFolder: string,
  minFreeBytes: number = MIN_FREE_BYTES,
): Promise<void> {
  const { free } = await checkDiskSpace(downloadFolder);
  if (free < minFreeBytes) {
    throw new InsufficientDiskSpaceError(free, minFreeBytes);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
