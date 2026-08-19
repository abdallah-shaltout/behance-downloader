import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';

import { JobStateStore } from './job-state.js';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function makeStore(): JobStateStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-job-state-'));
  dirs.push(dir);
  return new JobStateStore(path.join(dir, 'job-state.json'));
}

describe('JobStateStore', () => {
  it('returns null when nothing has been saved', () => {
    const store = makeStore();
    expect(store.load()).toBeNull();
  });

  it('round-trips a saved url list', () => {
    const store = makeStore();
    store.save(['https://x/1', 'https://x/2']);

    const loaded = store.load();
    expect(loaded?.urls).toEqual(['https://x/1', 'https://x/2']);
    expect(typeof loaded?.startedAt).toBe('number');
  });

  it('clear() removes the persisted state', () => {
    const store = makeStore();
    store.save(['https://x/1']);
    store.clear();
    expect(store.load()).toBeNull();
  });

  it('load() returns null instead of throwing on corrupt JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedownloader-job-state-'));
    dirs.push(dir);
    const filePath = path.join(dir, 'job-state.json');
    fs.writeFileSync(filePath, '{ not valid json');

    const store = new JobStateStore(filePath);
    expect(store.load()).toBeNull();
  });

  it('save() overwrites a previous save rather than appending', () => {
    const store = makeStore();
    store.save(['https://x/1']);
    store.save(['https://x/2', 'https://x/3']);

    expect(store.load()?.urls).toEqual(['https://x/2', 'https://x/3']);
  });
});
