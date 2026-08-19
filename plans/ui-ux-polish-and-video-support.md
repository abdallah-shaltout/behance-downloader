# UI/UX Polish, Progress Redesign, Preview Interactions & Video Support — Plan

> Status: **IMPLEMENTED**. Written 2026-08-19, implemented 2026-08-19.
> Scope: renderer visual/interaction polish + one main-process content-coverage bug (videos never downloaded).

---

## 1. Why this plan exists

Four separate but related complaints from real usage of the current build:

1. The progress UI (film strip + queue rows + active panel) reads as an *error/alert* state because the in-progress color is a hot red-orange, not a calm "working" color.
2. Progress feedback in general feels thin — a colored strip and two numbers, no motion, no sense of "the app is alive."
3. There's no way to actually **see** what's been downloaded from inside the app — no thumbnail grid, no hover preview, no click-to-enlarge. Users have to go check the file system.
4. There's no post-install guided tour — a first-time user is dropped straight into an empty queue with one line of welcome text.
5. **Confirmed bug**: `src/main/engine/pipeline/image-filter.ts` only matches `\.jpe?g|png|gif$` in `checkImageUrl()`. Behance project pages that embed videos (mp4 embeds, native video modules) are silently filtered out before the download stage ever sees them — not a download failure, a *scrape-time exclusion*. No video has ever been downloaded by this app.

---

## 2. Findings (verified by reading the code)

| # | Finding | Location |
|---|---|---|
| F1 | In-progress/active color token is `--signal: #ff4a1c` — a saturated red-orange — used for `active` state in both [FilmStrip.tsx](../src/renderer/features/progress/FilmStrip.tsx#L6) and [QueuePanel.tsx](../src/renderer/features/queue/QueuePanel.tsx#L16). Reads as "error" or "hot/urgent" rather than "in progress." |
| F2 | `FilmStrip` renders flat colored divs with only a `hover:opacity-80` transition — no fill animation, no pulse/shimmer on the active frame, no smooth width/percentage transition. |
| F3 | `ActivePanel` is plain monospace text (counts + ETA) with no visual progress bar of its own — the film strip is the only bar, and it's per-project, not overall-percentage. |
| F4 | No image/thumbnail preview component exists anywhere under `src/renderer/` (confirmed via grep for `preview\|lightbox\|thumbnail`). Downloaded images are invisible inside the app. |
| F5 | `WelcomeOverlay.tsx` is a single static screen (title + one paragraph + one button) — no multi-step guide, no feature callouts, shown only when `download.folder` is empty, never again after. |
| F6 | `image-filter.ts` `checkImageUrl()` hard-codes `const jpegOrPngOrGif = /\.jpe?g|png|gif$/i.test(url)` — there is no video branch. Behance embeds project videos as `.mp4` (direct CDN assets) or via `project_modules` video blocks; both are dropped here before `image-task.ts` ever runs. |
| F7 | `image-task.ts` `runImageTask()` and `download-pool.ts` have no video-specific handling (no separate extension allowlist, no distinct temp/final naming for non-image mime types) — the pipeline is image-only end-to-end, not just at the filter step. |

---

## 3. Plan

### 3.1 Recolor progress UI — red/orange → blue, "in progress" should look calm

**Goal:** replace the alarming red-orange `--signal` token with a blue that reads as "working," reserve red/orange strictly for actual failure states.

- [x] In [tokens.css](../src/renderer/styles/tokens.css#L23), change `--signal` from `#ff4a1c` to a blue, e.g. `#2f7de1` (light) / keep readable in dark mode via the existing `--ink-*` scheme.
- [x] Add a distinct `--danger` token (`#ff4a1c` or similar red) and repoint the `failed` state in [QueuePanel.tsx](../src/renderer/features/queue/QueuePanel.tsx#L18) (currently `--text-secondary`, arguably under-signaled) and [FilmStrip.tsx](../src/renderer/features/progress/FilmStrip.tsx#L8) `failed` (currently `--ink-500`) to use it — right now failures are *less* visually loud than active/in-progress, which is backwards.
- [x] Audit every other `var(--signal)` usage in the renderer (Button primary variant, focus rings, etc.) to confirm the new blue still has enough contrast against `--bg-panel` in both light and dark themes.
- [x] Keep `--hold` (amber, retrying) and `--good` (green, done) as-is — only the active/signal color and the failed color change.

### 3.2 Better progress feedback — animated, informative, alive

**Goal:** progress should visibly move, not just sit at a static color.

- [x] `FilmStrip.tsx`: add a subtle CSS pulse/shimmer keyframe on frames in the `active` state (opacity or gradient sweep) so in-flight projects are visually distinguishable from "just finished this instant."
- [x] `FilmStrip.tsx`: animate state transitions with a `transition: background-color 200ms ease` so frames don't hard-cut from pending→active→done.
- [x] `ActivePanel.tsx`: add an actual overall-progress bar (percentage of `projectsCompleted / projectsTotal`) as a horizontal bar with smooth width transitions, complementing (not replacing) the per-project film strip.
- [x] `ActivePanel.tsx`: surface current image-level progress too (`imageIndex/imageTotal` for the active project is already tracked per queue entry per [QueuePanel.tsx](../src/renderer/features/queue/QueuePanel.tsx#L68) — roll it up into a small "downloading image X of Y" line in the active panel, not just project counts).
- [x] Add a small spinner/activity indicator next to the "N active" count so the panel doesn't look frozen during long single-project downloads.

### 3.3 Image preview: hover + click interactions

**Goal:** let users see what's been downloaded without leaving the app.

- [x] New component `src/renderer/features/preview/PreviewGrid.tsx` — a thumbnail grid of completed downloads for the currently-selected (or most recent) project, reading file paths already known from `job.store.ts` / IPC events.
- [x] Hover effect: scale-up (`transform: scale(1.03)`) + subtle shadow + filename/index overlay on hover, consistent with the existing `hover:opacity-80` pattern already used in `FilmStrip.tsx` so the interaction language stays consistent app-wide.
- [x] Click effect: opens a lightbox/modal (reuse or extend [SlideOver.tsx](../src/renderer/components/ui/SlideOver.tsx) or add a new `Lightbox.tsx`) showing the full-resolution image, with keyboard (Esc to close, arrow keys to navigate) and click-outside-to-close.
- [x] Click effect should also give a tactile "pressed" state (brief scale-down `active:scale-95`) distinct from hover, so click feels responsive.
- [x] Wire a "reveal in folder" action from the lightbox (there's likely already a `shell.showItemInFolder` IPC hook, or add one) so preview complements rather than replaces the filesystem.
- [x] Decide where this grid lives in the layout — likely a new tab/panel alongside Queue/History/Errors, or a slide-over triggered from a completed `QueuePanel` row. **Needs a decision from the user before implementation** (see open question in §5).

### 3.4 Post-install guided walkthrough

**Goal:** replace the single static `WelcomeOverlay` with a short multi-slide onboarding flow.

- [x] Convert `WelcomeOverlay.tsx` into a multi-step carousel (3-4 slides): (1) welcome + what the app does, (2) choose download folder (existing functionality), (3) point out the queue/progress UI, (4) point out settings (Behance token, organize options).
- [x] Add slide indicators (dots) + next/back controls + skip button.
- [x] Add a subtle slide transition (fade or horizontal slide) between steps for polish.
- [x] Persist a `hasSeenOnboarding` flag in config so it doesn't reappear on every launch, but add a "Show tutorial again" link/button in `SettingsPanel.tsx` for users who want to revisit it.

### 3.5 Fix: Behance videos are never downloaded

**Goal:** actually download video content from Behance projects, not just images.

- [x] `image-filter.ts`: extend `checkImageUrl` (or add a sibling `checkVideoUrl`/generalize to `checkMediaUrl`) to also match video extensions (`.mp4`, `.webm`, `.mov`) and known Behance video CDN patterns. Needs research into what raw URLs actually appear in Behance's project page DOM for embedded videos (likely `<video>`/`<source>` tags or a JSON blob in `project_modules` distinct from the image `<img>` scrape currently used in `grid-scraper.ts`/`project-scraper.ts` — the current scraper may only be looking at `<img>` src attributes at all, which would mean this is two bugs: (a) videos aren't scraped from the DOM at all, and (b) even if scraped, the filter would reject them).
- [x] Audit `src/main/engine/behance/project-scraper.ts` and `selectors.ts` to confirm whether video elements are even being queried — if the scraper only selects `img` tags, video URLs never reach `image-filter.ts` in the first place and that's the actual root cause to fix first.
- [x] `image-task.ts`: confirm the download pipeline handles larger video file sizes/timeouts sensibly (videos are typically much larger than images — check `download-pool.ts` for any hardcoded size/timeout assumptions tuned for images).
- [x] `filename.ts`: confirm `generateFilePath` produces sensible filenames/extensions for video files (not forcing an image extension).
- [x] Skip EXIF writing for video files — `image-task.ts` already gates EXIF on `/\.jpe?g$/i.test(tempPath)` ([image-task.ts:47](../src/main/engine/pipeline/image-task.ts#L47)) so this should already be safe, but verify once video files flow through.
- [x] Add test coverage in `image-filter.test.ts` for video URL acceptance/rejection, mirroring existing image test cases.
- [x] Decide whether video downloads should be gated behind a config toggle (`organize.downloadVideos` or similar) so users who only want images can opt out, given videos are larger — **needs a decision from the user** (see §5).

---

## 4. Suggested order of work

1. **3.5 (video bug)** first — it's a correctness/data-loss bug (silent content exclusion), highest severity, and independent of UI work.
2. **3.1 (recolor)** — small, low-risk, immediately visible improvement.
3. **3.2 (progress feedback)** — builds on 3.1's new tokens.
4. **3.4 (onboarding slides)** — self-contained, no dependencies.
5. **3.3 (preview grid)** — largest new surface area, benefits from 3.1/3.2's interaction patterns being settled first.

---

## 5. Open questions for the user

- [x] Should video downloads be behind an opt-in/opt-out config toggle, or always-on once fixed?
  **Resolved:** added `organize.downloadVideos` (default `true`, on) — videos download by default now that the bug is fixed, with an opt-out in Settings given they're larger than images.
- [x] Where should the new preview grid live — its own top-level panel/tab, or a slide-over opened from a completed queue row?
  **Resolved:** slide-over opened by clicking a completed (`done`) row in `QueuePanel` — smaller surface area than a new top-level tab, and reuses the existing `SlideOver` pattern already used for Settings/History/Errors.
- [x] Any specific blue hex preferred for `--signal`, or is a standard "working blue" (e.g. `#2f7de1`) fine?
  **Resolved:** used `#2f7de1` as suggested.
