# Sync

Vertea keeps every device on the same data by storing one snapshot file in a
folder you control: Nextcloud, any generic WebDAV server, or Dropbox. Nothing
leaves your machine except that file, and the credentials are stored outside the
database so a snapshot never carries secrets.

## What syncs

Everything the app persists: tasks and subtasks, descriptions, priorities,
categories, due times and reminders, durations and a timer in progress, custom
lists and their order, recurring events and per-day occurrences, settings and
the look of the app. `a_round_trip_carries_every_data_class` in
`src-tauri/src/sync.rs` pushes one of every class from one database and asserts
each arrives intact in a second one.

Two things intentionally do **not** sync:

- **Credentials.** They live in the app's data directory (`sync.json`), never
  in the database, so a snapshot can be shared between installs safely.
- **Device-local settings.** `lastDayOpened` (drives the "move old tasks"
  start-of-day behaviour) and `firstTimeOpen` (the welcome modal) belong to the
  machine you are sitting at. A snapshot from another device cannot reopen your
  welcome screen or replay a day rollover.

## Setting it up

Open **Settings → Sync → Set up**, pick a provider, and fill in the fields.

### Nextcloud

1. In Nextcloud, create an **app password**: *Settings → Security → Devices &
   sessions*. Your account password may fail with two-factor auth enabled.
2. Server address: your instance root, e.g. `https://box.example.com/cloud`.
   Vertea appends `/remote.php/dav/files/<username>` for you.

   To keep the file in a folder rather than your files root, name the folder in
   the address: `https://box.example.com/cloud/Vertea` writes into
   `…/files/<username>/Vertea`. The folder must already exist (Vertea does not
   create folders). Pasting the full WebDAV URL also works.
3. Username and app password.
4. **The target folder must exist** before the first sync. Vertea writes a file
   called `vertea-sync.json`; it does not create folders (some servers forbid
   `MKCOL` for app passwords).

### Generic WebDAV

Server address: the **folder** you want to sync into, e.g.
`https://dav.example.com/vertea`. Username and password as your server expects.
The folder must exist.

### Dropbox

1. Create an app in the [Dropbox app console](https://www.dropbox.com/developers/apps)
   with `files.content.read` and `files.content.write` scopes.
2. Generate an access token and paste it into **Access token**. No username is
   needed.
3. **Folder in Dropbox** is optional. Leave it empty to write
   `/vertea-sync.json` at the account root, or name an existing folder to write
   `/Vertea/vertea-sync.json` inside it. Like the other providers, Vertea never
   creates the folder.

## How a sync decides what wins

The remote file is a whole snapshot of the database, stamped with the time it
was written and the device that wrote it. There is no per-task merging. The
rules are short on purpose:

| Local data | Remote data | Result |
|---|---|---|
| Empty | Any | Remote is imported (new device) |
| Any | Empty | Local is pushed up (first device) |
| Any | Any | The newer stamp wins; the winner is pushed back, so the loser converges on its next pull |

"When" is the local clock at the moment of the write. Two devices writing within
the same second can therefore flip-flop once; the next pull settles it on the
latest write.

## Startup cost

Sync must never be what makes Vertea slow to open. Two things enforce that:

- The window paints and becomes interactive first. Loading settings, lists and
  categories happens before sync is touched at all; sync then starts from an
  un-awaited call, so a slow or unreachable server cannot hold up the UI.
- The sync **commands are `async`**. Tauri runs a plain command on the main
  thread — the UI thread — so a synchronous `sync_pull` would freeze the window
  for as long as it waited, up to the 30 s network timeout. As async commands
  they run off it, and the interface keeps responding while a pull is in flight.

Measured on the web build with sync enabled and configured: splash gone and the
first list interactive in **~0.7 s**.

## Triggers

Configured in **Settings → Sync**:

- **Sync after changes** — a local write schedules a push, debounced so a burst
  of edits becomes one request (4 s after the last change).
- **Sync every N minutes** — a pull on an interval (1, 5, 15, 30 or 60 minutes).
  When the remote turns out to be newer, it is imported and the window reloads,
  because every list, category and setting in memory would otherwise be stale
  and the next edit would write the old data back over the import.
- **Sync when Vertea closes** — a final push on quit or window close, skipped
  when the app keeps running in the tray. It fetches first and refuses to write
  when the remote is newer than this device, so closing a stale install cannot
  undo a newer device's work.

**Sync now** performs a pull first, then pushes if nothing newer was found.

## Verified against Nextcloud

`live_webdav_round_trip_between_two_devices` and
`live_repair_replaces_a_damaged_remote_with_local_data` are `#[ignore]`d because
they need a server and real credentials. Run them with:

```bash
VERTEA_DAV_URL='https://your.server/cloud/remote.php/dav/files/<user>' \
VERTEA_DAV_USER='<user>' VERTEA_DAV_PASS='<app password>' \
  cargo test --lib live_ -- --ignored --nocapture
```

Both have passed against a real Nextcloud 26 instance: a two-database round trip
carrying subtasks, notes, priorities, categories with colour and emoji, due
times with alarms, durations, custom-list order, recurring events, the theme and
other settings; plus the corrupt-file repair. **They delete the remote snapshot
at the end** — run them against a folder you are willing to clear.

## Testing a server without the UI

The transport has a live interop test against any real WebDAV server (Nextcloud,
Apache `mod_dav`, wsgidav). It is ignored in the normal suite because it needs a
server; point it at a writable folder:

```bash
VERTEA_DAV_URL=http://127.0.0.1:8081/vertea \
  cargo test --manifest-path src-tauri/Cargo.toml --lib live_webdav -- --ignored --nocapture
```

It exercises two devices in sequence: push from the first, import on the second,
edit and push back, pull the newer state into the first, then delete with
`forget` and confirm local data survives. Credentials come from
`VERTEA_DAV_USER` / `VERTEA_DAV_PASS` when the server needs them.

## Backups and damaged files

Every overwrite goes through a backup first, because whichever side loses a
conflict would otherwise be gone:

- **The remote wins** → the local database is written out before the import.
- **The local database wins** → the remote file is downloaded and written out
  before it is replaced.
- **A push replaces an existing remote** (sync now, the wizard, the change
  debounce, a repair, the final push on close) → the file already on the server
  is saved before the new one is uploaded.

Files land in `<app data>/backups/vertea-pre-sync-YYYYMMDD-HHMMSS.json`, with a
`-1`, `-2`… suffix when two syncs happen in the same second so neither backup is
lost. The ten newest are kept.

A remote file that is not valid JSON, is missing its settings or its list map,
contains a task without text, or was written with a newer database schema is
**rejected**: nothing is imported and the
error is shown in **Settings → Sync**. A half-uploaded or unrelated file can
never overwrite a working database.

`Disconnect` deletes the remote snapshot and forgets the credentials. The local
database is left untouched.

## Troubleshooting

| Message | Meaning |
|---|---|
| `unauthorized` | Wrong username, password or token; for Nextcloud, use an app password |
| `forbidden` | The account cannot write to that folder |
| `not found` | The folder in the address does not exist |
| `the remote snapshot is not valid JSON` | The file was truncated or replaced by something else; delete it on the server and sync again |
| `the remote snapshot is incomplete` | Same as above; the file is missing a required section |

### Repairing a damaged remote

A rejected file does not leave sync stuck. **Settings → Sync** shows why the file
was refused and offers **Overwrite it with this device's data**, which uploads
this device's data over the damaged file. The button appears only for that
specific class of error — never for an unreachable server, bad credentials or a
full disk — so a network blip cannot invite you to destroy somebody's snapshot.

Deleting the remote file by hand and pressing **Sync now** is equally safe:
local data has no remote to compare against, so it is pushed up fresh.
