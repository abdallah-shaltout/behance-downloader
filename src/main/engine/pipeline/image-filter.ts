// Filters the raw <img>/<video> src list scraped from a project page down to
// actual project content media, rewriting Behance's /project_modules/{size}/
// CDN path to /project_modules/source/ for the original-resolution file.
// Image matching is ported verbatim from v3's utils.ts (see src/utils.test.ts
// for the original regression coverage this behavior must continue to
// satisfy); video matching is new (see plans/ui-ux-polish-and-video-support.md
// §3.5 — Behance project videos were previously excluded at this filter step
// even when the scraper did collect their URLs).
export function getProjectImagesFromParsedImages(
  parsedImages: string[],
  options: { includeVideos?: boolean } = {},
): string[] {
  const includeVideos = options.includeVideos ?? true;

  function checkMediaUrl(url: string): boolean {
    const badUrls = [
      'static.kuula.io',
      'files.kuula.io/users/',
      'files.kuula.io/profiles/',
      'cdn.cp.adobe.io',
    ];

    if (typeof url !== 'string') return false;

    const withoutQuery = url.split('?')[0];
    const jpegOrPngOrGif = /\.jpe?g|png|gif$/i.test(url);
    const video = includeVideos && /\.(mp4|webm|mov)$/i.test(withoutQuery);
    const notBadUrl = !badUrls.some((item) => url.includes(item));
    const notBase64 = !/base64/i.test(url);
    const projectModule = /\/project_modules\//i.test(url);
    const externalMedia = !/behance\.net/i.test(url);
    const goodSource = projectModule || externalMedia;

    return (jpegOrPngOrGif || video) && notBadUrl && notBase64 && goodSource;
  }

  const projectImages = parsedImages
    .filter(checkMediaUrl)
    .map((item) => item.split('?')[0])
    .map((item) =>
      item.includes('/project_modules/') ? item.replace(/([\w.-]+)(\/[\w.-]+)$/, 'source$2') : item,
    );

  return [...new Set(projectImages)];
}
