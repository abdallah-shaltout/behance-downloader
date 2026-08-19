import { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { api } from '../../lib/api.js';
import { Input } from '../../components/ui/Input.js';
import { Button } from '../../components/ui/Button.js';
import { useToast } from '../../components/ui/Toast.js';
import type { HistoryEntry } from '../../../shared/types.js';

export function HistoryPanel() {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [search, setSearch] = useState('');
  const parentRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  useEffect(() => {
    const handle = setTimeout(() => {
      api.invoke('history:list', { search: search || undefined, limit: 500 }).then(setEntries);
    }, 200);
    return () => clearTimeout(handle);
  }, [search]);

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 48,
    overscan: 10,
  });

  async function remove(url: string) {
    await api.invoke('history:remove', url);
    setEntries((prev) => prev.filter((e) => e.url !== url));
  }

  async function clearAll() {
    await api.invoke('history:clear');
    setEntries([]);
    toast.show('History cleared.');
  }

  async function exportCsv() {
    const destPath = await api.invoke('dialog:selectFolder');
    if (!destPath) return;
    await api.invoke('history:exportCsv', `${destPath}\\bedownloader-history.csv`);
    toast.show('Exported to bedownloader-history.csv');
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex gap-2">
        <Input
          placeholder="Search by title, owner, or URL…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1"
        />
        <Button variant="secondary" onClick={exportCsv}>
          Export CSV
        </Button>
        <Button variant="ghost" onClick={clearAll}>
          Clear
        </Button>
      </div>

      <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto">
        {entries.length === 0 ? (
          <p className="p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
            No download history yet.
          </p>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((row) => {
              const entry = entries[row.index];
              return (
                <div
                  key={entry.url}
                  className="absolute left-0 top-0 flex w-full items-center gap-2 px-2 py-2 text-sm"
                  style={{ height: row.size, transform: `translateY(${row.start}px)`, borderBottom: '1px solid var(--border)' }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{entry.title || entry.url}</p>
                    <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {entry.owners ?? '—'} · {entry.imageCount} img · {new Date(entry.downloadedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(entry.url)}
                    className="rounded px-2 py-1 text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Remove
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
