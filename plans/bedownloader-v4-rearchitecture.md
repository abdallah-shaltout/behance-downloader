# BeDownloader v4 — Rearchitecture Plan

> Scale, speed, config, UI/UX, and a real Windows installer.
> Status: **PLAN — not yet implemented**. Written 2026-08-19.
> Baseline: v3.0.0 (Electron 33 + Playwright 1.55 + TypeScript 5.7, `type: module`).

---

## 1. Where the project stands today

### 1.1 What exists

```
src/
  main.ts              109 loc   Electron bootstrap + 4 ipcMain handlers
  download-pw.ts       ~500 loc  ENTIRE scrape + download engine, single file
  utils.ts             ~450 loc  everything else (fs, exif, url, string, playwright)
  renderer.ts          ~120 loc  DOM wiring, talks to ipcRenderer directly
  types.ts                       AppState / UserState / ProjectLink / ProjectData
  states/user.ts                 config.ini load/save (hand-rolled type checks)
  states/app.ts                  mutable global singleton
  configs/electron.ts            BrowserWindow opts
  configs/playwright.ts          launch opts + Behance CSS selectors
  static/index.html + styles.css 161 loc CSS, Materialize-teal look
settings/config.ini              9 flat keys, no sections beyond [main]
settings/history.txt             newline-delimited URLs, read+rewritten whole
```

### 1.2 Confirmed defects & bottlenecks

Each item below was verified by reading the source, not assumed.

**P — Performance (the headline problem)**

| # | Finding | Location | Cost |
|---|---|---|---|
| P1 | One `BrowserContext`, one `Page`, reused for every project. Zero parallelism. | `download-pw.ts` `launchBrowser()` | Serial by construction |
| P2 | `downloadProjects()` is a plain `for..of` — project N+1 waits for all of N's images. | `downloadProjects()` | Serial |
| P3 | Images inside a project download one at a time, each followed by `await wait(500)`. | `downloadProjects()` inner loop | +500 ms × every image |
| P4 | `await wait(2000)` after every completed project, unconditionally. | `downloadProjects()` | +2 s × every project |
| P5 | Fixed `wait(20000)` after token auth, even when nothing needs it. | `waitAfterAuth()` | +20 s every run w/ token |
| P6 | `scrollPageToBottom()` scrolls 500 px / 200 ms and requires hitting bottom **50 consecutive times** before exiting → ≥10 s of pure idle at the end of every grid page, far more on long ones. | `scrollPageToBottom()` | Minutes on big moodboards |
| P7 | `addProjectUrlToHistoryFile()` reads the **entire** history file, splits it, checks `includes` (O(n) scan), and rewrites the **whole file** — once per project. | `utils.ts` | O(n²) writes; unusable at 10k+ history |
| P8 | `readTextFileToArray` splits on `os.EOL`. A history file written on another OS parses as one giant line. | `utils.ts` | Silent history loss |
| P9 | `downloadFileToDisk` uses `node-fetch` with no keep-alive agent, no HTTP/2, no retry, no timeout. A hung socket stalls the whole queue forever. | `utils.ts` | Stalls |
| P10 | EXIF write path: `readFileSync` → `.toString('binary')` → piexif → `Buffer.from` → `writeFileSync`. Three full copies of every image in memory, synchronously, on the main thread. | `writeJsonIntoImageDescription` | Blocks event loop; ~4× file size RAM |
| P11 | Failed downloads are swallowed (`console.log` inside `catch`) and still counted as success — `downloadImage` never throws. | `utils.ts` | Silent data loss |
| P12 | `disableUnwantedRequests` blocks `image` on the page — correct for scraping, but the app then re-fetches those same URLs over a cold connection. No reuse of the browser's warm TLS session. | — | Extra handshakes |

**C — Configuration**

| # | Finding |
|---|---|
| C1 | `config.ini` is flat, untyped, and only editable by hand in Notepad while the app is closed. |
| C2 | `loadUserSettingsFromFile()` re-implements type checking per field with `typeof` ladders — no schema, no defaults merge, no error surfaced to the user. |
| C3 | **Bug**: `timeoutBetweenPagesInTurboMode` is validated via `parseInt` but then assigns `mainSection.timeoutBetweenPagesInTurboMode` (the *string*) to a field typed `number`. |
| C4 | `turboMode` / `timeoutBetweenPagesInTurboMode` / `useSystemInstalledChrome` are in the config and in `UserState` but **never read** by the engine. Dead settings that lie to the user. |
| C5 | `UserStateIni` type exists, lists 4 fields, and is never used. |
| C6 | Settings path is `process.cwd()`. In an installed app cwd is unpredictable (often `C:\Program Files\...`, unwritable). **Settings and history silently fail to save once installed.** |
| C7 | `localStorageToken` — a live auth credential — sits in plaintext in a file the README tells users to open. |
| C8 | No versioning/migration. Any future key rename orphans user settings. |

**S — Security / Electron hygiene**

| # | Finding |
|---|---|
| S1 | `nodeIntegration: true` + `contextIsolation: false` + `window.require('electron')` in the renderer. Full Node in the render process. |
| S2 | No `preload.ts`, no `contextBridge`, no typed IPC surface. |
| S3 | Status strings go to `innerHTML`. Project titles/URLs from Behance reach the DOM as markup. |
| S4 | No `sandbox`, no CSP beyond a `script-src` meta tag. |

**B — Build / packaging / release**

| # | Finding |
|---|---|
| B1 | `@electron/packager --dir=dist` produces an unpacked folder, **not an installer**. There is no `.exe` setup, no Start Menu entry, no uninstaller. |
| B2 | `package-win` is Windows-only, hand-written, and unversioned. |
| B3 | No auto-update, no release channel, no code signing. |
| B4 | `dist/` is git-ignored yet present and contains a duplicated `dist/static/src/static/...` tree — the `cpy` globs double-copy. |
| B5 | `puppeteer ^23.11.1` is a **dependency** but `grep` confirms zero imports in `src/`. Ships ~180 MB of unused Chromium download machinery. |
| B6 | `configs/playwright.ts` hardcodes `'[chrome-win64-140.0.7339.16]'` as a sibling folder of cwd. Breaks on every Chrome bump and in any installed layout. |
| B7 | `tsc` alone as the build — no bundling, no minification, no tree-shaking, no sourcemaps. |
| B8 | `.eslintrc.cjs` sets `'@typescript-eslint/no-unused-vars': 'on'` — `'on'` is not a valid ESLint severity (`off`/`warn`/`error`). The config throws or the rule is ignored. |
| B9 | No tests of any kind. |

**A — Architecture**

| # | Finding |
|---|---|
| A1 | `appState` is a mutable module-level singleton mutated from everywhere. Two concurrent runs are impossible by construction. |
| A2 | Scraping, orchestration, IPC, and UI-string formatting are interleaved in one file. |
| A3 | Behance CSS selectors (`.ContentGrid-root-wzR`, `.Project-appreciateBottomIcon-jmk`) are hashed build artifacts. They break on any Behance deploy, and the failure mode is a silent zero-result run. |
| A4 | No cancellation token — abort works by setting a boolean and killing the browser mid-flight, leaving temp files (`temp-image.jpg`) behind. |
| A5 | `temp-image{ext}` is a **fixed** filename in the download folder → two concurrent downloads would corrupt each other. This is the hard blocker for parallelism. |

**U — UI/UX**

| # | Finding |
|---|---|
| U1 | Whole UI is two text lines: `information-completed` and `information-status`. No per-project visibility. |
| U2 | No progress bar, no ETA, no throughput, no image thumbnails. |
| U3 | No settings screen at all — every option requires editing an INI by hand. |
| U4 | No error list. Failures are only visible in a DevTools console the user never opens. |
| U5 | No history browser, no "open destination folder", no retry-failed. |
| U6 | `#26a69a` teal + uppercase buttons = stock Materialize. No identity, no dark mode, no reduced-motion. |
| U7 | Buttons are `<button class="disabled">` — pointer-events only. Still keyboard-focusable and activatable while a task runs. |

---

## 2. Target architecture

```
┌─────────────────────────────────────────────────────────────┐
│ RENDERER  (sandboxed, contextIsolation: true, no Node)      │
│   React 19 + TypeScript + Vite + Tailwind v4                │
│   Zustand store ← typed events                              │
└──────────────────────┬──────────────────────────────────────┘
                       │ contextBridge  (preload.ts)
                       │ typed, versioned IPC contract
┌──────────────────────┴──────────────────────────────────────┐
│ MAIN  (Electron)                                            │
│   ConfigService   — Zod schema, JSON, atomic write, migrate │
│   HistoryService  — SQLite (better-sqlite3), indexed        │
│   JobOrchestrator — queue, cancellation, events             │
│   SecretStore     — safeStorage (DPAPI) for token           │
└──────────────────────┬──────────────────────────────────────┘
                       │
      ┌────────────────┴─────────────────┐
      │                                  │
┌─────┴──────────────┐        ┌──────────┴─────────────────┐
│ SCRAPE POOL        │        │ DOWNLOAD POOL              │
│ N Playwright pages │───────▶│ M undici workers           │
│ (default 4)        │ project│ (default 8) + EXIF in      │
│ shared context     │  URLs  │ worker_threads             │
└────────────────────┘        └────────────────────────────┘
```

Two independent, back-pressured pools. Scraping (browser-bound, expensive) and downloading (network-bound, cheap) stop blocking each other — today they alternate.

### 2.1 Target directory layout

```
src/
  main/
    index.ts                 bootstrap only
    ipc/
      channels.ts            single source of truth for channel names + payload types
      handlers.ts            registration
    services/
      config.service.ts
      history.service.ts     better-sqlite3
      secret.service.ts      safeStorage
      updater.service.ts     electron-updater
      window.service.ts
    engine/
      orchestrator.ts        job lifecycle, cancellation, events
      scrape-pool.ts         Playwright page pool
      download-pool.ts       undici + p-queue
      behance/
        selectors.ts         versioned, with fallbacks
        grid-scraper.ts      moodboard / profile / likes
        project-scraper.ts   single gallery
        api-client.ts        NEW: JSON endpoint path, no DOM
      pipeline/
        image-task.ts
        exif.worker.ts       worker_threads
        filename.ts
  preload/
    index.ts                 contextBridge only
  renderer/
    main.tsx
    App.tsx
    store/                   zustand slices
    features/
      queue/  progress/  settings/  history/  errors/
    components/ui/           design-system primitives
    styles/tokens.css
  shared/
    config.schema.ts         Zod — imported by main AND renderer
    types.ts
    events.ts
```

---

## 3. Config: replacing `config.ini`

### 3.1 Decision

**`config.json`, schema-defined with Zod, edited in-app, stored in `app.getPath('userData')`.**

Why not the alternatives:
- *Keep INI, add validation* — still flat, still no nesting, still hand-edited, keeps C1/C6.
- *TOML/YAML* — nicer to hand-edit, but the whole point is that users **stop hand-editing**. Adds a parser dep for a file the GUI owns.
- *SQLite for settings* — right for history (thousands of rows), overkill for ~30 scalar keys.
- **JSON + Zod** — one schema drives runtime validation, TypeScript types (`z.infer`), form generation, and defaults. Zero new file-format knowledge for the user.

### 3.2 Location (fixes C6)

| Path | Purpose |
|---|---|
| `app.getPath('userData')/config.json` | Settings. Writable under Program Files. |
| `app.getPath('userData')/history.db` | SQLite history. |
| `app.getPath('userData')/logs/` | Rotating logs. |
| Portable mode | If `portable.flag` sits next to the exe, use `./data/` instead. Keeps the portable build honest. |

### 3.3 Schema shape

```ts
// src/shared/config.schema.ts
export const ConfigSchema = z.object({
  version: z.literal(4),

  download: z.object({
    folder: z.string(),
    concurrentProjects: z.number().int().min(1).max(16).default(4),
    concurrentImages:   z.number().int().min(1).max(32).default(8),
    retryAttempts:      z.number().int().min(0).max(10).default(3),
    retryBackoffMs:     z.number().int().min(100).default(1000),
    timeoutMs:          z.number().int().min(5_000).default(60_000),
    skipExisting:       z.boolean().default(true),
    preferOriginalSize: z.boolean().default(true),
  }),

  organize: z.object({
    // replaces the hardcoded `behance--owner-title-NN.ext`
    template: z.string().default('{owner}/{title}/{index}-{id}.{ext}'),
    createSubfolders: z.boolean().default(true),
    writeExif: z.boolean().default(true),
    sanitize: z.enum(['latin', 'unicode', 'strict']).default('latin'),
  }),

  behance: z.object({
    skipByHistory: z.boolean().default(false),
    modulesAsGalleries: z.boolean().default(false),
    useApiWhenPossible: z.boolean().default(true),   // see §4.2
  }),

  browser: z.object({
    mode: z.enum(['bundled', 'system', 'custom']).default('bundled'),
    customPath: z.string().optional(),
    headless: z.boolean().default(true),
    scrollStrategy: z.enum(['adaptive', 'aggressive', 'conservative']).default('adaptive'),
  }),

  ui: z.object({
    theme: z.enum(['dark', 'light', 'system']).default('system'),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).default('#FF4A1C'),
    reducedMotion: z.boolean().default(false),
    showThumbnails: z.boolean().default(true),
  }),

  advanced: z.object({
    logLevel: z.enum(['error','warn','info','debug']).default('info'),
    autoUpdate: z.boolean().default(true),
    telemetry: z.literal(false).default(false),  // never on
  }),
});
// auth token is NOT here — see §3.5
```

### 3.4 ConfigService requirements

- Load → `safeParse`. On failure: keep defaults, write `config.invalid.json` beside it, **surface a toast in the UI** (fixes C2's silent failure).
- **Atomic write**: temp file + `fs.renameSync`. Never a truncated config after a crash.
- **Migration chain**: `migrations/v3-ini-to-v4.ts` reads an existing `settings/config.ini`, maps keys, writes v4 JSON, archives the INI. Existing users lose nothing.
- Deep-merge defaults so new keys appear without wiping user values.
- Debounced write (250 ms) — settings UI changes shouldn't hammer the disk.
- Live `config:changed` broadcast so both windows and the engine react without restart.

### 3.5 Token handling (fixes C7)

Move `localStorageToken` **out of the config file** into `safeStorage.encryptString()` (Windows DPAPI, user-scoped) stored as `auth.bin`. The settings UI gets a password-style field showing `••••` and a "Paste token" action. The README instructions stay valid; the credential just stops living in plaintext.

---

## 4. Performance plan

### 4.1 Parallelism model

```
User URLs
   │
   ▼
[Resolver]  gallery URL → straight to queue
            grid URL    → scrape pool
   │
   ▼
[Scrape pool]   p-queue, concurrency = config.download.concurrentProjects (4)
   │            N Playwright pages on ONE shared BrowserContext
   │            (one context = one Chrome process = shared cache & TLS)
   ▼
[Project queue] bounded buffer (back-pressure: pause scraping at 200 pending)
   │
   ▼
[Download pool] p-queue, concurrency = config.download.concurrentImages (8)
   │            undici Pool w/ keep-alive, HTTP/2, per-request timeout
   ▼
[EXIF worker pool]  worker_threads, size = min(4, cpus-1)
   ▼
[Atomic rename → final path]  →  [History insert]  →  [UI event]
```

**Expected gain.** A 100-project moodboard averaging 8 images:
- Today: `100 × (page load ~3 s + 8 × (download + 500 ms) + 2000 ms)` ≈ **20–35 min**, mostly idle.
- Target: 4 pages scraping concurrently, 8 downloads in flight, no fixed sleeps ≈ **2–4 min**.
- Conservative claim to hold ourselves to: **≥8× on grid jobs, ≥4× on single projects.** Measure, don't assume (§8).

### 4.2 The biggest single win: stop scraping the DOM

Behance serves project data as JSON. `https://www.behance.net/v2/...` / the embedded `__INITIAL_STATE__` / `window.__P__` payload on a gallery page contains the full module list including original image URLs.

Fetching JSON instead of rendering a page removes the browser from the hot path for most work:
- Project page render ≈ **2–4 s** → JSON fetch ≈ **150–400 ms**.
- Also kills A3 (hashed CSS selectors) for the project path.

**This is a research task, not a certainty.** Plan accordingly:
- `api-client.ts` attempts the JSON route.
- On any parse/shape failure it falls back to `project-scraper.ts` (the current DOM path, retained).
- `config.behance.useApiWhenPossible` lets a user force the DOM path if Behance changes.
- The browser stays required for auth (localStorage token) and grid pages that lazy-load.

### 4.3 Removing the fixed sleeps

| Sleep | Replacement |
|---|---|
| `wait(500)` per image (P3) | Delete. Concurrency + a token-bucket rate limiter (default 10 req/s, configurable) replaces blind pacing. |
| `wait(2000)` per project (P4) | Delete. |
| `wait(20000)` after auth (P5) | Poll for an auth-confirming DOM/network signal, cap at 20 s. Typical case: <2 s. |
| `wait(1000)` × 3 in `launchProcessingTask` | Replace with real `waitFor` conditions. |
| 50× bottom-hit scroll (P6) | Adaptive: stop when the project count is stable across 3 consecutive `MutationObserver` quiet periods (500 ms), hard cap 5 s. |

### 4.4 Download layer

Replace `node-fetch` with **undici**:
- `Pool` per origin, keep-alive, pipelining — TLS handshake amortized instead of per-image.
- Per-request timeout (P9) and `AbortSignal` wired to the job's cancellation token (A4).
- Exponential backoff with jitter, `retryAttempts` from config.
- Stream straight to a **unique** temp path: `{dest}/.tmp/{uuid}{ext}` (fixes A5, the parallelism blocker) and clean `.tmp/` on start and on abort.
- `skipExisting` — HEAD or size check before downloading, skip if identical.
- Propagate failures as typed `DownloadError` instead of swallowing them (P11).

### 4.5 EXIF off the main thread

`piexif-ts` in a `worker_threads` pool (P10). Main thread only passes a file path. Also switch to reading only the JPEG header segment rather than `readFileSync` of the whole file into a binary string — an APP1 patch does not require materializing 20 MB three times.

### 4.6 History as SQLite (fixes P7, P8)

```sql
CREATE TABLE projects (
  url         TEXT PRIMARY KEY,
  project_id  TEXT,
  title       TEXT,
  owners      TEXT,
  image_count INTEGER,
  downloaded_at INTEGER NOT NULL
);
CREATE INDEX idx_downloaded_at ON projects(downloaded_at);
```
`better-sqlite3`, WAL mode. Lookup O(log n) instead of a full-file read+scan; insert is one row, not a whole-file rewrite. Migrate `history.txt` on first launch and keep the txt as a backup. Adds an export path for the history UI (§6.5).

---

## 5. Correctness & security fixes

| ID | Fix |
|---|---|
| S1/S2 | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `preload/index.ts` exposing exactly one typed `window.api` object. |
| S3 | Renderer is React — text goes through JSX, never `innerHTML`. |
| S4 | Strict CSP header, no `unsafe-inline` (Vite handles hashing). |
| C3 | `parseInt` → number, enforced by Zod (`z.number()` coerces once, at the boundary). |
| C4 | Delete `turboMode`, `timeoutBetweenPagesInTurboMode`; `useSystemInstalledChrome` becomes `browser.mode` and is **actually read**. |
| C5 | Delete unused `UserStateIni`. |
| A4 | Real `AbortController` threaded through scrape + download; abort cleans `.tmp/`. |
| B5 | `npm uninstall puppeteer` — verified zero imports. |
| B6 | Chrome resolution order: bundled Playwright → `browser.customPath` → system Chrome (registry lookup, not hardcoded paths) → clear error. |
| B8 | `'@typescript-eslint/no-unused-vars': 'error'`; migrate to flat config (`eslint.config.js`) for ESLint 9. |
| P11 | `downloadImage` throws; caller records a typed failure with the reason, shown in the errors panel (U4). |
| U7 | Real `disabled` attribute + `aria-busy`, not a CSS class. |

---

## 6. UI/UX design

### 6.1 Design direction

Applying `frontend-design` + `antigravity-skills:frontend-design`. The brief's own subject is the source: this is a **tool that pulls images off a design-portfolio site in bulk**. Its world is contact sheets, darkroom proofs, batch plates — grids of small images with metadata stamped beside them.

**Direction: "Contact Sheet."** A dark, dense, instrument-panel app whose primary surface is a live grid of thumbnails filling in as they download — the artifact the tool produces *is* the interface.

*Checked against the three AI-default looks named in the skill:* not cream/serif/terracotta; not near-black-with-one-acid-accent (the palette is a graphite ramp with a **safety-orange** signal color and a second amber state — two functional accents, each carrying meaning, not one decorative one); not broadsheet hairlines. The density and the film-strip signature come from the subject, not from a template.

**Tokens**

| Role | Value | Use |
|---|---|---|
| `--ink-900` | `#0B0C0E` | App background |
| `--ink-800` | `#131519` | Panels |
| `--ink-700` | `#1D2027` | Cards, inputs |
| `--ink-500` | `#3A404B` | Borders, dividers |
| `--ink-200` | `#9AA3B2` | Secondary text |
| `--paper` | `#EDEEF0` | Primary text |
| `--signal` | `#FF4A1C` | Active download, primary action |
| `--hold` | `#F0A500` | Retrying / skipped |
| `--good` | `#3DD68C` | Complete |

Light theme inverts the ramp; both are defined explicitly, `prefers-color-scheme` drives `system`.

**Type**
- Display / headings: **Archivo Expanded** — wide, industrial, signage-like. Used only for the header wordmark and section eyebrows.
- Body / UI: **Inter Tight** — narrower than Inter, holds density at 13–14 px.
- Data / numerals: **JetBrains Mono** — counters, byte sizes, speeds, IDs. Tabular figures so numbers don't jitter while updating.

*(Bundle the WOFF2 files locally — an offline desktop app must not depend on Google Fonts.)*

**Signature element: the film-strip progress rail.** A horizontal strip of sprocket-holed frames across the top of the queue panel, one frame per project. Frames fill with the project's actual first thumbnail as it completes, go `--signal` while active, `--hold` on retry, and stay hollow when skipped. It is a progress bar, an overview, and a navigation control at once — click a frame to jump to that project in the list. One bold thing; everything around it stays quiet.

### 6.2 Layout

```
┌────────────────────────────────────────────────────────────────┐
│ BEDOWNLOADER            [ ▓▓▓▓▓░░░ ]  47/128     ⚙  ⟳  ─ □ ×  │  40px chrome
├────────────────────────────────────────────────────────────────┤
│ ▣▣▣▣▣▣▣▣▣▣▣▣▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢▢ │  film strip
├──────────────────────┬─────────────────────────────────────────┤
│ QUEUE                │  ACTIVE                                  │
│                      │                                          │
│ ▸ Project name       │   ┌────┬────┬────┬────┐                 │
│   owner · 12 img  ✓  │   │ ▓▓ │ ▓▓ │ ░░ │    │  live thumbs    │
│ ▸ Project name       │   └────┴────┴────┴────┘                 │
│   owner ·  8 img  ⟳  │                                          │
│ ▸ Project name       │   4.2 MB/s   ·   ETA 3m 12s             │
│   owner ·  —      ✗  │   8 connections active                   │
│                      │                                          │
├──────────────────────┴─────────────────────────────────────────┤
│ ⌸ Paste Behance URLs…                          [ Download  ⏎ ] │
└────────────────────────────────────────────────────────────────┘
```

Three states for the window: **Idle** (URL input dominant, film strip absent), **Running** (as above), **Done** (summary card + "Open folder" + "Retry failed"). Same window, transitions between them — no modals for primary flow.

### 6.3 Screens

1. **Main** — as above.
2. **Settings** — slide-over panel, not a separate window. Sections mirror the Zod schema exactly (Download / Organize / Behance / Browser / Appearance / Advanced), so the form is generated from the schema and can never drift from it. Every control shows its default and a "reset" affordance. Concurrency sliders show a live "≈ N images at once" readout.
3. **History** — searchable virtualized table over SQLite. Filter by owner/date, re-download, export CSV, clear.
4. **Errors** — per-failure rows with the actual reason (`HTTP 403`, `timeout`, `locked: adult content — add token`) and a per-row Retry. Fixes U4.

### 6.4 Interaction rules

- Drag-and-drop URLs / a `.txt` of URLs onto the window.
- Paste detection: pasting multiple lines auto-parses and shows "12 URLs recognized, 3 ignored".
- The primary button never changes identity mid-flow (skill guidance): `Download` → `Pause` / `Stop`, and the toast that follows says `Paused`, not `Submitted`.
- Keyboard: `Ctrl+Enter` start, `Esc` stop, `Ctrl+,` settings, `Ctrl+H` history. Visible focus rings throughout.
- **Empty states are instructions, not decoration**: the idle URL panel lists the four supported URL shapes as clickable examples.
- Motion: one orchestrated entrance (staggered 40 ms panel reveal), thumbnails cross-fade in at 120 ms. Everything gated on `prefers-reduced-motion` and the `ui.reducedMotion` setting.
- Windows niceties: taskbar progress via `setProgressBar()`, tray with pause/resume, native notification on completion.

### 6.5 Copy standards

Follow the skill's writing guidance — no system vocabulary in user-facing text.
- Not "Scraping DOM…" → "Reading project 12 of 48".
- Not "ERR_TIMEOUT" → "Behance didn't respond. Retrying (2 of 3)."
- Not "Locked" → "This project needs your Behance token. Add it in Settings."

### 6.6 Stack

React 19 + TypeScript, Vite, Tailwind v4 (CSS-first tokens matching §6.1), Zustand, `@tanstack/react-virtual` for the queue and history lists (a 5,000-project moodboard must not mount 5,000 DOM nodes), Motion for the entrance sequence, Radix primitives for the slide-over/dialog a11y.

---

## 7. Packaging: release + `.exe` installer

### 7.1 Tooling

**electron-builder** (replaces `@electron/packager`). It is the only option here that gives NSIS installer + auto-update + signing + multi-target from one config.

`electron-vite` for the build (main / preload / renderer in one pipeline, ESM-native, fast HMR on the renderer). Fixes B7 and the duplicated-`dist` mess (B4).

### 7.2 Targets

| Target | Output |
|---|---|
| `nsis` | `BeDownloader-Setup-4.0.0.exe` — per-user install (no admin), Start Menu + optional desktop shortcut, uninstaller, custom install dir. **This is the headline ask.** |
| `portable` | `BeDownloader-4.0.0-portable.exe` — single file, writes to `./data/`, preserves current portable workflow. |
| `zip` | For manual/CI distribution. |
| *(later)* `dmg` / `AppImage` | Code is already cross-platform; not blocking v4. |

### 7.3 electron-builder config sketch

```yaml
appId: net.virt1st.bedownloader
productName: BeDownloader
directories: { output: release, buildResources: build }
files: [ "out/**/*", "!**/*.map" ]
asar: true
asarUnpack: [ "**/*.node" ]         # better-sqlite3 native binding
win:
  target: [ { target: nsis, arch: [x64] }, { target: portable, arch: [x64] } ]
  icon: build/icon.ico
nsis:
  oneClick: false
  perMachine: false                  # no admin prompt
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
  createStartMenuShortcut: true
  shortcutName: BeDownloader
  deleteAppDataOnUninstall: false     # keep user history by default
publish:
  provider: github
  owner: ViRT1ST
  repo: BeDownloader
```

### 7.4 The Playwright/Chromium problem

This is the single hardest packaging question and it must be decided before B-phase work starts.

Playwright's browsers live in `%LOCALAPPDATA%\ms-playwright` — **outside** the app bundle. An installer that doesn't handle this ships a broken app.

Three options:

| Option | Installer size | UX | Verdict |
|---|---|---|---|
| **A. Bundle Chromium** in `extraResources`, set `PLAYWRIGHT_BROWSERS_PATH` to it | +170 MB (≈250 MB total) | Works offline, works first-run | **Recommended default** |
| **B. Download on first run** with a progress screen | ~80 MB | Needs internet once; a failure here is a confusing first impression | Fallback |
| **C. Require system Chrome** (`channel: 'chrome'`) | ~80 MB | Zero control over version; breaks when Chrome updates | Only as `browser.mode: 'system'` |

Ship **A** as the installer default, expose **C** in settings for size-conscious users, keep **B** as the portable build's strategy. This is also what finally kills the hardcoded `[chrome-win64-140.0.7339.16]` path (B6).

### 7.5 Auto-update & signing

- `electron-updater` against GitHub Releases; check on launch + every 4 h; "Restart to update" toast, never a forced restart mid-download.
- Code signing: **unsigned builds trigger SmartScreen**, which is a real adoption blocker. Options, in order: an EV/OV code-signing certificate (~$200–400/yr, EV clears SmartScreen immediately), Azure Trusted Signing (cheaper, ~$10/mo), or ship unsigned with documented SmartScreen instructions. **Needs a decision from you — it's a cost question, not a technical one.**
- CI: GitHub Actions on tag push → build → sign → draft release with both `.exe` targets + `latest.yml`.

---

## 8. Benchmarking (so "faster" is a fact, not a claim)

Before touching the engine, capture a baseline. Otherwise there's no way to prove §4 worked.

- Fixture set: 1 small gallery (5 img), 1 large gallery (60 img), 1 moodboard (~100 projects), 1 profile (~200 projects).
- Record: wall-clock, images/sec, MB/s, peak RSS, failure count.
- Script: `npm run bench` writing `bench/results-{date}.json`.
- **Gate: v4 must beat v3 by ≥8× on the moodboard fixture and ≥4× on the large gallery, with an equal-or-lower failure rate.** Miss the gate → the phase isn't done.

---

## 9. Implementation checklist

Phases 0–3 are strictly ordered (each depends on the last). Phase 4 (UI) can start in parallel with Phase 3 once the IPC contract in 1.9 is frozen.

### Phase 0 — Foundation & safety net

- [ ] 0.1 `git checkout -b v4-rearchitecture`; tag `v3.0.0-final` on current HEAD
- [ ] 0.2 Add `bench/` fixtures + `npm run bench`; **record v3 baseline numbers** (§8)
- [ ] 0.3 `npm uninstall puppeteer` (B5); audit every remaining dep for actual use
- [ ] 0.4 Fix `.eslintrc.cjs` `'on'` → `'error'`; migrate to flat `eslint.config.js` (B8)
- [ ] 0.5 Add Vitest + `@vitest/coverage-v8`; write tests for the pure utils that are moving (`getProjectImagesFromParsedImages`, `convertToLatinizedKebab`, `makeValidBehanceUrl`, `generateFilePathForImage`) — these are the regression net for the rewrite
- [ ] 0.6 Add `prettier` + `.editorconfig`
- [ ] 0.7 Delete committed `dist/`; verify `.gitignore` covers `dist/ out/ release/`
- [ ] 0.8 Set up `electron-vite`; get the **current** app running unchanged under it before any refactor

### Phase 1 — Config, storage, security

- [ ] 1.1 Write `src/shared/config.schema.ts` (Zod, §3.3); export `type Config = z.infer<...>`
- [ ] 1.2 `ConfigService`: load, `safeParse`, deep-merge defaults, **atomic write**, debounce, `config:changed` broadcast
- [ ] 1.3 Migration `v3-ini-to-v4`: read `settings/config.ini` → v4 JSON → archive INI. **Test with the real config.ini in this repo.**
- [ ] 1.4 Relocate all user data to `app.getPath('userData')`; implement portable-mode `portable.flag` override (C6)
- [ ] 1.5 `SecretService` — `safeStorage` encrypt/decrypt for the Behance token; migrate it out of the INI (C7)
- [ ] 1.6 `HistoryService` on `better-sqlite3` (§4.6) + `history.txt` importer; keep the txt as backup
- [ ] 1.7 **Delete** `turboMode`, `timeoutBetweenPagesInTurboMode`, `UserStateIni` (C4, C5)
- [ ] 1.8 `preload/index.ts` + `contextBridge`; flip `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` (S1, S2)
- [ ] 1.9 Freeze the typed IPC contract in `src/main/ipc/channels.ts` — **Phase 4 unblocks here**
- [ ] 1.10 Strict CSP; drop the `unsafe-inline` meta tag (S4)
- [ ] 1.11 Structured logging (`electron-log`) to `userData/logs/`, level from config

### Phase 2 — Engine rewrite (the speed work)

- [ ] 2.1 `orchestrator.ts`: job lifecycle, `AbortController` cancellation, typed event emitter (A1, A4)
- [ ] 2.2 `scrape-pool.ts`: shared `BrowserContext`, N pages, `p-queue`, back-pressure at 200 pending (P1, P2)
- [ ] 2.3 **Research spike (timeboxed, 1 day): Behance JSON endpoint** (§4.2). Document what's reachable, what shape, what auth it needs. Decide go/no-go before 2.4.
- [ ] 2.4 `api-client.ts` with automatic fallback to `project-scraper.ts`; `useApiWhenPossible` toggle
- [ ] 2.5 `selectors.ts`: centralize the hashed CSS selectors, add fallback chains, **log loudly on zero-match instead of silently returning empty** (A3)
- [ ] 2.6 Adaptive scroll — MutationObserver stability check, 5 s cap (P6)
- [ ] 2.7 Delete every fixed `wait()` in the hot path; replace auth wait with signal-polling (P3, P4, P5)
- [ ] 2.8 `download-pool.ts` on **undici**: keep-alive Pool, timeouts, backoff+jitter, `AbortSignal` (P9)
- [ ] 2.9 **Unique temp paths** `{dest}/.tmp/{uuid}{ext}` + `.tmp` cleanup on start/abort (A5 — parallelism blocker)
- [ ] 2.10 `exif.worker.ts` worker pool; header-segment-only JPEG patching (P10)
- [ ] 2.11 Typed error propagation — `downloadImage` throws, orchestrator records `{url, reason, retryable}` (P11)
- [ ] 2.12 Token-bucket rate limiter (default 10 req/s, configurable) to stay polite to Behance
- [ ] 2.13 Filename templating from `organize.template` (§3.3)
- [ ] 2.14 `skipExisting` via size/HEAD check
- [ ] 2.15 **Run `npm run bench`. Compare to 0.2. Must clear the §8 gate.**

### Phase 3 — Reliability

- [ ] 3.1 Pause/resume (not just abort)
- [ ] 3.2 Resumable jobs: persist queue state so a crash/quit doesn't lose a 200-project run
- [ ] 3.3 Retry-failed-only action
- [ ] 3.4 Disk-space precheck before starting a large job
- [ ] 3.5 Graceful handling of Behance rate-limiting (429 → back off, surface "Slowing down — Behance is rate-limiting")
- [ ] 3.6 Crash reporting to local log only (no telemetry — `telemetry` is `z.literal(false)`)

### Phase 4 — UI/UX  *(starts after 1.9)*

- [ ] 4.1 Scaffold React 19 + Vite + Tailwind v4 renderer under `electron-vite`
- [ ] 4.2 Build the token layer from §6.1 (`styles/tokens.css`); light + dark, both explicit
- [ ] 4.3 Bundle Archivo Expanded / Inter Tight / JetBrains Mono as local WOFF2 — **no network font requests**
- [ ] 4.4 UI primitives: Button, Input, Textarea, Slider, Switch, Select, Toast, SlideOver (Radix-based)
- [ ] 4.5 Zustand store + typed `window.api` event subscriptions
- [ ] 4.6 **Film-strip progress rail** (§6.1 signature) — frames, states, click-to-scroll
- [ ] 4.7 Queue panel, virtualized (`@tanstack/react-virtual`)
- [ ] 4.8 Active panel: live thumbnails, throughput, ETA, connection count
- [ ] 4.9 Idle / Running / Done state machine for the main window
- [ ] 4.10 Settings slide-over **generated from the Zod schema** so it cannot drift (§6.3)
- [ ] 4.11 History screen — search, filter, re-download, CSV export
- [ ] 4.12 Errors screen with human-readable reasons + per-row retry (U4)
- [ ] 4.13 Drag-and-drop + multi-line paste recognition
- [ ] 4.14 Keyboard shortcuts + visible focus rings + full a11y pass (U7)
- [ ] 4.15 Entrance motion, gated on `prefers-reduced-motion` and `ui.reducedMotion`
- [ ] 4.16 Taskbar progress, tray menu, completion notification
- [ ] 4.17 Copy pass against §6.5 — every user-facing string
- [ ] 4.18 Screenshot both themes; self-critique against §6.1; **remove one accessory**

### Phase 5 — Packaging & release

- [ ] 5.1 Add `electron-builder`; remove the `package-win` script (B1, B2)
- [ ] 5.2 Write `electron-builder.yml` (§7.3)
- [ ] 5.3 **Decide the Chromium strategy** (§7.4). Default: bundle via `extraResources` + `PLAYWRIGHT_BROWSERS_PATH`
- [ ] 5.4 Verify `better-sqlite3` native binding through `asarUnpack` — **test in the installed app, not `npm run dev`**
- [ ] 5.5 NSIS installer target; test install → run → uninstall on a **clean** Windows VM
- [ ] 5.6 Portable target; verify `./data/` mode and that it leaves no trace in `userData`
- [ ] 5.7 Build icon set (`build/icon.ico`, all sizes) from the new identity
- [ ] 5.8 `electron-updater` + GitHub Releases channel
- [ ] 5.9 **Code-signing decision** (§7.5) — needs your input on cost
- [ ] 5.10 GitHub Actions release workflow on tag push
- [ ] 5.11 First-run experience: welcome, folder pick, optional token, browser download if strategy B
- [ ] 5.12 Rewrite README (install-first, INI instructions removed), CHANGELOG, migration note for v3 users
- [ ] 5.13 Ship `v4.0.0`

---

## 10. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Behance JSON endpoint doesn't exist / needs auth we can't get | Medium | High — halves the expected speedup | 2.3 is a timeboxed spike **before** 2.4; DOM path is retained as fallback, so worst case is "parallelism only" (~4–6×, not 8×) |
| Parallel requests trigger Behance rate-limiting or a ban | Medium | High | Conservative defaults (4 pages / 8 downloads), token-bucket limiter, 429 backoff (3.5), all user-tunable downward |
| Bundled Chromium pushes installer to ~250 MB | High | Medium | Accepted for reliability; `browser.mode: 'system'` documented for size-conscious users |
| `better-sqlite3` native module fails under asar | Medium | High | `asarUnpack`; **5.4 tests the installed build specifically**, since this always passes in dev and fails when packaged |
| Unsigned installer hits SmartScreen | High | Medium | 5.9 decision; document the workaround if we ship unsigned |
| Hashed Behance selectors break again mid-project | Medium | Medium | 2.5 centralizes them with fallbacks + loud failure |
| Scope creep across 5 phases | High | Medium | Phase gates: 2.15's benchmark and 5.5's clean-VM install are hard gates, not checkboxes |

---

## 11. Open questions for you

1. **Code signing** (§7.5) — budget for a certificate (~$200–400/yr EV, or Azure Trusted Signing ~$10/mo), or ship unsigned with SmartScreen instructions?
2. **Installer size** (§7.4) — is a ~250 MB installer acceptable in exchange for offline first-run, or prefer ~80 MB with a first-run download?
3. **Scope** — is `v4` a full rewrite as scoped here, or should Phase 2 (speed) + Phase 5 (installer) ship first as `v3.5` with the UI following?
4. **Cross-platform** — Windows-only for v4, or add macOS/Linux targets now while the builder config is being written?
5. **Design direction** (§6.1) — does "Contact Sheet" land, or do you want alternatives explored before Phase 4?
