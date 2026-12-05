## v3.1.0
In development

- Tags and filters: tag any task, click a tag to narrow the whole planner across every list, and sort by priority
- New About dialog: description of the project and a credit line for WeekToDo
- GitHub repository: issues enabled for everyone, refreshed topic tags and
  issue templates (the old ones pointed at a label that never existed)
- README: new About section, release badges, install table and release process

## v3.0.0
Dec 5, 2026

Vertea 3.0 is a ground-up rewrite of the app on Tauri 2, Rust and SQLite. The
Electron shell, Vue CLI/webpack toolchain, Vuex store and Bootstrap styling are
gone; every feature of 2.2 was ported and the desktop app is now a single 23 MB
binary with a 7.7 MB Linux installer, down from 260 MB and 80 MB.

### New foundation

- Tauri 2 + Rust shell with a native SQLite store; the web build keeps the same
  data model in `localStorage` behind one typed command layer
- Vue 3 + TypeScript + Vite UI on Tailwind CSS 4, Reka UI and Phosphor Icons
- Light and dark themes rebuilt on CSS variables, including the print stylesheet
- Installer targets: `.deb`, `.rpm`, AppImage, `.dmg`/`.app`, NSIS `.exe`

### Features ported from 2.2

- Week calendar with a date-picker popover, sidebar and custom to-do lists
- Drag and drop for tasks, subtasks and lists, with live landing gaps
- Task details: markdown descriptions, subtasks, colors, time and alarm, and
  recurring rules
- Recurring events (daily, weekly, monthly, yearly, custom weekdays) generated
  into the day lists
- Welcome wizard, tips, about, donate, settings and a print stylesheet
- Import and export of legacy `.wtdb` backups, including 2.x repeating events
- 18 languages (ar, de, en, es, fr, he, hi, it, ja, ko, pl, pt, ru, tr, uk, vi,
  zh-CN, zh-TW)

### Desktop integration

- Tray icon with a localized menu, close-to-tray and single-instance handling
- Autostart support, native notifications and per-day reminder timers
- Window size/position is remembered between launches

### Fixes and polish

- List, sidebar and dialog behavior now matches the 2.2 UI
- Sidebar date ids normalized; the week view guards against missing lists
- Task drag and drop is stable: list drags no longer scroll the week, hover
  cards stay inert while an item is held, only the landing slot is highlighted,
  and a slot chosen between completed and active rows is kept
- Renaming a custom list spans the whole header; untitled lists are discarded
- Long-press hold threshold and pointer capture tuned for touch and mouse

### Under the hood

- Removed Electron, Vuex, Bootstrap, moment, IndexedDB and the Vue CLI/webpack
  build; the web build is now `vite build` behind `vue-tsc --noEmit`
- Test suite added where there was none: Vitest unit tests, Playwright
  end-to-end tests, and `cargo test` for the Rust store
- Release builds run on GitHub Actions for Linux, macOS and Windows


## v2.2.0
Feb 14, 2024

- Adding Print and Export PDF Feature
- Adding new sidebar submenu
- To-do detail view textarea with dynamic height
- Adding Rebranding
- Using Sentry for error handle
- Fixing move old tasks to current day
- Adding recurring task filter
- Adding Month days recurring tasks
- Fixing typos and improving translations
- Adding Hindi, Vietnamese and Hebrew
- Adding Docker config To run the development web version
- Moving CI/CD to Github Actions


## v2.1.0
Jun 3, 2023

- Fixing Bugs
- Improving app performance
- Refactoring config menu
- Adding new colors to tasks color picker
- Upgrading all tech stack libraries
- Adding new repeating event option for custom weekdays selector
- Improving splash screen
- Adding sent subtask to bottom on complete setting
- Todo Description markdown link now redirect to external link in web browser
- Adding week start on monday setting
- Improving Chinese and Russian languages
- Close todoModal with Escape Key


## v2.0.0
Nov 24, 2022

- Adding telemetric system
- Adding custom list columns count setting
- Adding compact and expanded view settings
- Calendar start in today date if old items move automatically
- Adding new task list action
- Fixing Bugs
- Moving changelog, contributors, and support us views to web site
- Creating New Website
- Changing license to GNU GPL 3
- Adding Weekdays to recurrent events
- Adding Automatic Reorder Task Option
- Adding Setting to start week Yesterday
- Creating new Behavior Setting Menu
- Adding time to Copy task list action
- Improving contrast for old items/ checked tasks
- Raplacing name WeekToDo for WeekToDo
- improving dark theme switchers btn
- Adding details to recurrent events frecuency

## v1.9.0
Jul 28, 2022

- Disabling temporary offline version for browser for compatibility problems
- Changing Dynamically Tray menu language
- New setting for change Tray icon color
- Adding blur effect to windows background
- Adding exporting message
- Adding background image when no option selected in main view
- Adding clickable links for task texts
- Tasks details dynamic position
- Task details now show over center separator
- Adding Korean language
- Compacting sidebar
- Adding copy list to clipboard option
- Fixing initial notification bug
- Fixing importing bug from old versions
- Fixing edit task in main view bug
- Fixing bug for adding new task on the bottom of the list
- Fixing welcome modal layout bug
- Fixing problem with initial version notifications
- Fixing bug in subtask reorder in main view

## v1.8.5
Jul 08, 2022

- Fixing incompatible style option for Firefox
- Hiding zoom option for Firefox
- Fixing initial load bug for old task and notifications
- Adding view for swap custom lists
- Adding option to quickly maximize / restore main panels
- Adding undo options for remove tasks
- Adding confirmation modal for remove repeating events
- Improving list headers style
- Adding menu to list headers
- Adding option to Reorder tasks lists
- Adding option to Clear tasks lists
- Adding offline availability for web browser
- Adding option to install app from browser
- Fixing bug in automatic movement of old tasks

## v1.8.0
Jun 27, 2022

- Adding repeating tasks
- Adding repeating tasks view
- Fixing todo lists length when the column grows
- Improving listing performance
- Restyling Modal components
- Restyling To-do hover efect
- Fixing bug moving to-do to date in modal
- Building .Pacman format app for arch distributions
- Adding option for move automatically old tasks
- Moving checked tasks to the bottom of the list
- Showing contribute modal after 7 days of use
- Improving contribute modal
- Fixing Config menu sync with welcome modal
- Adding importing alert

## v1.7.0
Apr 09, 2022

- Open task detail with middle click
- Opening app automatic on startup
- Adding app tray system
- Closing app in background
- Improving windows position function
- Refactoring Config Menu UI
- Adding Notification Options
- Adding Reset Data Option
- Fixing bug in task clock icon
- Adding notification on Startup
- Adding custom sound to notification
- Improving donate view
- Minior UI improvment
- Adding notifications to task
- Adding data clear confirmation modal
- Fixing traditional Chinese
- Adding simplified Chinese translation
- Bulding PKG for MacOS

## v1.6.1
Feb 17, 2022

- Fixing major bug in modal detail sub-task field edit action
- Fixing minors bugs
- Adding time to task detail
- Adding time to task item in main view

## v1.6.0
Feb 06, 2022

- Edit release
- Delete release
- Fixing problem with Polish languages selection
- Adding color picker
- Adding circles and checked circles to tasks
- Fixing problem with calendar for Arabic, Polish and Italian
- Refactoring donate View
- Adding social links to about view
- Refactoring Contributor Modal
- Adding Sponsor Modal
- Adding Collaborator Modal
- Adding Contributor / Sponsor web page
- Adding Sponsors to Main Website
- Adding Sponsors to Splash Screen

## v1.5.0
Jan 03, 2022

- Adding Arabic, Italian and Polish languages
- Adding contributors section
- Fixing style problems in task details
- Adding duplicate and remove task in details form
- Redirecting to new Domain Name
- Updating contribute section

## v1.4.0
Sep 17, 2021

- Fixing drag and drop error on task quick editing
- Adding details to tasks
- Adding sub-tasks
- Creating sub-task drag and drop
- Introducing MarkDown to task Notes
- Adding Honney Badger for exception capture

## v1.3.0
Jul 27, 2021

- Fixing Germany errors
- Adding setting to hide Calendar
- Adding setting to change columns count
- Adding setting to change view zoom
- Fixing columns align bug
- Fixing drag and drop bug
- Adding Resizable view divider
- Resizable view divider double click set size to default

## v1.2.0
Jul 02, 2021

- Performance improvements
- Fixing bugs
- Implementing macOS compatibility
- Generating macOS desktop application
- Adding Sponsor space in splash screen
- Updating Contribute View
- Configuring continuous integration and continuous deployment tool for futures release

## v1.1.0
May 17, 2021

- Adding smooth animations
- Adding animation to drag and drop
- Refactoring donation menu
- Refactoring about view
- Adding changelog view
- Adding check for update option for desktop version
- Improving User Interface elements
- Adding Germany languag

## v1.0.0
Apr 02, 2021

- Initial release