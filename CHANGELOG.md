# Changelog

## 4.0.0

Full rearchitecture. See `plans/bedownloader-v4-rearchitecture.md` for the
complete rationale; summary below.

### Speed
- Parallel scraping (N Playwright pages on one shared browser context) and
  parallel downloading (undici connection pool), independently
  back-pressured instead of one project/image at a time.
- Removed every fixed sleep from the download path (500ms/image,
  2s/project, 20s after auth, three 1s waits at launch).
- Adaptive page-scroll instead of a fixed 50-consecutive-bottom-hit loop.
- Attempts Behance's embedded JSON page state before falling back to DOM
  scraping, when enabled in settings.

### Reliability
- Real cancellation (AbortController) instead of a polled boolean flag.
- Typed download errors surfaced to the UI instead of swallowed.
- Pause/resume, retry-failed-only, disk-space precheck before a large job.
- A crash or force-quit mid-job is recoverable on next launch.
- 429 responses back off distinctly from generic server errors.
- Crash/error logging to a local log file.

### Config & data
- Settings moved from a hand-edited `config.ini` to an in-app, schema
  validated settings screen. Existing v3 config is migrated automatically.
- History moved from a flat, whole-file-rewritten text file to SQLite —
  searchable, exportable to CSV, and no longer prone to corruption from
  mixed line endings.
- The Behance auth token is now encrypted at rest instead of sitting in
  plaintext in a file the app told you to hand-edit.
- Settings/history/logs now live in the correct per-user Windows location,
  so they survive an installed (Program Files) deployment.

### Security
- `contextIsolation` and `sandbox` enabled; the renderer talks to the main
  process only through a narrow, typed API — no more full Node access in
  the UI.
- Strict Content-Security-Policy.

### UI
- Full React rewrite: live per-project progress, a queue/history/errors
  screen, drag-and-drop and multi-line paste, keyboard shortcuts, taskbar
  progress, tray controls, and a completion notification.

### Packaging
- Real Windows installer (NSIS) with a Start Menu entry and uninstaller,
  plus a portable build. Auto-update against GitHub Releases.

## 3.0.0 and earlier

See git history.
