import { useJobStore } from '../../store/job.store.js';
import { api } from '../../lib/api.js';
import { Button } from '../../components/ui/Button.js';

export function ErrorsPanel() {
  const queue = useJobStore((s) => s.queue);
  const failed = [...queue.values()].filter((e) => e.state === 'failed' || e.state === 'retrying');

  async function retryAll() {
    await api.invoke('job:retryFailed');
  }

  if (failed.length === 0) {
    return (
      <p className="p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
        No failures yet.
      </p>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex justify-end">
        <Button variant="secondary" onClick={retryAll}>
          Retry all
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {failed.map((entry) => (
          <div key={entry.projectUrl} className="px-2 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <p className="truncate text-sm">{entry.projectUrl}</p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--hold)' }}>
              {entry.error?.message ?? 'Unknown error'}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
