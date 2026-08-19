import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Lightbox } from './Lightbox.js';

const videoExtensions = new Set(['.mp4', '.webm', '.mov']);

function extOf(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot === -1 ? '' : filePath.slice(dot).toLowerCase();
}

// Thumbnail grid for one project's completed downloads. Paths come straight
// from job.store.ts's per-entry downloadedPaths (populated from
// job:imageDownloaded's finalPath) — nothing is re-scanned from disk, so the
// grid only ever shows what this run actually downloaded. See
// plans/ui-ux-polish-and-video-support.md §3.3.
export function PreviewGrid({ paths }: { paths: string[] }) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (paths.length === 0) {
    return (
      <p className="p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
        No files downloaded for this project yet.
      </p>
    );
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-2 p-3">
        {paths.map((filePath, index) => (
          <Thumbnail key={filePath} filePath={filePath} onClick={() => setLightboxIndex(index)} />
        ))}
      </div>
      {lightboxIndex !== null && (
        <Lightbox
          paths={paths}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </>
  );
}

function Thumbnail({ filePath, onClick }: { filePath: string; onClick: () => void }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const isVideo = videoExtensions.has(extOf(filePath));
  const filename = filePath.split(/[\\/]/).pop() ?? filePath;

  useEffect(() => {
    if (isVideo) return;
    let cancelled = false;
    api.invoke('media:readAsDataUrl', filePath).then((url) => {
      if (!cancelled) setDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [filePath, isVideo]);

  return (
    <button
      type="button"
      onClick={onClick}
      title={filename}
      className="group relative aspect-square overflow-hidden rounded border-0 p-0 transition-transform duration-150 ease-out hover:scale-[1.03] hover:shadow-lg active:scale-95"
      style={{ background: 'var(--bg-card)' }}
    >
      {isVideo ? (
        <div className="flex h-full w-full items-center justify-center text-2xl" aria-hidden>
          ▶
        </div>
      ) : dataUrl ? (
        <img src={dataUrl} alt={filename} className="h-full w-full object-cover" />
      ) : (
        <div className="h-full w-full animate-pulse" style={{ background: 'var(--border)' }} aria-hidden />
      )}
      <span
        className="absolute inset-x-0 bottom-0 truncate px-1.5 py-1 text-left text-[10px] opacity-0 transition-opacity group-hover:opacity-100"
        style={{ background: 'rgba(0,0,0,0.65)', color: '#fff', fontFamily: 'var(--font-mono)' }}
      >
        {filename}
      </span>
    </button>
  );
}
