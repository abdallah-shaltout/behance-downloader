import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import log from 'electron-log/main.js';

import type { Config } from '../../shared/config.schema.js';
import type { DownloadError, JobProgress, JobStatus, ProjectLink } from '../../shared/types.js';
import type { HistoryService } from '../services/history.service.js';
import { ScrapePool } from './scrape-pool.js';
import { DownloadPool } from './download-pool.js';
import { ExifWorkerPool, defaultExifWorkerScriptPath } from './pipeline/exif.pool.js';
import { runImageTask } from './pipeline/image-task.js';
import { TokenBucket } from './rate-limiter.js';
import { getProjectImagesFromParsedImages } from './pipeline/image-filter.js';
import { LockedProjectError } from './behance/project-scraper.js';
import { SelectorMissError } from './behance/selectors.js';
import { ensureSufficientDiskSpace, InsufficientDiskSpaceError } from './disk-space.js';
import { JobStateStore } from './job-state.js';

export type OrchestratorDeps = {
  getConfig: () => Config;
  getToken: () => string | null;
  history: HistoryService;
  mainDir: string; // directory of the compiled main bundle, for locating exif.worker.cjs
  jobStatePath: string; // where the in-flight job's URL list is persisted (task 3.2)
};

type FailedProject = { link: ProjectLink; message: string };

// Job lifecycle + cancellation, replacing the mutable appState singleton (A1)
// and the boolean-flag abort (A4). Ties together the scrape pool (browser-
// bound), download pool (network-bound), and EXIF worker pool into the
// two-stage pipeline from §4.1: grid URLs resolve to project links, project
// links resolve to project data + queued image downloads, independently
// back-pressured so scraping and downloading never block each other like
// they did in v3's single for..of loop.
export class Orchestrator extends EventEmitter {
  private status: JobStatus = 'idle';
  private abortController: AbortController | null = null;
  private paused = false;

  private scrapePool: ScrapePool | null = null;
  private downloadPool: DownloadPool | null = null;
  private exifPool: ExifWorkerPool | null = null;
  private rateLimiter: TokenBucket | null = null;

  private progress: JobProgress = idleProgress();
  private failedProjects: FailedProject[] = [];
  private readonly jobState: JobStateStore;

  constructor(private readonly deps: OrchestratorDeps) {
    super();
    this.jobState = new JobStateStore(deps.jobStatePath);
  }

  // Task 3.2: a URL list left over from a run that never reached teardown()
  // (crash, force-quit, power loss). The caller (main/index.ts, at startup)
  // decides whether to surface a "resume?" prompt; the orchestrator itself
  // makes no decision about whether to auto-resume.
  getUnfinishedJob(): string[] | null {
    return this.jobState.load()?.urls ?? null;
  }

  discardUnfinishedJob(): void {
    this.jobState.clear();
  }

  getProgress(): JobProgress {
    return this.progress;
  }

  async start(urls: string[]): Promise<void> {
    if (this.status === 'running') {
      throw new Error('A job is already running.');
    }

    this.failedProjects = [];
    this.abortController = new AbortController();
    this.paused = false;
    const signal = this.abortController.signal;
    this.jobState.save(urls);

    const config = this.deps.getConfig();
    fs.mkdirSync(config.download.folder, { recursive: true });

    this.progress = {
      status: 'running',
      projectsTotal: 0,
      projectsCompleted: 0,
      projectsSkipped: 0,
      projectsFailed: 0,
      statusMessage: 'Starting…',
    };
    this.emitProgress();

    try {
      await ensureSufficientDiskSpace(config.download.folder);
    } catch (error) {
      // Only a genuine "disk is full" result should block the job — any
      // other failure here (a broken disk-space check itself, a permissions
      // error probing the path) shouldn't prevent downloads from starting.
      // This precheck exists to fail fast on a real full-disk case, not to
      // become a second point of failure for the whole job.
      if (error instanceof InsufficientDiskSpaceError) {
        this.status = 'done';
        this.progress = { ...this.progress, status: 'done', statusMessage: error.message };
        this.emitProgress();
        return;
      }
      log.warn('Disk-space precheck failed unexpectedly; continuing without it.', error);
    }

    this.scrapePool = new ScrapePool({
      concurrentProjects: config.download.concurrentProjects,
      browser: config.browser,
      useApiWhenPossible: config.behance.useApiWhenPossible,
      downloadModulesAsGalleries: config.behance.modulesAsGalleries,
      authToken: this.deps.getToken(),
    });
    this.downloadPool = new DownloadPool({
      concurrentImages: config.download.concurrentImages,
      retryAttempts: config.download.retryAttempts,
      retryBackoffMs: config.download.retryBackoffMs,
      timeoutMs: config.download.timeoutMs,
    });
    this.exifPool = new ExifWorkerPool(defaultExifWorkerScriptPath(this.deps.mainDir));
    this.rateLimiter = new TokenBucket(10); // default 10 req/s, per §4.3

    try {
      await this.scrapePool.launch();
      await this.runJob(urls, config, signal);
      this.status = signal.aborted ? 'aborted' : 'done';
    } catch (error) {
      this.status = signal.aborted ? 'aborted' : 'done';
      this.progress = {
        ...this.progress,
        statusMessage: `Stopped: ${(error as Error).message}`,
      };
    } finally {
      await this.teardown();
      // Reaching here at all (crash or force-quit skip straight past this)
      // means the job ended through a normal code path — done, aborted, or a
      // caught error — so nothing is left to resume on next launch.
      this.jobState.clear();
      this.progress = { ...this.progress, status: this.status };
      this.emitProgress();
    }
  }

  private async runJob(urls: string[], config: Config, signal: AbortSignal): Promise<void> {
    const links = await this.resolveAllLinks(urls, config, signal);
    if (signal.aborted) return;

    const filteredLinks = config.behance.skipByHistory
      ? links.filter((link) => link.projectVariant !== 'gallery' || !this.deps.history.has(link.projectUrl))
      : links;

    this.progress = {
      ...this.progress,
      projectsTotal: links.length,
      projectsSkipped: links.length - filteredLinks.length,
    };
    this.emitProgress();

    for (const link of filteredLinks) {
      if (signal.aborted) break;
      await this.waitWhilePaused(signal);
      if (signal.aborted) break;

      await this.processProject(link, config, signal);
    }
  }

  private async resolveAllLinks(urls: string[], config: Config, signal: AbortSignal): Promise<ProjectLink[]> {
    const links: ProjectLink[] = [];

    for (const url of urls) {
      if (signal.aborted) break;

      if (url.includes('behance.net/gallery/')) {
        links.push({ projectVariant: 'gallery', projectUrl: normalizeUrl(url), projectImage: '' });
        continue;
      }

      try {
        const gridLinks = await this.scrapePool!.collectGridLinks(url, signal);
        for (const link of gridLinks) {
          links.push({ ...link, projectUrl: normalizeUrl(link.projectUrl) });
        }
      } catch (error) {
        this.progress = {
          ...this.progress,
          statusMessage:
            error instanceof SelectorMissError
              ? `Behance's page layout may have changed — could not read: ${url}`
              : `Could not load: ${url}`,
        };
        this.emitProgress();
      }
    }

    return links;
  }

  private async processProject(link: ProjectLink, config: Config, signal: AbortSignal): Promise<void> {
    // §6.5 copy standard: "Reading project 12 of 48", not a raw URL or
    // internal step name.
    const projectNumber = this.progress.projectsCompleted + this.progress.projectsFailed + 1;
    this.progress = {
      ...this.progress,
      statusMessage: `Reading project ${projectNumber} of ${this.progress.projectsTotal}`,
    };
    this.emitProgress();
    this.emit('projectStarted', { projectUrl: link.projectUrl, projectId: '' });

    try {
      await this.rateLimiter!.acquire();
      const projectData = await this.scrapePool!.fetchProject(link, signal);
      const images = getProjectImagesFromParsedImages(projectData.projectImages, {
        includeVideos: config.organize.downloadVideos,
      });

      let imageIndex = 0;
      for (const imageUrl of images) {
        if (signal.aborted) break;
        imageIndex += 1;

        await this.rateLimiter!.acquire();
        const result = await runImageTask(
          { downloadPool: this.downloadPool!, exifPool: this.exifPool! },
          { ...projectData, projectImages: images },
          imageUrl,
          imageIndex,
          config.download,
          config.organize,
          signal,
          (attempt, maxAttempts) => {
            // §6.5 copy standard: "Behance didn't respond. Retrying (2 of 3)."
            this.progress = {
              ...this.progress,
              statusMessage: `Behance didn't respond. Retrying (${attempt} of ${maxAttempts})`,
            };
            this.emitProgress();
          },
        );

        if (result.ok) {
          this.emit('imageDownloaded', {
            projectUrl: link.projectUrl,
            imageIndex,
            imageTotal: images.length,
            finalPath: result.finalPath,
          });
        } else {
          if (result.error.reason === 'rate-limited') {
            this.progress = { ...this.progress, statusMessage: 'Slowing down — Behance is rate-limiting' };
            this.emitProgress();
          }
          this.recordImageFailure(link, result.error);
        }
      }

      if (!signal.aborted) {
        this.progress = { ...this.progress, projectsCompleted: this.progress.projectsCompleted + 1 };
        if (link.projectVariant === 'gallery') {
          this.deps.history.add({
            url: link.projectUrl,
            projectId: projectData.projectId,
            title: projectData.projectTitle,
            owners: projectData.projectOwners,
            imageCount: images.length,
          });
        }
        this.emit('projectCompleted', {
          projectUrl: link.projectUrl,
          projectId: projectData.projectId,
          thumbnailPath: null,
        });
      }
    } catch (error) {
      this.progress = { ...this.progress, projectsFailed: this.progress.projectsFailed + 1 };
      this.failedProjects.push({ link, message: (error as Error).message });
      this.emit('projectFailed', {
        projectUrl: link.projectUrl,
        error: classifyProjectError(link.projectUrl, error as Error),
      });
    }

    this.emitProgress();
  }

  private recordImageFailure(link: ProjectLink, error: DownloadError): void {
    this.emit('projectFailed', { projectUrl: link.projectUrl, error });
  }

  private async waitWhilePaused(signal: AbortSignal): Promise<void> {
    while (this.paused && !signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  pause(): void {
    if (this.status !== 'running') return;
    this.paused = true;
    this.status = 'paused';
    this.progress = { ...this.progress, status: 'paused', statusMessage: 'Paused' };
    this.emitProgress();
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.paused = false;
    this.status = 'running';
    this.progress = { ...this.progress, status: 'running' };
    this.emitProgress();
  }

  stop(): void {
    this.paused = false;
    this.abortController?.abort();
  }

  async retryFailed(): Promise<void> {
    if (this.failedProjects.length === 0 || this.status === 'running') return;
    const urls = this.failedProjects.map((f) => f.link.projectUrl);
    await this.start(urls);
  }

  private async teardown(): Promise<void> {
    await this.scrapePool?.close().catch(() => {});
    await this.downloadPool?.closeAll().catch(() => {});
    await this.exifPool?.close().catch(() => {});
    this.scrapePool = null;
    this.downloadPool = null;
    this.exifPool = null;
    this.rateLimiter = null;
  }

  private emitProgress(): void {
    this.emit('progress', this.progress);
  }
}

function idleProgress(): JobProgress {
  return {
    status: 'idle',
    projectsTotal: 0,
    projectsCompleted: 0,
    projectsSkipped: 0,
    projectsFailed: 0,
    statusMessage: '',
  };
}

function normalizeUrl(url: string): string {
  const withDomain = url.includes('behance.net/') ? url : `https://www.behance.net${url}`;
  return withDomain.split('?')[0];
}

function classifyProjectError(projectUrl: string, error: Error): DownloadError {
  if (error instanceof LockedProjectError) {
    return {
      url: projectUrl,
      reason: 'locked',
      message: 'This project needs your Behance token. Add it in Settings.',
      retryable: false,
    };
  }
  return { url: projectUrl, reason: 'unknown', message: error.message, retryable: true };
}
