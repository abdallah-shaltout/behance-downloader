// Benchmark harness: drives the real download engine against fixture URLs and
// records wall-clock, throughput, and failure counts so v4 can be compared
// against a recorded v3 baseline (see plans/bedownloader-v4-rearchitecture.md §8).
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

import { launchProcessingTask } from '../src/download-pw.js';
import { appState } from '../src/states/app.js';
import { userState, loadUserSettingsFromFile } from '../src/states/user.js';

type FixtureResult = {
  fixture: string;
  urls: string[];
  wallClockMs: number;
  projectsTotal: number;
  projectsCompleted: number;
  projectsSkipped: number;
  projectsFailed: number;
  peakRssMb: number;
};

async function runFixture(name: string, urls: string[]): Promise<FixtureResult> {
  const start = Date.now();
  let peakRss = 0;
  const rssInterval = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  }, 500);

  try {
    await launchProcessingTask(urls);
  } finally {
    clearInterval(rssInterval);
  }

  const wallClockMs = Date.now() - start;

  return {
    fixture: name,
    urls,
    wallClockMs,
    projectsTotal: appState.projectsTotal,
    projectsCompleted: appState.projectsCompleted,
    projectsSkipped: appState.projectsSkipped,
    projectsFailed: appState.projectsFailed,
    peakRssMb: Math.round(peakRss / 1024 / 1024),
  };
}

async function main() {
  loadUserSettingsFromFile();
  // Benchmarks must not pollute the user's real download history/folder.
  userState.skipProjectsByHistory = false;
  userState.downloadFolder = path.join(os.tmpdir(), 'bedownloader-bench', Date.now().toString());
  userState.historyFile = path.join(userState.downloadFolder, 'history.txt');
  fs.mkdirSync(userState.downloadFolder, { recursive: true });
  fs.writeFileSync(userState.historyFile, '', 'utf8');

  const fixturesPath = path.join(import.meta.dirname, 'fixtures.json');
  const fixtures: Record<string, { description: string; urls: string[] }> = JSON.parse(
    fs.readFileSync(fixturesPath, 'utf-8'),
  );

  const only = process.argv[2];
  const results: FixtureResult[] = [];

  for (const [name, fixture] of Object.entries(fixtures)) {
    if (only && name !== only) continue;

    if (fixture.urls.some((u) => u.includes('REPLACE_ME'))) {
      console.log(`Skipping "${name}": fixtures.json still has a REPLACE_ME placeholder URL.`);
      continue;
    }

    console.log(`\n=== Running fixture: ${name} ===`);
    const result = await runFixture(name, fixture.urls);
    console.log(JSON.stringify(result, null, 2));
    results.push(result);
  }

  if (results.length === 0) {
    console.log('\nNo fixtures ran. Edit bench/fixtures.json with real Behance URLs first.');
    return;
  }

  const outDir = path.join(import.meta.dirname, '..', 'bench');
  const outFile = path.join(outDir, `results-${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
  console.log(`\nResults written to ${outFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
