BeDownloader
===

Bulk image downloader for Behance URLs (projects, moodboards, profiles, likes, modules).\
Built with Electron, React, Playwright and undici.

## Features

* Parses provided URLs, finds projects, and downloads all images from those projects.
* Downloads full-size original images where available.
* Writes project metadata into downloaded JPEGs (EXIF).
* Keeps a searchable history of every downloaded project (SQLite), with CSV export.
* Skips a project automatically if it's already in history.
* Runs 4 pages / 8 downloads at once by default (configurable) instead of one at a time.
* Settings, history, and errors are all in-app — no config file to hand-edit.

## Install (Windows)

Download `BeDownloader-Setup-<version>.exe` from the
[latest release](https://github.com/ViRT1ST/BeDownloader/releases/latest) and run it.
It installs per-user (no admin rights needed), adds a Start Menu entry, and
auto-updates on launch.

A portable build (`BeDownloader-<version>-portable.exe`) is also published for
anyone who'd rather not install — it writes its settings next to the `.exe`
instead of your user profile.

> **Note on SmartScreen:** builds are not yet code-signed, so Windows may warn
> before the first run. Click "More info" → "Run anyway" to proceed.

## Settings

Everything that used to require hand-editing `settings/config.ini` is now in
the app itself — open the gear icon (or press `Ctrl+,`) for download
concurrency, organization/filename template, Behance options, browser
source, and appearance. Settings live in your Windows user profile
(`%APPDATA%\BeDownloader\config.json`), not in the install folder.

## Adult / NSFW content

Adult-flagged projects require your own Behance session token to access.

1. Log into your Behance account in a browser.
2. Open Chrome DevTools (`Ctrl+Shift+I`) → Application → Local Storage,
   and copy the token value (see [screenshot](screenshots/token_from_chrome.png)).
3. In BeDownloader, open Settings and paste the token into the auth field.

The token is encrypted at rest (Windows DPAPI via Electron's `safeStorage`)
— it's never stored in plaintext.

## Building from source

```
1. Install Node.js 20+ and bun.
2. Clone the repository.
3. bun install
4. bunx playwright install chromium
5. bun run dev        # launch in development
6. bun run build       # production build (out/)
7. bun run release:win # packaged installer (release/) — requires step 4 first
```

## Development

```
bun run test        # unit tests
bun run typecheck    # main + renderer
bun run lint         # eslint
bun run bench        # engine benchmark harness (needs real Behance URLs in bench/fixtures.json)
```

## Migrating from v3

On first launch, an existing `settings/config.ini` from a v3 install is
automatically read, converted to the new settings format, and archived as
`settings/config.ini.v3-migrated`. Your download history (`settings/history.txt`)
is imported into the new SQLite history the same way.
