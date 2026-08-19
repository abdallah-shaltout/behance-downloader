import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { api } from '../../lib/api.js';
import { Button } from '../../components/ui/Button.js';

const videoExtensions = new Set(['.mp4', '.webm', '.mov']);

function extOf(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot === -1 ? '' : filePath.slice(dot).toLowerCase();
}

// Full-resolution viewer for a project's downloaded files. Esc/click-outside
// close via Dialog's built-in behavior; arrow keys step through `paths`.
// Videos aren't decoded inline (no data-URL for large files) — reveal/open
// via the shell instead. See plans/ui-ux-polish-and-video-support.md §3.3.
export function Lightbox({
  paths,
  index,
  onIndexChange,
  onClose,
}: {
  paths: string[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const filePath = paths[index];
  const isVideo = videoExtensions.has(extOf(filePath));
  const filename = filePath.split(/[\\/]/).pop() ?? filePath;
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (isVideo) {
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    api.invoke('media:readAsDataUrl', filePath).then((url) => {
      if (!cancelled) setDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [filePath, isVideo]);

  useEffect(() => {
    function onKeydown(e: KeyboardEvent) {
      if (e.key === 'ArrowRight') onIndexChange(Math.min(index + 1, paths.length - 1));
      else if (e.key === 'ArrowLeft') onIndexChange(Math.max(index - 1, 0));
    }
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  }, [index, paths.length, onIndexChange]);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/80" />
        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 p-6 outline-none"
          aria-describedby={undefined}
        >
          <Dialog.Title className="sr-only">{filename}</Dialog.Title>

          <div className="flex max-h-[80vh] max-w-[90vw] items-center justify-center">
            {isVideo ? (
              <div className="flex flex-col items-center gap-3 p-8 text-center" style={{ color: '#fff' }}>
                <span className="text-4xl" aria-hidden>
                  ▶
                </span>
                <span className="text-sm">{filename}</span>
                <Button variant="primary" onClick={() => api.invoke('dialog:openPath', filePath)}>
                  Open video
                </Button>
              </div>
            ) : dataUrl ? (
              <img src={dataUrl} alt={filename} className="max-h-[80vh] max-w-[90vw] rounded object-contain" />
            ) : (
              <div className="h-64 w-64 animate-pulse rounded" style={{ background: 'var(--bg-card)' }} aria-hidden />
            )}
          </div>

          <div className="flex items-center gap-3 text-sm" style={{ color: '#fff' }}>
            <Button variant="ghost" onClick={() => onIndexChange(Math.max(index - 1, 0))} disabled={index === 0}>
              ← Prev
            </Button>
            <span style={{ fontFamily: 'var(--font-mono)' }}>
              {index + 1} / {paths.length}
            </span>
            <Button
              variant="ghost"
              onClick={() => onIndexChange(Math.min(index + 1, paths.length - 1))}
              disabled={index === paths.length - 1}
            >
              Next →
            </Button>
            <Button variant="secondary" onClick={() => api.invoke('dialog:showItemInFolder', filePath)}>
              Reveal in folder
            </Button>
            <Dialog.Close asChild>
              <Button variant="secondary">Close</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
