## v3.2.0
Dec 9, 2026

3.2 makes sync trustworthy enough to leave on: a snapshot is validated before
it replaces anything, the losing side of every conflict is kept, and a newer
remote can no longer be clobbered by an older device. Around it, focus timers
learned to pause with time left over, tasks sort by priority, reminders fire
when they should, and the task row and dialogs were reworked.

### Sync (Nextcloud and WebDAV)

- A live round trip against Nextcloud now proves every data class: subtasks
  with their checked state, descriptions, priorities, categories with colour
  and emoji, due times with alarms, durations, custom lists and their order,
  recurring occurrences, and settings
- A remote snapshot is validated section by section before import. One from a
  newer schema is refused with "update this device" rather than imported and
  pushed back reduced, which would quietly delete the newer device's data
- Import runs in one transaction: a failure midway rolls back instead of
  leaving a cleared database
- Device-local settings (last day opened, first-open flag, version) survive an
  import, so a device does not skip its day rollover
- The losing side of every conflict is backed up before it is replaced, in
  both directions. Backup names carry a collision counter, so two syncs in one
  second cannot overwrite each other
- Closing the app no longer overwrites a newer remote snapshot from another
  device
- A winning interval pull reloads the window, so the next edit cannot save
  stale data over the import
- Sync commands are async, so a slow or unreachable server no longer freezes
  the window at launch or during a pull
- A Nextcloud address that names a folder writes the snapshot inside it
- A damaged remote snapshot can be overwritten from Settings. The button is
  offered only for validation errors, never for network or auth failures

### Removed

- Dropbox. Nextcloud and generic WebDAV remain. A credentials file written by
  an older build reads as "not configured" instead of failing on every tick

### Focus timers

- A used-up timer pauses instead of stopping: the work stays banked and the row
  keeps its clock
- The row offers more time (+5, +10, +15, +30 minutes or a typed duration) and
  resumes the run with the new planned length
- Restarting a running task keeps its elapsed time; clock and progress are
  clamped to sane values

### Sorting and reminders

- Tasks sort by priority, driven by one flag
- Completed tasks sink only when that is configured; legacy null flags no
  longer float tasks to the top
- Reminders fire only for a real date and a valid HH:mm time, and editing the
  time re-alerts because the due time is part of the dedupe key
- Focus mode keeps the running row visible above the dim layer, and the hover
  panel flips to stay on screen without covering the row

### Interface

- The task row is one text column: metadata and controls float at its right,
  so a wrapped title uses the full width, and hovering expands a clipped title
- Subtask progress stays in the row and opens the checklist
- Nested dialogs stack: each one recedes under the dialog opened on top of it
- Select controls match the outlined buttons instead of the browser widget
- The clear-data button carries a real danger tint
- A cached notification sound plays immediately instead of waiting for
  `canplaythrough`

## v3.1.0
Dec 6, 2026

3.1 turns the planner from "days and lists" into something you can organise
around meaning. Tags became categories — one per task, shared between the
calendar and custom lists, with a colour and an emoji — and the surrounding
interface was reworked until it stopped getting in the way.

### Categories replace tags

- One category per task instead of free-form tags: a shared, ordered library of
  name, colour and emoji that both day lists and custom lists draw from
- A dedicated category dialog: name, emoji and colour with a live preview of
  the chip. Used when assigning from the task dialog and when managing the
  library in Settings
- Emoji are chosen from a curated, in-repo collection behind a compact,
  scrollable popover — no dependency, and no typing an emoji
- Categories can be renamed, recoloured and deleted. Deleting asks first, then
  detaches the category from tasks **and** from recurring-event templates, so a
  later series edit cannot resurrect a deleted id
- Duplicate and empty names are rejected at creation
- Category chips carry their colour through to the task row and the print
  stylesheet

### Recurring events and the calendar

- Editing a repeating event syncs every occurrence, including days not
  currently loaded and occurrences in the past. Subtask check state is
  preserved per instance by position
- The calendar highlights the day you are actually viewing, instead of only
  marking today

### Task dialog

- A kebab menu (`Task menu`) now holds copy, change date, duplicate, remove and
  remove-all-occurrences, leaving the header for time, alarm, recurrence and
  category
- Header controls are split: time, alarm, recurrence and category flush left
  where the empty space was; priority and the menu on the right
- "Change date" opens its own small dialog with a date input or a custom-list
  selector
- Priority lost its text label and its colour dot; low priority is green
- Search matches descriptions and subtasks of a task, scoped to their own task

### Searching

- A command palette (`Ctrl+K`) that searches task text, descriptions,
  categories and subtasks, and opens the real task
- Search is **experimental and off by default**: a new Experimental settings
  tab gates both the sidebar button and the `Ctrl+K` shortcut

### Interface sounds

- Synthesised interface cues for completing, un-completing, adding, deleting
  and dropping a dragged item. No audio files: the bundle costs zero bytes
- Toggle in Settings → Experimental → Interface sounds
- Dark, soft mallet timbre: two or three partials under a lowpass, 30 ms
  onsets and 165–505 ms decays, through a generated convolution reverb, so the
  cues read as produced rather than as beeps
- Each cue is rhythmically distinct, since rhythm — not loudness — is what
  listeners use to tell cues apart; the whole set sits inside a 6 dB band at
  standard system-UI level
- A reorder cue plays on **every** drop; there is no rate limit

### Configuration and data safety

- Settings keys added by a newer release are filled from their documented
  defaults when an older database is read, so an upgrade cannot silently
  disable a default-on feature. Both the Rust store and the browser build do
  this, and the result is persisted
- Category deletion detaches rather than cascades: tasks are never lost

### Removed

- Tag-based filtering is gone from 3.1.0: the filter bar, its store state, the
  across-list dimming and its end-to-end tests. Categories and search cover the
  same need without a persistent filter that could outlive its tag

### Documentation

- A new About dialog: what the project is and a credit line to WeekToDo
- README: About section, release badges, install table and release process
- GitHub: issues open to everyone, refreshed topics, and issue templates that
  point at a label that actually exists

### Under the hood

- Series synchronisation lives in the data layer as a single sweep over the
  template id, rather than in each UI caller
- Interface cues are a data table shared by the player and the test suite, and
  the suite renders each cue offline to assert its loudness band, brightness,
  attack time and rhythmic distinctness

## v3.0.0
Dec 5, 2026

Vertea 3.0 is a ground-up rewrite of the app on Tauri 2, Rust and SQLite. The
Electron shell, Vue CLI/webpack toolchain, Vuex store and Bootstrap styling are
gone; every feature of 2.2 was ported and the desktop app is now a single 23 MB
binary with a 7.7 MB Linux installer, down from 260 MB and 80 MB.
