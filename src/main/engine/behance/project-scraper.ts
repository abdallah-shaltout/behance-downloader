import type { Page } from 'playwright';

import type { ProjectData, ProjectLink } from '../../../shared/types.js';

export class LockedProjectError extends Error {
  constructor(public readonly projectUrl: string) {
    super(`Project is locked (adult content protection): ${projectUrl}`);
    this.name = 'LockedProjectError';
  }
}

// DOM-path scraper for a single gallery page. This is the fallback when
// api-client.ts's JSON endpoint attempt fails or is disabled — retained
// verbatim in behavior from v3 so the fallback path is exactly as reliable
// as the code it's replacing.
export async function scrapeProjectPage(page: Page, link: ProjectLink): Promise<ProjectData> {
  const id = link.projectUrl.split('/')[4];
  if (!id) {
    throw new Error(`Could not extract a project id from URL: ${link.projectUrl}`);
  }

  await page.goto(link.projectUrl, { waitUntil: 'load', timeout: 60_000 });

  const result = await page.evaluate(
    ({ id, link }) => {
      function getMetaProperty(propertyName: string): string {
        const el = document.head.querySelector(`meta[property="${propertyName}"]`);
        return el ? (el.getAttribute('content') ?? '') : '';
      }

      if (document.body.classList.contains('is-locked')) {
        return { locked: true as const };
      }

      const projectTitle = getMetaProperty('og:title');
      const projectOwners = getMetaProperty('og:owners');
      const projectImages: string[] = [];

      if (link.projectVariant === 'image') {
        projectImages.push(link.projectImage);
      } else {
        for (const img of Array.from(document.querySelectorAll('img'))) {
          const src = img.getAttribute('src');
          if (src !== null) projectImages.push(src);
        }
        // Behance embeds project videos as native <video> modules (source
        // either on the <video> tag itself or a nested <source>) — these were
        // never scraped at all, so image-filter.ts's video branch had nothing
        // to filter. See plans/ui-ux-polish-and-video-support.md §3.5.
        for (const video of Array.from(document.querySelectorAll('video'))) {
          const src = video.getAttribute('src');
          if (src !== null) projectImages.push(src);
          for (const source of Array.from(video.querySelectorAll('source'))) {
            const sourceSrc = source.getAttribute('src');
            if (sourceSrc !== null) projectImages.push(sourceSrc);
          }
        }
      }

      return {
        locked: false as const,
        projectId: id,
        projectTitle,
        projectOwners,
        projectImages,
        projectUrl: link.projectUrl,
      };
    },
    { id, link },
  );

  if (result.locked) {
    throw new LockedProjectError(link.projectUrl);
  }

  return result;
}
