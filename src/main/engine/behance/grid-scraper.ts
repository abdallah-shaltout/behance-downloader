import type { Page } from 'playwright';

import type { ProjectLink } from '../../../shared/types.js';
import { gridSelectors, projectSelectors, SelectorMissError } from './selectors.js';

export type ScrollStrategy = 'adaptive' | 'aggressive' | 'conservative';

// Replaces the fixed "scroll 500px, wait 200ms, require 50 consecutive
// bottom-hits" loop (P6: >=10s of pure idle at the end of every grid page,
// far more on long ones). Adaptive strategy stops once the page's project
// count is stable across 3 consecutive quiet periods instead of a blind
// iteration count, with a hard cap so a page that never stabilizes (infinite
// scroll bugs, slow network) can't hang the job forever.
export async function scrollToLoadAll(page: Page, strategy: ScrollStrategy): Promise<void> {
  const config = {
    adaptive: { quietPeriodMs: 500, stableRoundsNeeded: 3, hardCapMs: 5_000 },
    aggressive: { quietPeriodMs: 250, stableRoundsNeeded: 2, hardCapMs: 8_000 },
    conservative: { quietPeriodMs: 800, stableRoundsNeeded: 4, hardCapMs: 15_000 },
  }[strategy];

  const start = Date.now();
  let stableRounds = 0;
  let lastCount = -1;

  while (Date.now() - start < config.hardCapMs) {
    await page.evaluate(() => window.scrollBy(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(config.quietPeriodMs);

    const count = await page.evaluate((selectors) => {
      return selectors.reduce((sum, sel) => sum + document.querySelectorAll(sel).length, 0);
    }, gridSelectors);

    if (count === lastCount) {
      stableRounds++;
      if (stableRounds >= config.stableRoundsNeeded) break;
    } else {
      stableRounds = 0;
      lastCount = count;
    }
  }
}

export async function collectProjectLinks(
  page: Page,
  downloadModulesAsGalleries: boolean,
): Promise<ProjectLink[]> {
  const result = await page.evaluate(
    ({ gridSelectors, projectSelectors, downloadModulesAsGalleries }) => {
      const foundProjects: {
        projectVariant: 'gallery' | 'image';
        projectUrl: string;
        projectImage: string;
      }[] = [];

      const allFoundGrids: Element[] = [];
      for (const selector of gridSelectors) {
        const gridElements = Array.from(document.querySelectorAll(selector));
        for (const gridElement of gridElements) {
          allFoundGrids.push(gridElement);
          if (window.location.href.includes('/moodboard/')) break;
        }
      }

      const projectElements: Element[] = [];
      for (const selector of projectSelectors) {
        const found = allFoundGrids.flatMap((parent) => Array.from(parent.querySelectorAll(selector)));
        projectElements.push(...found);
      }

      for (const element of projectElements) {
        const parent = element.parentElement;
        if (!parent) continue;

        const projectUrl = parent.querySelector('a')?.getAttribute('href');
        const projectImage = parent.querySelector('img')?.getAttribute('src');
        if (!projectUrl || !projectImage || !projectUrl.includes('/gallery/')) continue;

        let projectVariant: 'gallery' | 'image' =
          element.tagName === 'DIV' && parent.tagName !== 'ARTICLE' ? 'image' : 'gallery';
        if (downloadModulesAsGalleries) projectVariant = 'gallery';

        foundProjects.push({ projectVariant, projectUrl, projectImage });
      }

      // gridFound distinguishes "selectors matched a grid container, it's just
      // empty" (real, valid state) from "no grid container matched at all"
      // (Behance likely changed its markup — the caller should treat this
      // loudly, not silently return zero projects like v3 did).
      return { projects: foundProjects, gridFound: allFoundGrids.length > 0 };
    },
    { gridSelectors, projectSelectors, downloadModulesAsGalleries },
  );

  if (!result.gridFound) {
    throw new SelectorMissError('grid container', gridSelectors);
  }

  return result.projects;
}
