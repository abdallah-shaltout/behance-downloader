import { useEffect } from 'react';
import { api } from './api.js';
import { useJobStore } from '../store/job.store.js';

// Wires every job:* event from main into the Zustand store. Call once near
// the app root; components read state via useJobStore selectors rather than
// subscribing to IPC directly.
export function useJobEvents() {
  const setProgress = useJobStore((s) => s.setProgress);
  const onProjectStarted = useJobStore((s) => s.onProjectStarted);
  const onProjectCompleted = useJobStore((s) => s.onProjectCompleted);
  const onProjectFailed = useJobStore((s) => s.onProjectFailed);
  const onImageDownloaded = useJobStore((s) => s.onImageDownloaded);

  useEffect(() => {
    const unsubs = [
      api.on('job:progress', setProgress),
      api.on('job:projectStarted', onProjectStarted),
      api.on('job:projectCompleted', onProjectCompleted),
      api.on('job:projectFailed', onProjectFailed),
      api.on('job:imageDownloaded', onImageDownloaded),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, [setProgress, onProjectStarted, onProjectCompleted, onProjectFailed, onImageDownloaded]);
}
