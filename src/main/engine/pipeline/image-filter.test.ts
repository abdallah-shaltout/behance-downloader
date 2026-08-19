import { describe, it, expect } from 'vitest';
import { getProjectImagesFromParsedImages } from './image-filter.js';

describe('getProjectImagesFromParsedImages', () => {
  it('keeps project_modules jpeg/png/gif urls and rewrites them to source', () => {
    const input = [
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/abc123.jpg?1234',
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/def456.png',
    ];
    expect(getProjectImagesFromParsedImages(input)).toEqual([
      'https://mir-s3-cdn-cf.behance.net/project_modules/source/abc123.jpg',
      'https://mir-s3-cdn-cf.behance.net/project_modules/source/def456.png',
    ]);
  });

  it('drops non-image, base64, and blocked-host urls', () => {
    const input = [
      'https://static.kuula.io/foo.jpg',
      'data:image/png;base64,abcd',
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/notanimage.svg',
      'https://cdn.cp.adobe.io/whatever.jpg',
    ];
    expect(getProjectImagesFromParsedImages(input)).toEqual([]);
  });

  it('keeps external (non-behance) image urls even without /project_modules/', () => {
    expect(getProjectImagesFromParsedImages(['https://example.com/some-image.jpg'])).toEqual([
      'https://example.com/some-image.jpg',
    ]);
  });

  it('deduplicates results', () => {
    const input = [
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/abc.jpg?a=1',
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/abc.jpg?a=2',
    ];
    expect(getProjectImagesFromParsedImages(input)).toHaveLength(1);
  });

  it('keeps project_modules mp4/webm/mov urls and rewrites them to source, by default', () => {
    const input = [
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/abc123.mp4?1234',
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/def456.webm',
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/ghi789.mov',
    ];
    expect(getProjectImagesFromParsedImages(input)).toEqual([
      'https://mir-s3-cdn-cf.behance.net/project_modules/source/abc123.mp4',
      'https://mir-s3-cdn-cf.behance.net/project_modules/source/def456.webm',
      'https://mir-s3-cdn-cf.behance.net/project_modules/source/ghi789.mov',
    ]);
  });

  it('keeps external (non-behance) video urls even without /project_modules/', () => {
    expect(getProjectImagesFromParsedImages(['https://example.com/some-video.mp4'])).toEqual([
      'https://example.com/some-video.mp4',
    ]);
  });

  it('drops video urls when includeVideos is false', () => {
    const input = [
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/abc123.mp4',
      'https://mir-s3-cdn-cf.behance.net/project_modules/1400/def456.jpg',
    ];
    expect(getProjectImagesFromParsedImages(input, { includeVideos: false })).toEqual([
      'https://mir-s3-cdn-cf.behance.net/project_modules/source/def456.jpg',
    ]);
  });
});
