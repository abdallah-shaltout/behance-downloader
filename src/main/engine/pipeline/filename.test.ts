import * as path from 'node:path';
import { describe, it, expect } from 'vitest';

import { generateFilePath, toLatinizedKebab } from './filename.js';
import type { ProjectData } from '../../../shared/types.js';
import type { Config } from '../../../shared/config.schema.js';

const project: ProjectData = {
  projectTitle: 'My Cool Project',
  projectOwners: 'Jane Doe, John Smith',
  projectUrl: 'https://www.behance.net/gallery/1/x',
  projectId: '12345',
  projectImages: [],
};

function organize(overrides: Partial<Config['organize']> = {}): Config['organize'] {
  return {
    template: '{owner}/{title}/{index}-{id}.{ext}',
    createSubfolders: true,
    writeExif: true,
    sanitize: 'latin',
    downloadVideos: true,
    ...overrides,
  };
}

describe('toLatinizedKebab', () => {
  it('kebab-cases and lowercases', () => {
    expect(toLatinizedKebab('Hello World')).toBe('hello-world');
  });
});

describe('generateFilePath', () => {
  it('expands all placeholders and builds subfolders when createSubfolders is true', () => {
    const result = generateFilePath(project, 'https://cdn/img.jpg', 3, 'C:\\out', organize());
    expect(result).toBe(path.join('C:\\out', 'jane-doe', 'my-cool-project', '03-12345.jpg'));
  });

  it('uses only the first owner', () => {
    const result = generateFilePath(project, 'https://cdn/img.jpg', 1, 'C:\\out', organize());
    expect(result).toContain('jane-doe');
    expect(result).not.toContain('john-smith');
  });

  it('flattens the path into one filename when createSubfolders is false', () => {
    const result = generateFilePath(
      project,
      'https://cdn/img.jpg',
      1,
      'C:\\out',
      organize({ createSubfolders: false }),
    );
    // Still one file directly under downloadFolder, no nested dirs.
    expect(path.dirname(result)).toBe('C:\\out');
  });

  it('respects a custom template', () => {
    const result = generateFilePath(
      project,
      'https://cdn/img.png',
      7,
      'C:\\out',
      organize({ template: 'flat-{id}-{index}.{ext}' }),
    );
    expect(path.basename(result)).toBe('flat-12345-07.png');
  });

  it('strips query params from the extension', () => {
    const result = generateFilePath(project, 'https://cdn/img.png?w=800', 1, 'C:\\out', organize());
    expect(result.endsWith('.png')).toBe(true);
  });

  it('sanitize "strict" produces underscore-separated lowercase segments', () => {
    const result = generateFilePath(
      project,
      'https://cdn/img.jpg',
      1,
      'C:\\out',
      organize({ sanitize: 'strict', template: '{title}.{ext}' }),
    );
    expect(path.basename(result)).toBe('my_cool_project.jpg');
  });
});
