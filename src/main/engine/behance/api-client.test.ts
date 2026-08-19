import { describe, it, expect } from 'vitest';
import { extractProjectDataFromState, ApiShapeError } from './api-client.js';
import type { ProjectLink } from '../../../shared/types.js';

const link: ProjectLink = {
  projectVariant: 'gallery',
  projectUrl: 'https://www.behance.net/gallery/12345/Some-Project',
  projectImage: '',
};

describe('extractProjectDataFromState', () => {
  it('extracts id/title/owners/images from the project.project.fields shape', () => {
    const state = {
      project: {
        project: {
          fields: {
            id: 12345,
            name: 'Some Project',
            owners: [{ displayName: 'Jane Doe' }, { displayName: 'John Smith' }],
            modules: [
              { sizes: { original: 'https://cdn/a.jpg' } },
              { sizes: { max_1920: 'https://cdn/b.jpg' } },
            ],
          },
        },
      },
    };

    const result = extractProjectDataFromState(state, link);

    expect(result.projectId).toBe('12345');
    expect(result.projectTitle).toBe('Some Project');
    expect(result.projectOwners).toBe('Jane Doe, John Smith');
    expect(result.projectImages).toEqual(['https://cdn/a.jpg', 'https://cdn/b.jpg']);
  });

  it('falls back to the project.byId shape', () => {
    const state = {
      project: {
        byId: {
          fields: {
            id: 999,
            name: 'By Id Shape',
            owners: [],
            modules: [{ sizes: { source: 'https://cdn/x.jpg' } }],
          },
        },
      },
    };

    const result = extractProjectDataFromState(state, link);
    expect(result.projectId).toBe('999');
    expect(result.projectImages).toEqual(['https://cdn/x.jpg']);
  });

  it('throws ApiShapeError on a completely unrelated object shape', () => {
    expect(() => extractProjectDataFromState({ nothing: 'useful' }, link)).toThrow(ApiShapeError);
  });

  it('throws ApiShapeError when project has no fields', () => {
    expect(() => extractProjectDataFromState({ project: { project: {} } }, link)).toThrow(ApiShapeError);
  });

  it('throws ApiShapeError when there are no images extractable from any module', () => {
    const state = {
      project: { project: { fields: { id: 1, name: 'x', owners: [], modules: [{ sizes: {} }] } } },
    };
    expect(() => extractProjectDataFromState(state, link)).toThrow(ApiShapeError);
  });

  it('throws ApiShapeError for non-object state (e.g. a string or number)', () => {
    expect(() => extractProjectDataFromState('not an object', link)).toThrow(ApiShapeError);
    expect(() => extractProjectDataFromState(42, link)).toThrow(ApiShapeError);
    expect(() => extractProjectDataFromState(null, link)).toThrow(ApiShapeError);
  });

  it('falls back to the link URL id when fields.id is missing but still fails without images', () => {
    // id alone isn't enough — must also have images, or it throws (never
    // ships a project with an id but zero content).
    const state = { project: { project: { fields: { name: 'x', owners: [], modules: [] } } } };
    expect(() => extractProjectDataFromState(state, link)).toThrow(ApiShapeError);
  });
});
