# Categories: one per task, with colour and emoji

2026-12-05 · replaces the unreleased tag feature; adds series editing through the task modal

## Why

Tags shipped in this branch as a free-form, multi-valued string list: a task could
carry several, the filter was AND, and colour was a separate per-task field picked
from a swatch grid. Three problems showed up in use:

- Colour and tag were two mechanisms for one idea ("what kind of task is this").
- A task with three tags had no single colour, so the row dot stayed grey.
- Nothing could be styled once and reused; every colour was re-picked per task.

A calendar event has one category: a name, a colour, an emoji. Tasks should too.

The user's ruling: **replace tags outright**. They were never released, so no
migration path, no compatibility shims, no dual read path. Existing tasks lose
their tags and their per-task colour.

## Goals

- One category per task, chosen from a shared, persistable library.
- A category carries a name, a colour and an emoji; editing it updates every task
  wearing it, everywhere, immediately.
- The task's leading dot takes the category colour; no category → the ordinary
  grey circle. The per-task colour picker is gone.
- Filtering becomes single-select by category, still dimming rather than
  removing rows, so drag indices stay correct.
- Search still finds tasks by category name, on desktop and in the browser shim.
- A recurring event can be edited through the same task dialog, including title,
  description, subtasks, category, priority and time.

## Non-goals

- Several categories per task. One. The user asked for "one per task".
- Per-list category pools. One global pool.
- Migrating existing tags or per-task colours.
- Translating the new strings beyond `en.json`.

## Anti-goals

- A second styling mechanism beside categories (no per-task colour override).
- Categories that exist only because a task mentions them but cannot be renamed
  or deleted in one place.
- Rows that leave the DOM when filtered.

## The model

```ts
interface Category {
  id: string;        // stable, generated once
  name: string;      // display; unique case-insensitively
  color: string;     // "#rrggbb"
  emoji: string;     // "" when none
  position: number;  // library order
}

interface Task {
  // …unchanged…
  category: string | null;  // Category["id"]
  // `color` and `tags` are deleted
}
```

`color` and `tags` are removed from `Task` in `src/types.ts`, `models.rs` and the
browser shim. Nothing reads them afterwards.

## Approached and rejected

**Keep tags, add a category field for colour only.** Two vocabularies for one
concept; the filter would have to explain which one it filters on. Rejected.

**Per-list category pools.** A calendar task and a custom-list task in the same
week would need the same category twice. Rejected by the user.

**Store colours inline on the task and sync by name.** Renaming a category would
silently fork it. A library with stable ids is the boring correct option.

## Chosen approach

**A category library table, plus a `category` id on each task.**

- Rust: new `categories` table (`id TEXT PRIMARY KEY, name TEXT NOT NULL, color
  TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL`),
  `get_categories` / `save_categories` commands mirroring the custom-list pair —
  full-list save, upsert then delete the missing. `tasks.category TEXT` replaces
  `tasks.tags`; `tasks.color` is dropped. `SCHEMA_VERSION` goes 1 → 2, and the
  migration is `ALTER TABLE tasks ADD COLUMN category TEXT`, `DROP COLUMN color`,
  `DROP COLUMN tags`, `CREATE TABLE categories`.
- Browser shim: `categories: Category[]` in state; `get_categories` /
  `save_categories` cases; task save/load passes `category` through.
- Frontend store `src/stores/categories.ts`: the reactive library, `loadCategories`,
  `saveCategories`, `createCategory(name)`, `categoryById(id)`, and a
  `CATEGORY_COLORS` palette reused from the old colour picker's swatches.
- New tags get the next palette colour by cycle, so a category is never
  colourless. My call; the palette order is the old picker's.

## Behaviour

**Picking.** The modal's colour button becomes a category picker: a select of the
library plus "New category…". New asks for a name and creates it immediately with
the next colour; colour and emoji are edited afterwards in the library.

**Editing a category.** Settings gains a "Categories" tab: every category with a
name field, the swatch row, an emoji field, and delete. Changes apply to every task
instantly because rows read the library, not a copy on the task. Deleting a
category sets `category = null` on the tasks that wore it, in every loaded list,
and the DB leaves orphan ids harmless: `categoryById` returns undefined and the row
renders the ordinary grey circle.

The picker's first entry is **No category** (`null`), so a task can always go back
to the grey circle without deleting the category from the library. This is my
call: `category: null` is in the model, and the only other route to it — deleting
the library entry — would strip the category from every other task too.

**Rendering.** `TodoItem`'s leading dot takes `category.color`; the chip after the
priority dot shows `emoji + name` tinted with the category colour at low opacity.
`ActiveTodo`'s hover overlay does the same.

**Filtering.** `activeTags: string[]` becomes `activeCategory: string | null`.
`matchesTags` becomes `matchesCategory(task, id)`. `TagFilterBar` becomes
`CategoryFilterBar`: a funnel dropdown of single-select entries, the chosen
category as a removable chip with an ×, and a clear button. It renders whenever a
category is chosen, even if that category has no tasks in the loaded lists, and
whenever the library is non-empty — same durability rule as the tag bar, for the
same reason: paging weeks unloads lists.

**Searching.** `search_tasks` matches `t.text`, `t.description`, subtask text, and
now `EXISTS (SELECT 1 FROM categories c WHERE c.id = t.category AND
lower_unicode(c.name) LIKE ?1)`. Same Unicode fold, same escaping. The shim does
the same by looking the category up. The `json_each(t.tags)` clause is deleted with
the column.

## Recurring series editing

`RecurringEventsModal` rows get an edit action. It sets
`selectedTodo = { toDo: event.data, index: 0, seriesId: event.id }` and opens the
existing `ToDoModal` — the same component, no fork. `ToDoModal` already owns every
field; the only change is where a save goes.

`updateTodo` / `updateWithReorder` branch on `seriesId`:

- Write `todo` back into `repeatingEvents[seriesId].data` (a clone, `listId` and
  `repeatingEvent` cleared so the template stays list-agnostic) and
  `db.saveRepeatingEvent`.
- Sync the instances already generated for that series in every **loaded** list
  dated today or later, then `saveList`. Past instances are left alone, which is
  how the app already treats history.
- The unloaded future needs nothing: `generateInstances` reads `event.data` when
  it materialises a day.
- Removing the task from a series (`Remove all`) keeps its current meaning.

### Series mode is a reduced dialog (my call)

Opened with `seriesId`, the dialog hides the controls that have no meaning for a
template, rather than guarding each save path: the date/list controls (a series
belongs to no list), the checkbox, `Duplicate`, `Remove`, and the live
`RepeatingEventEditor` (the series *is* the rule; editing it stays in
`RecurringEventsModal`). What is left is exactly what the user asked for: title,
description, subtasks, category, priority, time, alarm, colour-by-category.
`Remove all` remains.

Everything that writes goes through the two branch points above; no third path is
added. This is why the echo is a clone with `listId` cleared: the template must
never look like a row of some list.

### Subtasks merge, they do not replace (my call)

On sync, task-level `checked` is kept and each instance's existing `subTaskList`
keeps its own `checked` per subtask. Matching is positional against the template
list: index `i` of the instance takes the template's text at `i` and keeps its own
`checked`; subtasks past the template's length are dropped, new template subtasks
arrive unchecked. Positional is right because the dialog adds and removes whole
rows, so an index is the only identity the user can be said to have edited.

Copying the template's subtask `checked` wholesale would reset progress on
tomorrow's instance, which is silently destructive; that is rejected.

## Constraints carried over

- Every Tauri command gets a `case` above `default:` in `src/lib/db.ts`.
- New strings only in `src/i18n/locales/en.json`.
- Filtered rows stay in the DOM, dimmed.
- A category-less task behaves exactly like a task with no tags did.

## Verification

- Rust: `cargo test` — migration on a v1 database, `save_categories` round-trip and
  deletion, search by category name including a non-ASCII name, and the existing
  subtask-scoping case.
- Unit: category normalisation, palette cycling, `matchesCategory`, and the shim's
  `get_categories` / `save_categories` / `category` round-trip.
- e2e: create a category from the modal and see its colour and emoji on the row;
  rename it in Settings and see the row update; filter, drag a matching row while
  filtered; delete a category and watch its tasks fall back to grey; search by
  category name; edit a recurring series through the modal and see tomorrow's
  instance change.

## What is left to the builder

- Exact wording of the new strings, emoji input affordances, and the empty state
  of the Categories tab.
- Whether the picker's "New category…" is a dialog or an inline row.
