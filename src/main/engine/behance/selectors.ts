// Behance's CSS classes are hashed build artifacts (e.g. `.ContentGrid-root-wzR`)
// that break on every Behance frontend deploy. Centralizing them here (instead
// of scattering literals through the scraper) means a break is a one-file fix,
// and callers can log loudly on a zero-match instead of silently returning an
// empty result (A3's failure mode in v3 was indistinguishable from "no projects").

export const mainPageUrl = 'https://www.behance.net/';

// Projects wrapper selectors — grid containers on profile/likes/moodboard pages.
export const gridSelectors = [
  '.ContentGrid-root-wzR', // profile and likes
  '.ImageGrid-gridWrapper-TSx', // moodboards
];

// Individual project card selectors within a grid.
export const projectSelectors = [
  '.ContentGrid-gridItem-XZq', // profile and likes
  '.GridItem-imageWrap-Hp0', // moodboards
];

export const authLocalStorageKey = [
  'adobeid_ims_access_token/BehanceWebSusi1/false/AdobeID',
  'additional_info.roles',
  'be.pro2.external_client',
  'creative_cloud',
  'creative_sdk',
  'gnav',
  'ims_cai.social.read',
  'ims_cai.social.workplace.read',
  'ims_cai.verifiedId.read',
  'openid',
  'sao.cce_private',
].join(',');

export class SelectorMissError extends Error {
  constructor(
    public readonly context: string,
    public readonly selectors: string[],
  ) {
    super(
      `No elements matched any selector for "${context}". Behance likely changed its markup. ` +
        `Tried: ${selectors.join(', ')}`,
    );
    this.name = 'SelectorMissError';
  }
}
