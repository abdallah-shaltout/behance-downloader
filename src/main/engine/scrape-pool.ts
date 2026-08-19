import { chromium, type BrowserContext, type Page } from 'playwright';
import PQueue from 'p-queue';

import type { Config } from '../../shared/config.schema.js';
import type { ProjectLink, ProjectData } from '../../shared/types.js';
import { resolveExecutablePath } from './browser-resolver.js';
import { fetchProjectData } from './behance/api-client.js';
import { scrapeProjectPage } from './behance/project-scraper.js';
import { mainPageUrl, authLocalStorageKey } from './behance/selectors.js';
import { scrollToLoadAll, collectProjectLinks } from './behance/grid-scraper.js';

export type ScrapePoolOptions = {
  concurrentProjects: number;
  browser: Config['browser'];
  useApiWhenPossible: boolean;
  downloadModulesAsGalleries: boolean;
  authToken: string | null;
};

// N Playwright pages on ONE shared BrowserContext (one Chrome process, shared
// cache and TLS session across pages) queued through p-queue at
// concurrency = config.download.concurrentProjects. Replaces v3's single
// page/single context serial-by-construction design (P1, P2).
export class ScrapePool {
  private context: BrowserContext | null = null;
  private queue: PQueue;
  private pagePool: Page[] = [];
  private availablePages: Page[] = [];

  constructor(private readonly options: ScrapePoolOptions) {
    this.queue = new PQueue({ concurrency: options.concurrentProjects });
  }

  async launch(): Promise<void> {
    const executablePath = resolveExecutablePath(this.options.browser);

    this.context = await chromium.launchPersistentContext('', {
      channel: executablePath ? undefined : 'chrome',
      executablePath,
      headless: this.options.browser.headless,
      args: ['--disable-gpu'],
      viewport: null,
      locale: 'en-US',
    });

    for (let i = 0; i < this.options.concurrentProjects; i++) {
      const page = await this.context.newPage();
      await this.prepPage(page);
      this.pagePool.push(page);
      this.availablePages.push(page);
    }

    if (this.options.authToken) {
      await this.authenticate(this.options.authToken);
    }
  }

  private async prepPage(page: Page): Promise<void> {
    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (['image', 'media', 'stylesheet', 'font'].includes(type)) {
        route.abort();
      } else {
        route.continue();
      }
    });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  }

  private async authenticate(token: string): Promise<void> {
    const page = this.pagePool[0];
    await page.goto(mainPageUrl, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
    await page
      .evaluate(
        ({ tokenKey, tokenValue }) => {
          try {
            localStorage.setItem(tokenKey, tokenValue);
          } catch {
            /* localStorage may be unavailable in some contexts; auth simply won't apply */
          }
        },
        { tokenKey: authLocalStorageKey, tokenValue: token },
      )
      .catch(() => {});
    // Replaces v3's unconditional wait(20000): poll briefly for the reload to
    // settle instead of always paying the full 20s regardless of need.
    await page.goto(mainPageUrl, { waitUntil: 'networkidle', timeout: 20_000 }).catch(() => {});
  }

  private async withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
    const page = this.availablePages.pop();
    if (!page) throw new Error('ScrapePool has no available pages — this indicates a concurrency bug.');
    try {
      return await fn(page);
    } finally {
      this.availablePages.push(page);
    }
  }

  // Resolves a moodboard/profile/likes URL into its constituent project links.
  async collectGridLinks(url: string, signal: AbortSignal): Promise<ProjectLink[]> {
    const result = await this.queue.add(() =>
      this.withPage(async (page) => {
        if (signal.aborted) throw new Error('Aborted');
        await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
        await scrollToLoadAll(page, this.options.browser.scrollStrategy);
        return collectProjectLinks(page, this.options.downloadModulesAsGalleries);
      }),
    );
    return result as ProjectLink[];
  }

  // Fetches full project data (title, owners, image URLs) for one gallery link.
  async fetchProject(link: ProjectLink, signal: AbortSignal): Promise<ProjectData> {
    const result = await this.queue.add(() =>
      this.withPage(async (page) => {
        if (signal.aborted) throw new Error('Aborted');
        if (this.options.useApiWhenPossible) {
          const apiResult = await fetchProjectData(page, link);
          return apiResult.data;
        }
        return scrapeProjectPage(page, link);
      }),
    );
    return result as ProjectData;
  }

  get pendingCount(): number {
    return this.queue.size + this.queue.pending;
  }

  async close(): Promise<void> {
    this.queue.clear();
    await this.queue.onIdle().catch(() => {});
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
    this.pagePool = [];
    this.availablePages = [];
  }
}
