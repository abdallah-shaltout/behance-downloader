import { useEffect, useRef, useState } from 'react';
import { useJobStore } from '../../store/job.store.js';

// Throughput/ETA are derived client-side from progress deltas rather than
// reported by the engine (which doesn't currently track bytes/sec — only
// project/image counts). Showing a fabricated MB/s would be worse than not
// showing one; images/sec and a completed-count-based ETA are honest given
// what data actually exists.
export function ActivePanel() {
  const progress = useJobStore((s) => s.progress);
  const queue = useJobStore((s) => s.queue);
  const [imagesPerSec, setImagesPerSec] = useState(0);

  const lastSampleRef = useRef({ completed: 0, timestamp: Date.now() });

  useEffect(() => {
    const now = Date.now();
    const elapsedSec = (now - lastSampleRef.current.timestamp) / 1000;
    if (elapsedSec > 1) {
      const delta = progress.projectsCompleted - lastSampleRef.current.completed;
      setImagesPerSec(elapsedSec > 0 ? delta / elapsedSec : 0);
      lastSampleRef.current = { completed: progress.projectsCompleted, timestamp: now };
    }
  }, [progress.projectsCompleted]);

  const activeEntries = [...queue.values()].filter((e) => e.state === 'active');
  const activeCount = activeEntries.length;
  const remaining = progress.projectsTotal - progress.projectsCompleted - progress.projectsSkipped;
  const eta =
    imagesPerSec > 0 && remaining > 0 ? formatDuration((remaining / imagesPerSec) * 1000) : null;

  const overallPercent =
    progress.projectsTotal > 0
      ? Math.round(((progress.projectsCompleted + progress.projectsSkipped) / progress.projectsTotal) * 100)
      : 0;

  // Roll up per-image progress for whichever active project has a known
  // total, so long single-project downloads still show visible movement.
  const activeImageProgress = activeEntries.find((e) => e.imageTotal > 0);

  return (
    <div className="flex flex-col gap-2 text-sm" style={{ fontFamily: 'var(--font-mono)' }}>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full"
        style={{ background: 'var(--bg-card)' }}
        role="progressbar"
        aria-label="Overall progress"
        aria-valuenow={overallPercent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{ width: `${overallPercent}%`, background: 'var(--signal)' }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <span>{progress.projectsCompleted}/{progress.projectsTotal} projects</span>
        <span className="flex items-center gap-1.5">
          {activeCount > 0 && (
            <span
              className="spinner inline-block h-3 w-3 rounded-full"
              style={{ border: '2px solid var(--border)', borderTopColor: 'var(--signal)' }}
              aria-hidden
            />
          )}
          {activeCount} active
        </span>
        {activeImageProgress && (
          <span>
            downloading image {activeImageProgress.imageIndex} of {activeImageProgress.imageTotal}
          </span>
        )}
        {eta && <span>ETA {eta}</span>}
      </div>

      {progress.statusMessage && (
        <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-body)' }}>
          {progress.statusMessage}
        </span>
      )}
    </div>
  );
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}
