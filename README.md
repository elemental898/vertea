# Vertea | Open-Source Weekly Planner

![License](https://img.shields.io/badge/license-GPLv3-blue)
[![vue3](https://img.shields.io/badge/vue-3.x-brightgreen.svg)](https://vuejs.org/)
[![Tauri](https://img.shields.io/badge/tauri-2.x-24C8DB.svg?logo=tauri&logoColor=white)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/rust-1.77%2B-000000.svg?logo=rust&logoColor=white)](https://www.rust-lang.org/)

Vertea is a free, open-source weekly planner focused on privacy. Schedule your tasks and
projects with to-do lists and a calendar. Cross-platform: Windows, macOS, and Linux.
A browser build is available too.

> **About this project.** Vertea is a community remaster of the excellent
> [WeekToDo](https://github.com/manuelernestog/weektodo) by Manuel Ernesto — a personal side
> project, refreshed and rebranded, built with the help of AI coding tools. All credit for the
> original app belongs to its author; Vertea exists to keep evolving the app for everyone.
> Licensed under the GPL, same as upstream.

![Vertea](public/icon.png)

## Features

- Cross platform (Windows, macOS, Linux) and web
- Light/dark mode
- Custom to-do lists
- Drag and drop
- Multi-language
- Sub-tasks
- Markdown support
- Customizable interface
- Local-first storage — your data stays on your machine, in a local SQLite database
- Task colors and scheduled times
- Recurring tasks
- Notifications and reminders
- Import/export of legacy `.wtdb` backups

## Tech stack

Tauri 2 + Vue 3 + TypeScript + Vite + Rust + SQLite + Tailwind CSS + Reka UI + Phosphor Icons.

The desktop shell is Rust (`src-tauri/`): SQLite persistence, legacy backup import/export,
recurring-event storage, tray icon, autostart and notifications. The UI (`src/`) is Vue 3 in
TypeScript; all data access goes through a typed command layer (`src/lib/db.ts`) that talks to
Rust over Tauri IPC, or to `localStorage` when running in a browser.

## Rewrite: before and after

Vertea was rewritten from Electron + Vue CLI/webpack to Tauri 2 + Rust + Vite. Numbers were
measured on the same Linux x64 machine (Node 22.22.1, Rust 1.100.1):

| Metric | Before (Electron 25 + Vue CLI 4) | After (Tauri 2 + Vite 7) | Change |
| --- | ---: | ---: | ---: |
| Web build (`npm run build`) | 18.08 s | 9.13 s | −49% |
| Peak build RSS | 742 MB | 746 MB | ~0% |
| JavaScript bundle | 1,433 KB (424 KB gzip) | 853 KB (272 KB gzip) | −40% |
| CSS bundle | 348 KB | 25 KB | −93% |
| `dist/` output | 7.5 MB | 1.7 MB | −77% |
| Desktop app (unpacked) | 260 MB | 23.0 MB (single binary) | −91% |
| Linux installer (`.deb`) | 80 MB | 7.67 MB | −90% |
| Installed npm packages | 978 | 112 | −89% |
| `node_modules` | 745 MB | 299 MB | −60% |
| Source lines (frontend/backend) | 8,965 (Vue/JS/SCSS) | 3,680 (TS/Vue) + 1,096 (Rust) = 4,776 | −47% |
| Runtime npm dependencies | 23 | 10 | −57% |
| Automated tests | 0 (`npm test` was `echo success`) | 22 unit + 5 e2e + 7 Rust = 34 | +34 |

What changed in practice:

- **A tenth of the desktop footprint.** Tauri uses the operating system's WebView instead of
  shipping Chromium and Node: the Linux installer went from 80 MB to 7.67 MB.
- **Faster, smaller web build.** Vite + Tailwind replace webpack + Bootstrap: the JS bundle is
  ~40% smaller and CSS ~93% smaller.
- **Real persistence.** Data moved from IndexedDB plus `localStorage` blobs to a transactional
  SQLite database with normalized tasks, subtasks, lists and repeating events. Old
  `.wtdb` backups still import, and export keeps the legacy format for round-tripping.
- **Types and tests.** TypeScript across the UI, `vue-tsc` in CI, and the app finally has a
  test suite (Vitest, Playwright, `cargo test`).
- **Rust desktop integration.** Tray icon, close-to-tray, autostart, notifications, window
  state and single-instance handling are implemented in the Rust shell.

Build RSS is flat: most of it is `vue-tsc` type-checking, which the old build did not run at all.

## Roadmap

- Touch mode
- Mobile version
- Sync across devices
- Workspaces
- Themes

## Contributing

Vertea is open-source and contributions are very welcome! This is a community project —
grab an issue, fix a bug, improve a feature, or translate the app into your language.

- **Bugs & feature ideas:** open an issue on this repo
- **Code:** fork, branch, PR — keep changes focused; `npm run lint` should pass
- **Translations:** base file is [`src/i18n/locales/en.json`](src/i18n/locales/en.json) —
  copy it, translate, and PR the new file named with your
  [language code](https://gist.github.com/Josantonius/b455e315bc7f790d14b136d61d9ae469)
- **Sponsoring:** Vertea accepts no sponsorships. If the app is useful to you, please support the
  [original WeekToDo project](https://github.com/manuelernestog/weektodo) instead

Read [CONTRIBUTING.md](CONTRIBUTING.md) for more details.

## Build from source

Prerequisites: Node.js 20+, npm, the Rust toolchain, and the
[Tauri system dependencies](https://tauri.app/start/prerequisites/) for your platform.

```bash
npm install
npm run dev          # web version (Vite, http://localhost:1420)
npm run tauri:dev    # desktop version
npm run tauri:build  # production desktop bundle
```

Tests:

```bash
npm test                              # Vitest unit tests
npx playwright install chromium       # once
npm run test:e2e                      # Playwright end-to-end tests
cd src-tauri && cargo test            # Rust backend tests
```

## Data

The desktop app stores everything in `vertea.db` (SQLite) inside the platform app-data
directory. The web build keeps the same data model in `localStorage`. Use
**Settings → Data** to export a backup or import one from an older Vertea/WeekToDo install.

## Credits

- **[WeekToDo](https://github.com/manuelernestog/weektodo)** by Manuel Ernesto — the app this
  project is built on. Visit [weektodo.me](https://weektodo.me) and support the original.
- Vertea contributors — improvements, fixes, and this remaster.

## License

GPL-3.0 — see [LICENSE](LICENSE). Vertea is a fork of WeekToDo and inherits its GPL license.
