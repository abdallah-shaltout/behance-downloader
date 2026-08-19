import { create } from 'zustand';
import type { DownloadError, JobProgress } from '../../shared/types.js';

export type ProjectState = 'pending' | 'active' | 'done' | 'retrying' | 'failed';

export type QueueEntry = {
  projectUrl: string;
  projectId: string;
  state: ProjectState;
  imageIndex: number;
  imageTotal: number;
  error: DownloadError | null;
  downloadedPaths: string[];
};

type JobStore = {
  progress: JobProgress;
  queue: Map<string, QueueEntry>;
  setProgress: (progress: JobProgress) => void;
  resetQueue: () => void;
  onProjectStarted: (payload: { projectUrl: string; projectId: string }) => void;
  onProjectCompleted: (payload: { projectUrl: string; projectId: string }) => void;
  onProjectFailed: (payload: { projectUrl: string; error: DownloadError }) => void;
  onImageDownloaded: (payload: {
    projectUrl: string;
    imageIndex: number;
    imageTotal: number;
    finalPath: string;
  }) => void;
};

const initialProgress: JobProgress = {
  status: 'idle',
  projectsTotal: 0,
  projectsCompleted: 0,
  projectsSkipped: 0,
  projectsFailed: 0,
  statusMessage: '',
};

function upsert(queue: Map<string, QueueEntry>, url: string, patch: Partial<QueueEntry>): Map<string, QueueEntry> {
  const next = new Map(queue);
  const existing = next.get(url) ?? {
    projectUrl: url,
    projectId: '',
    state: 'pending' as ProjectState,
    imageIndex: 0,
    imageTotal: 0,
    error: null,
    downloadedPaths: [],
  };
  next.set(url, { ...existing, ...patch });
  return next;
}

export const useJobStore = create<JobStore>((set) => ({
  progress: initialProgress,
  queue: new Map(),

  setProgress: (progress) => set({ progress }),
  resetQueue: () => set({ queue: new Map() }),

  onProjectStarted: ({ projectUrl, projectId }) =>
    set((s) => ({ queue: upsert(s.queue, projectUrl, { projectId, state: 'active' }) })),

  onProjectCompleted: ({ projectUrl, projectId }) =>
    set((s) => ({ queue: upsert(s.queue, projectUrl, { projectId, state: 'done' }) })),

  onProjectFailed: ({ projectUrl, error }) =>
    set((s) => ({
      queue: upsert(s.queue, projectUrl, {
        state: error.retryable ? 'retrying' : 'failed',
        error,
      }),
    })),

  onImageDownloaded: ({ projectUrl, imageIndex, imageTotal, finalPath }) =>
    set((s) => {
      const existingPaths = s.queue.get(projectUrl)?.downloadedPaths ?? [];
      return {
        queue: upsert(s.queue, projectUrl, {
          imageIndex,
          imageTotal,
          downloadedPaths: [...existingPaths, finalPath],
        }),
      };
    }),
}));
