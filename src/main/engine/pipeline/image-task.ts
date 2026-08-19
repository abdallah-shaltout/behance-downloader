import * as fs from 'node:fs';
import * as path from 'node:path';

import type { Config } from '../../../shared/config.schema.js';
import type { ProjectData } from '../../../shared/types.js';
import { DownloadPool, toDownloadError, DownloadFailedError } from '../download-pool.js';
import { ExifWorkerPool } from './exif.pool.js';
import { generateFilePath } from './filename.js';

export type ImageTaskDeps = {
  downloadPool: DownloadPool;
  exifPool: ExifWorkerPool;
};

export type ImageTaskResult =
  | { ok: true; finalPath: string; skipped: boolean }
  | { ok: false; error: ReturnType<typeof toDownloadError> };

// One image, start to finish: download to a unique temp path, optionally
// write EXIF metadata (off the main thread), then atomically move into its
// final destination. skipExisting avoids the download entirely when a file
// of the same size already exists at the destination.
export async function runImageTask(
  deps: ImageTaskDeps,
  projectData: ProjectData,
  imageUrl: string,
  index: number,
  config: Config['download'],
  organize: Config['organize'],
  signal: AbortSignal,
  onRetry?: (attempt: number, maxAttempts: number) => void,
): Promise<ImageTaskResult> {
  const finalPath = generateFilePath(projectData, imageUrl, index, config.folder, organize);

  if (config.skipExisting && fs.existsSync(finalPath)) {
    return { ok: true, finalPath, skipped: true };
  }

  let tempPath: string;
  try {
    tempPath = await deps.downloadPool.downloadToTemp(imageUrl, config.folder, signal, onRetry);
  } catch (error) {
    const failed = error instanceof DownloadFailedError ? error : new DownloadFailedError('unknown', false, String(error));
    return { ok: false, error: toDownloadError(imageUrl, failed) };
  }

  if (organize.writeExif && /\.jpe?g$/i.test(tempPath)) {
    try {
      await deps.exifPool.write(tempPath, {
        site: 'Behance',
        id: projectData.projectId,
        title: projectData.projectTitle,
        owners: projectData.projectOwners,
        url: projectData.projectUrl,
        image: imageUrl,
      });
    } catch {
      // EXIF failure shouldn't fail the whole download — the image is still
      // valid without the metadata tag.
    }
  }

  fs.mkdirSync(path.dirname(finalPath), { recursive: true });

  // If the destination already exists but skipExisting is off (or the file
  // appeared between the check and now), keep both by suffixing rather than
  // silently overwriting or losing the new download.
  const target = fs.existsSync(finalPath) ? nextAvailablePath(finalPath) : finalPath;
  fs.renameSync(tempPath, target);

  return { ok: true, finalPath: target, skipped: false };
}

function nextAvailablePath(originalPath: string): string {
  const { dir, name, ext } = path.parse(originalPath);
  let n = 2;
  let candidate = path.join(dir, `${name}-${n}${ext}`);
  while (fs.existsSync(candidate)) {
    n += 1;
    candidate = path.join(dir, `${name}-${n}${ext}`);
  }
  return candidate;
}
