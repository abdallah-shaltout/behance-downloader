import type { Page } from 'playwright';

import type { ProjectData, ProjectLink } from '../../../shared/types.js';
import { scrapeProjectPage, LockedProjectError } from './project-scraper.js';

export class ApiShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiShapeError';
  }
}

// §4.2 research spike: Behance embeds page state as a JSON blob in a script
// tag (commonly `window.__INITIAL_STATE__` or `window.__P__` depending on
// which frontend build served the page). This function tries to read and
// parse that blob; ANY shape mismatch — different key names, a fully absent
// global, a schema Behance has changed since this was written — throws
// ApiShapeError and the caller falls back to the DOM scraper. This is
// intentionally conservative: silently returning wrong/partial data would be
// worse than falling back, since a wrong project title or missed image is a
// much quieter failure than a thrown error.
async function tryReadInitialState(page: Page): Promise<unknown> {
  const raw = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return w.__INITIAL_STATE__ ?? w.__P__ ?? null;
  });

  if (raw === null || raw === undefined) {
    throw new ApiShapeError('No __INITIAL_STATE__ or __P__ global found on the page.');
  }
  return raw;
}

export function extractProjectDataFromState(state: unknown, link: ProjectLink): ProjectData {
  if (typeof state !== 'object' || state === null) {
    throw new ApiShapeError('Page state is not an object.');
  }

  // Behance's known shape nests project data under project.project.fields
  // (or project.byId[id] in some builds). Both are attempted; anything else
  // throws so the caller falls back rather than shipping a guess.
  const anyState = state as Record<string, unknown>;
  const project =
    (anyState.project as Record<string, unknown> | undefined)?.project ??
    (anyState.project as Record<string, unknown> | undefined)?.byId;

  if (!project || typeof project !== 'object') {
    throw new ApiShapeError('Could not locate a project object in page state.');
  }

  const fields = (project as Record<string, unknown>).fields as Record<string, unknown> | undefined;
  if (!fields) {
    throw new ApiShapeError('Project object has no "fields" — unexpected shape.');
  }

  const id = String(fields.id ?? link.projectUrl.split('/')[4] ?? '');
  const title = typeof fields.name === 'string' ? fields.name : '';
  const owners = Array.isArray(fields.owners)
    ? fields.owners.map((o: unknown) => (o as Record<string, unknown>)?.displayName ?? '').join(', ')
    : '';
  const modules = Array.isArray(fields.modules) ? fields.modules : [];

  const images: string[] = [];
  for (const module of modules) {
    const m = module as Record<string, unknown>;
    const sizes = m.sizes as Record<string, string> | undefined;
    const src = sizes?.original ?? sizes?.max_1920 ?? sizes?.source;
    if (typeof src === 'string') images.push(src);

    // Video modules don't carry `sizes` — Behance's known shapes put the
    // playable asset at `src`/`url` directly or under a `renditions`/`components`
    // list. Anything not matching one of these is skipped, same as an
    // unrecognized image module today. See §3.5 of the video-support plan.
    if (typeof m.src === 'string' && /\.(mp4|webm|mov)$/i.test(m.src)) {
      images.push(m.src);
    } else if (typeof m.url === 'string' && /\.(mp4|webm|mov)$/i.test(m.url)) {
      images.push(m.url);
    } else {
      const renditions = (m.components as Record<string, unknown>[] | undefined) ?? (m.renditions as Record<string, unknown>[] | undefined);
      if (Array.isArray(renditions)) {
        for (const rendition of renditions) {
          const url = (rendition as Record<string, unknown>)?.url ?? (rendition as Record<string, unknown>)?.src;
          if (typeof url === 'string' && /\.(mp4|webm|mov)$/i.test(url)) images.push(url);
        }
      }
    }
  }

  if (!id || images.length === 0) {
    throw new ApiShapeError('Extracted project state was missing an id or had no images.');
  }

  return {
    projectId: id,
    projectTitle: title,
    projectOwners: owners,
    projectImages: images,
    projectUrl: link.projectUrl,
  };
}

export type ApiClientResult = {
  data: ProjectData;
  source: 'api' | 'dom';
};

// Loads the project page once, tries the JSON-state path, and falls back to
// the DOM scraper transparently on any failure. Callers should treat both
// results identically — `source` is informational only (useful for logging/
// telemetry-free diagnostics, not for changing behavior).
export async function fetchProjectData(page: Page, link: ProjectLink): Promise<ApiClientResult> {
  await page.goto(link.projectUrl, { waitUntil: 'load', timeout: 60_000 }).catch(() => {
    /* handled by the DOM fallback's own goto/evaluate below */
  });

  const isLocked = await page.evaluate(() => document.body.classList.contains('is-locked'));
  if (isLocked) {
    throw new LockedProjectError(link.projectUrl);
  }

  try {
    const state = await tryReadInitialState(page);
    const data = extractProjectDataFromState(state, link);
    return { data, source: 'api' };
  } catch {
    const data = await scrapeProjectPage(page, link);
    return { data, source: 'dom' };
  }
}
