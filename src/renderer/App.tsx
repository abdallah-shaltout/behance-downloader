import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { useJobEvents } from './lib/use-job-events.js';
import { useJobStore } from './store/job.store.js';
import { Button } from './components/ui/Button.js';
import { Textarea } from './components/ui/Input.js';
import { Input } from './components/ui/Input.js';
import { SlideOver } from './components/ui/SlideOver.js';
import { useToast } from './components/ui/Toast.js';
import { FilmStrip } from './features/progress/FilmStrip.js';
import { ActivePanel } from './features/progress/ActivePanel.js';
import { QueuePanel } from './features/queue/QueuePanel.js';
import { SettingsPanel } from './features/settings/SettingsPanel.js';
import { HistoryPanel } from './features/history/HistoryPanel.js';
import { ErrorsPanel } from './features/errors/ErrorsPanel.js';
import { WelcomeOverlay } from './features/welcome/WelcomeOverlay.js';
import { PreviewGrid } from './features/preview/PreviewGrid.js';

type Screen = 'main' | 'settings' | 'history' | 'errors';

const emptyPaths: string[] = [];

function parseUrls(raw: string): { recognized: string[]; ignoredCount: number } {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const recognized = lines.filter((l) => l.includes('behance.net'));
  return { recognized, ignoredCount: lines.length - recognized.length };
}

export function App() {
  useJobEvents();
  const toast = useToast();

  const [urls, setUrls] = useState('');
  const [destination, setDestination] = useState('');
  const [screen, setScreen] = useState<Screen>('main');
  const [selectedProjectUrl, setSelectedProjectUrl] = useState<string | null>(null);
  const [resumeAvailable, setResumeAvailable] = useState<string[] | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [previewProjectUrl, setPreviewProjectUrl] = useState<string | null>(null);
  const previewPaths = useJobStore((s) =>
    previewProjectUrl ? (s.queue.get(previewProjectUrl)?.downloadedPaths ?? emptyPaths) : emptyPaths,
  );

  const progress = useJobStore((s) => s.progress);
  const resetQueue = useJobStore((s) => s.resetQueue);

  const isRunning = progress.status === 'running' || progress.status === 'paused';
  const isDone = progress.status === 'done' || progress.status === 'aborted';

  useEffect(() => {
    api.invoke('config:get').then((config) => {
      setDestination(config.download.folder);
      setShowOnboarding(!config.ui.hasSeenOnboarding);
    });
    api.invoke('job:getUnfinished').then(setResumeAvailable);
  }, []);

  const finishOnboarding = useCallback(async () => {
    setShowOnboarding(false);
    await api.invoke('config:set', { ui: { hasSeenOnboarding: true } });
  }, []);

  const startJob = useCallback(
    async (rawUrls: string) => {
      const { recognized, ignoredCount } = parseUrls(rawUrls);
      if (recognized.length === 0) {
        toast.show('No Behance URLs recognized in that input.', 'error');
        return;
      }
      if (ignoredCount > 0) {
        toast.show(`${recognized.length} URLs recognized, ${ignoredCount} ignored`);
      }
      resetQueue();
      await api.invoke('job:start', recognized);
    },
    [resetQueue, toast],
  );

  async function handlePrimaryClick() {
    if (progress.status === 'running') {
      await api.invoke('job:pause');
      return;
    }
    if (progress.status === 'paused') {
      await api.invoke('job:resume');
      return;
    }
    await startJob(urls);
  }

  const handleStop = useCallback(async () => {
    await api.invoke('job:stop');
  }, []);

  async function handleSelectFolder() {
    const folder = await api.invoke('dialog:selectFolder');
    if (!folder) return;
    setDestination(folder);
    await api.invoke('config:set', { download: { folder } });
  }

  async function handleResume() {
    if (!resumeAvailable) return;
    setResumeAvailable(null);
    resetQueue();
    await api.invoke('job:start', resumeAvailable);
  }

  async function handleDiscardResume() {
    await api.invoke('job:discardUnfinished');
    setResumeAvailable(null);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const text = e.dataTransfer.getData('text/plain');
    if (text) setUrls((prev) => (prev ? `${prev}\n${text}` : text));

    for (const file of e.dataTransfer.files) {
      if (file.name.endsWith('.txt')) {
        file.text().then((content) => setUrls((prev) => (prev ? `${prev}\n${content}` : content)));
      }
    }
  }

  useEffect(() => {
    function onKeydown(e: KeyboardEvent) {
      if (e.ctrlKey && e.key === 'Enter' && !isRunning) {
        void startJob(urls);
      } else if (e.key === 'Escape' && isRunning) {
        void handleStop();
      } else if (e.ctrlKey && e.key === ',') {
        e.preventDefault();
        setScreen('settings');
      } else if (e.ctrlKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setScreen('history');
      }
    }
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  }, [urls, isRunning, startJob, handleStop]);

  return (
    <div
      className="relative flex h-screen flex-col"
      style={{ background: 'var(--bg)', color: 'var(--text-primary)' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      {showOnboarding && (
        <WelcomeOverlay
          onSelectFolder={handleSelectFolder}
          onFinish={finishOnboarding}
          destination={destination}
        />
      )}
      <header
        className="flex items-center justify-between px-4 py-2"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <span
          className="text-sm font-bold uppercase tracking-wider"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          BeDownloader
        </span>
        <div className="flex items-center gap-3 text-sm" style={{ fontFamily: 'var(--font-mono)' }}>
          {progress.projectsTotal > 0 && (
            <span>
              {progress.projectsCompleted}/{progress.projectsTotal}
            </span>
          )}
          <nav className="flex gap-1">
            <IconButton label="Errors" onClick={() => setScreen('errors')} />
            <IconButton label="History" onClick={() => setScreen('history')} />
            <IconButton label="Settings" onClick={() => setScreen('settings')} />
          </nav>
        </div>
      </header>

      <FilmStrip onSelect={setSelectedProjectUrl} />

      {resumeAvailable && (
        <div
          className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
          style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border)' }}
        >
          <span>Found an unfinished job ({resumeAvailable.length} URLs) from last time.</span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={handleResume}>
              Resume
            </Button>
            <Button variant="ghost" onClick={handleDiscardResume}>
              Discard
            </Button>
          </div>
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-[280px_1fr]">
        <aside className="min-h-0 overflow-hidden" style={{ borderRight: '1px solid var(--border)' }}>
          <QueuePanel scrollToUrl={selectedProjectUrl} onPreview={setPreviewProjectUrl} />
        </aside>

        <section className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
          {!isRunning && !isDone && (
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Paste Behance URLs
                </span>
                <Textarea
                  value={urls}
                  onChange={(e) => setUrls(e.target.value)}
                  rows={6}
                  placeholder={
                    'One per line. Supported:\nhttps://www.behance.net/collection/123/Moodboard\nhttps://www.behance.net/gallery/123/Project\nhttps://www.behance.net/username\nhttps://www.behance.net/username/appreciated'
                  }
                />
              </label>

              <label className="flex items-center gap-2 text-sm">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Destination
                </span>
                <Input readOnly value={destination} className="flex-1" />
                <Button variant="secondary" onClick={handleSelectFolder}>
                  Select
                </Button>
              </label>
            </div>
          )}

          {isRunning && <ActivePanel />}

          {isDone && (
            <div
              className="flex flex-col gap-3 rounded p-4"
              style={{ background: 'var(--bg-panel)', border: '1px solid var(--border)' }}
            >
              <p className="text-sm font-semibold">{progress.statusMessage || 'Done.'}</p>
              <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--text-secondary)' }}>
                {progress.projectsCompleted} completed · {progress.projectsSkipped} skipped ·{' '}
                {progress.projectsFailed} failed
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => api.invoke('dialog:openPath', destination)}>
                  Open folder
                </Button>
                {progress.projectsFailed > 0 && (
                  <Button variant="secondary" onClick={() => api.invoke('job:retryFailed')}>
                    Retry failed
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => {
                    resetQueue();
                    setUrls('');
                  }}
                >
                  Start new job
                </Button>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="flex justify-end gap-2 p-4" style={{ borderTop: '1px solid var(--border)' }}>
        {isRunning && (
          <Button variant="ghost" onClick={handleStop}>
            Stop
          </Button>
        )}
        {!isDone && (
          <Button
            variant={progress.status === 'paused' ? 'hold' : 'primary'}
            aria-busy={progress.status === 'running'}
            onClick={handlePrimaryClick}
          >
            {progress.status === 'running' ? 'Pause' : progress.status === 'paused' ? 'Resume' : 'Download'}
          </Button>
        )}
      </footer>

      <SlideOver open={screen === 'settings'} onOpenChange={(o) => setScreen(o ? 'settings' : 'main')} title="Settings">
        <SettingsPanel
          onShowTutorial={() => {
            setScreen('main');
            setShowOnboarding(true);
          }}
        />
      </SlideOver>
      <SlideOver open={screen === 'history'} onOpenChange={(o) => setScreen(o ? 'history' : 'main')} title="History">
        <HistoryPanel />
      </SlideOver>
      <SlideOver open={screen === 'errors'} onOpenChange={(o) => setScreen(o ? 'errors' : 'main')} title="Errors">
        <ErrorsPanel />
      </SlideOver>
      <SlideOver
        open={previewProjectUrl !== null}
        onOpenChange={(o) => !o && setPreviewProjectUrl(null)}
        title="Preview"
      >
        <PreviewGrid paths={previewPaths} />
      </SlideOver>
    </div>
  );
}

function IconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded px-2 py-1 text-xs uppercase tracking-wide focus-visible:outline focus-visible:outline-2"
      style={{ color: 'var(--text-secondary)', outlineColor: 'var(--signal)' }}
    >
      {label}
    </button>
  );
}
