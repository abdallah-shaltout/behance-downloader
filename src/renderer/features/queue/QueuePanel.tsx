import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useJobStore, type ProjectState } from '../../store/job.store.js';

const stateIcon: Record<ProjectState, string> = {
  pending: '·',
  active: '⟳',
  retrying: '⟳',
  done: '✓',
  failed: '✗',
};

const stateColor: Record<ProjectState, string> = {
  pending: 'var(--text-secondary)',
  active: 'var(--signal)',
  retrying: 'var(--hold)',
  done: 'var(--good)',
  failed: 'var(--danger)',
};

// A 5,000-project moodboard must not mount 5,000 DOM nodes (§6.6) — virtualized
// via @tanstack/react-virtual.
export function QueuePanel({
  scrollToUrl,
  onPreview,
}: {
  scrollToUrl: string | null;
  onPreview: (projectUrl: string) => void;
}) {
  const queue = useJobStore((s) => s.queue);
  const entries = [...queue.values()];
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 52,
    overscan: 8,
  });

  if (scrollToUrl) {
    const index = entries.findIndex((e) => e.projectUrl === scrollToUrl);
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'center' });
  }

  if (entries.length === 0) {
    return (
      <p className="p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
        No projects queued yet.
      </p>
    );
  }

  return (
    <div ref={parentRef} className="h-full overflow-y-auto" aria-label="Project queue">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((row) => {
          const entry = entries[row.index];
          const isDone = entry.state === 'done';
          return (
            <div
              key={entry.projectUrl}
              role={isDone ? 'button' : undefined}
              tabIndex={isDone ? 0 : undefined}
              onClick={isDone ? () => onPreview(entry.projectUrl) : undefined}
              onKeyDown={
                isDone
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') onPreview(entry.projectUrl);
                    }
                  : undefined
              }
              className={`absolute left-0 top-0 w-full px-3 py-2 ${isDone ? 'cursor-pointer hover:opacity-80' : ''}`}
              style={{
                height: row.size,
                transform: `translateY(${row.start}px)`,
                borderBottom: '1px solid var(--border)',
              }}
            >
              <div className="flex items-center gap-2 text-sm">
                <span aria-hidden style={{ color: stateColor[entry.state], fontFamily: 'var(--font-mono)' }}>
                  {stateIcon[entry.state]}
                </span>
                <span className="flex-1 truncate">{formatUrl(entry.projectUrl)}</span>
                {entry.imageTotal > 0 && (
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                    {entry.imageIndex}/{entry.imageTotal}
                  </span>
                )}
              </div>
              {entry.error && (
                <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--hold)' }}>
                  {entry.error.message}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatUrl(url: string): string {
  const parts = url.split('/').slice(3).join('/');
  return parts.length > 60 ? `${parts.slice(0, 57)}...` : parts;
}
