# Vertea | Open-Source Weekly Planner

![License](https://img.shields.io/badge/license-GPLv3-blue)
[![vue3](https://img.shields.io/badge/vue-3.x-brightgreen.svg)](https://vuejs.org/)
![Electron](https://img.shields.io/badge/electron-25.x-47848F.svg?logo=electron&logoColor=white)

Vertea is a free, open-source weekly planner focused on privacy. Schedule your tasks and
projects with to-do lists and a calendar. Cross-platform: Windows, macOS, and Linux.

> **About this project.** Vertea is a community remaster of the excellent
> [WeekToDo](https://github.com/manuelernestog/weektodo) by Manuel Ernesto — a personal side
> project, refreshed and rebranded, built with the help of AI coding tools. All credit for the
> original app belongs to its author; Vertea exists to keep evolving the app for everyone.
> Licensed under the GPL, same as upstream.

![Vertea](public/icon.png)

## Features

- Cross platform (Windows, macOS, Linux)
- Light/dark mode
- Custom to-do lists
- Drag and drop
- Multi-language
- Sub-tasks
- Markdown support
- Customizable interface
- Local-first storage — your data stays on your machine
- Task colors and scheduled times
- Recurring tasks
- Notifications and reminders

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
- **Translations:** base file is [`src/assets/languages/en.json`](src/assets/languages/en.json) —
  copy it, translate, and PR the new file named with your
  [language code](https://gist.github.com/Josantonius/b455e315bc7f790d14b136d61d9ae469)
- **Sponsoring:** Vertea accepts no sponsorships. If the app is useful to you, please support the
  [original WeekToDo project](https://github.com/manuelernestog/weektodo) instead

Read [CONTRIBUTING.md](CONTRIBUTING.md) for more details.

## Build from source

Prerequisites: Node.js (v18+ works with the legacy OpenSSL flag), npm.

```bash
npm install
npm run electron:serve    # dev mode
npm run electron:build    # production build (dist_electron/)
```

On Node 17+ use `NODE_OPTIONS=--openssl-legacy-provider` (the Vue CLI 4 / webpack 4 toolchain
needs it).

## Credits

- **[WeekToDo](https://github.com/manuelernestog/weektodo)** by Manuel Ernesto — the app this
  project is built on. Visit [weektodo.me](https://weektodo.me) and support the original.
- Vertea contributors — improvements, fixes, and this remaster.

## License

GPL-3.0 — see [LICENSE](LICENSE). Vertea is a fork of WeekToDo and inherits its GPL license.
