import { useJobStore, type ProjectState } from '../../store/job.store.js';

const stateColor: Record<ProjectState, string> = {
  pending: 'transparent',
  active: 'var(--signal)',
  retrying: 'var(--hold)',
  done: 'var(--good)',
  failed: 'var(--danger)',
};

// §6.1's signature element: a horizontal strip of sprocket-holed frames, one
// per project, filling in as the job progresses. Doubles as a progress bar,
// an overview, and a navigation control — clicking a frame scrolls the queue
// panel to that project.
export function FilmStrip({ onSelect }: { onSelect: (projectUrl: string) => void }) {
  const queue = useJobStore((s) => s.queue);
  const entries = [...queue.values()];

  if (entries.length === 0) {
    return <div className="h-8" style={{ background: 'var(--bg-panel)' }} aria-hidden />;
  }

  return (
    <div
      className="flex h-8 items-stretch gap-px overflow-x-auto"
      style={{ background: 'var(--ink-900)' }}
      role="progressbar"
      aria-label="Download progress by project"
      aria-valuenow={entries.filter((e) => e.state === 'done').length}
      aria-valuemax={entries.length}
    >
      {entries.map((entry) => (
        <button
          key={entry.projectUrl}
          type="button"
          onClick={() => onSelect(entry.projectUrl)}
          title={entry.projectUrl}
          className={`relative min-w-[6px] flex-1 cursor-pointer border-0 p-0 transition-[background-color,opacity] duration-200 ease-out hover:opacity-80 ${
            entry.state === 'active' ? 'film-frame-active' : ''
          }`}
          style={{
            background: entry.state === 'pending' ? 'var(--ink-800)' : stateColor[entry.state],
          }}
        />
      ))}
    </div>
  );
}
