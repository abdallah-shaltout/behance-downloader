export type ProjectVariant = 'gallery' | 'image';

export type ProjectLink = {
  projectVariant: ProjectVariant;
  projectUrl: string;
  projectImage: string;
};

export type ProjectData = {
  projectTitle: string;
  projectOwners: string;
  projectUrl: string;
  projectId: string;
  projectImages: string[];
};

export type DownloadErrorReason =
  | 'http-error'
  | 'timeout'
  | 'network-error'
  | 'locked'
  | 'rate-limited'
  | 'unknown';

export type DownloadError = {
  url: string;
  reason: DownloadErrorReason;
  message: string;
  retryable: boolean;
};

export type HistoryEntry = {
  url: string;
  projectId: string | null;
  title: string | null;
  owners: string | null;
  imageCount: number;
  downloadedAt: number;
};

export type JobStatus = 'idle' | 'running' | 'paused' | 'done' | 'aborted';

export type JobProgress = {
  status: JobStatus;
  projectsTotal: number;
  projectsCompleted: number;
  projectsSkipped: number;
  projectsFailed: number;
  statusMessage: string;
};
