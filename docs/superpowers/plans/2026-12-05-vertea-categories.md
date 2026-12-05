# Categories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the unreleased multi-tag feature with one category per task (name, colour, emoji, shared library), and let a recurring series be edited through the existing task dialog.

**Architecture:** A `categories` table plus a `category` id column on tasks, mirroring the existing custom-list pair (`get_categories` / `save_categories`, full-list save). The frontend keeps the library in a reactive store that rows read directly, so a colour or emoji edit shows everywhere at once. The task modal gains a category select; the filter bar becomes single-select. Series editing reuses `ToDoModal` unchanged in structure, branching its two save points on a `seriesId`.


**Tech Stack:** Tauri 2, Rust, rusqlite (bundled SQLite 3.50), Vue 3 + TypeScript, Reka UI, Tailwind, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-vertea-categories-design.md`

> **Task order is load-bearing.** `Task.color` and `Task.tags` are deleted in Task 1, but
> `TodoItem`, `ActiveTodo`, `PriorityPicker`, `TagEditor`, `TagFilterBar`, `TodoList` and
> `ToDoModal` still reference them. They are removed across Tasks 1, 3 and 4, so the tree
> does **not** typecheck at the end of Task 1. That is expected: each task runs the checks
> named in its own steps, and Task 4 Step 6 is the first full `typecheck`. Do not "fix"
> out-of-scope files to get a green typecheck in Task 1.

> **`PRIORITY_COLORS` moves first.** `lib/tags.ts` is deleted in Task 4, but
> `TodoItem.vue` and `PriorityPicker.vue` import `PRIORITY_COLORS` / `PRIORITY_LEVELS`
> from it today. Task 1 Step 6 moves both constants into `src/lib/priority.ts` and
> repoints those two imports; `lib/tags.ts` keeps its tag helpers until Task 4 deletes it.


## Global Constraints

- Version stays `3.1.0` everywhere; no release, no tag.
- Every Tauri command needs a `case` above `default:` in `browser.call` in `src/lib/db.ts`.
- New user-facing strings go in `src/i18n/locales/en.json` only.
- Filtered rows stay in the DOM, dimmed — never `v-if` on task rows.
- A task with no category behaves exactly as a tagless task did.
- No migration code for old tags: they are dropped.
- `SCHEMA_VERSION` goes 1 → 2.

## Review Focus

- **A category deleted while tasks still wear it.** Rows must fall back to the ordinary grey circle, not crash or keep the stale colour.
- **Labelled files vs. custom-list tasks in one week.** A category chosen on a calendar task must filter custom-list tasks too — one pool.
- **A series edit while tomorrow's instance is already generated.** Tomorrow must show the new title/category without losing subtask ticks or its checked state.
- **A category name that differs only by case or accents.** Search must find it through the same Unicode fold the tag search used, and a second category must not be creatable with the same name in different case.
- **Paging weeks with a category filter on.** The filter must survive a tag/category that is present in no loaded list.

---

### Task 1: Data model — categories table, `category` on tasks, `color`/`tags` dropped

**Files:**
- Modify: `src/types.ts`
- Modify: `src/lib/tasks.ts:114` (`newTask`)
- Modify: `src/lib/db.ts`
- Modify: `src-tauri/src/models.rs`
- Modify: `src-tauri/src/db.rs`
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs:88-109`
- Test: `src-tauri/src/db.rs` (in-module `tests`), `tests/unit/browser-db.spec.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface Category { id: string; name: string; color: string; emoji: string; position: number }` in `src/types.ts`.
  - `Task.category: string | null`; `Task.color` and `Task.tags` deleted.
  - `db.getCategories(): Promise<Category[]>` and `db.saveCategories(categories: Category[]): Promise<void>`.
  - Rust `Category` struct (serde camelCase) and `Db::get_categories` / `Db::save_categories`.
  - Tauri commands `get_categories`, `save_categories`.

- [ ] **Step 1: Write the failing Rust test**

In `src-tauri/src/db.rs` `tests`, add:

```rust
#[test]
fn categories_round_trip_and_delete() {
    let db = Db::open_in_memory().unwrap();
    db.save_categories(&[
        Category { id: "c1".into(), name: "Work".into(), color: "#06b6d4".into(), emoji: "💼".into(), position: 0 },
        Category { id: "c2".into(), name: "Home".into(), color: "#77e785".into(), emoji: "".into(), position: 1 },
    ]).unwrap();
    let saved = db.get_categories().unwrap();
    assert_eq!(saved.len(), 2);
    assert_eq!(saved[0].emoji, "💼");

    db.save_categories(&[Category { id: "c2".into(), name: "House".into(), color: "#77e785".into(), emoji: "🏠".into(), position: 0 }]).unwrap();
    let after = db.get_categories().unwrap();
    assert_eq!(after.len(), 1, "a category missing from the save is deleted");
    assert_eq!(after[0].name, "House");
}

#[test]
fn task_category_survives_a_save_and_load() {
    let db = Db::open_in_memory().unwrap();
    let mut task = sample_task("tagged", "20261205");
    task.category = Some("c1".into());
    db.save_list("20261205", &[task]).unwrap();
    assert_eq!(db.load_list("20261205").unwrap()[0].category.as_deref(), Some("c1"));
}
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd src-tauri && cargo test categories_round_trip task_category_survives`
Expected: compile error — `Category` not found, `category` field not found.

- [ ] **Step 3: Change the Rust model**

In `models.rs`: delete `color`, `tags`, `default_color`, and both `Task.color` / `Task.tags` lines from `Default`. Add `#[serde(default, skip_serializing_if = "Option::is_none")] pub category: Option<String>` to `Task`, and:

```rust
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub emoji: String,
    #[serde(default)]
    pub position: i64,
}
```

- [ ] **Step 4: Migrate the schema and persist the field**

In `db.rs`: `SCHEMA_VERSION` becomes `2`. In `migrate`, keep the existing `CREATE TABLE` batch for a fresh database but drop `color TEXT ...` and `tags TEXT ...` from `tasks` and add `category TEXT`; add:

```sql
CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0
);
```

Then, before `PRAGMA user_version = 2`, when `version == 1` run:

```sql
ALTER TABLE tasks ADD COLUMN category TEXT;
ALTER TABLE tasks DROP COLUMN color;
ALTER TABLE tasks DROP COLUMN tags;
```

In `load_list`, select `t.category` in place of `tags`/`color` and set `category: row.get(n)?`. In `save_list`, insert `category` and delete the `color` / `tags` params and the `serde_json` tag serialisation. Add `get_categories` / `save_categories` copying `get_custom_lists` / `save_custom_lists` verbatim with the new table and `Category` fields.

- [ ] **Step 5: Wire the commands and the backend parity test**

`commands.rs`: add `get_categories` / `save_categories` exactly like the custom-list pair. `lib.rs`: add both to `generate_handler!`.

In `db.rs` `tests`, extend the existing search test's fixtures only where it used `tags` (delete those lines) and add to `src-tauri/src/db.rs`:

```rust
#[test]
fn backup_carries_categories() {
    let db = Db::open_in_memory().unwrap();
    db.save_categories(&[Category { id: "c1".into(), name: "Work".into(), color: "#06b6d4".into(), emoji: "".into(), position: 0 }]).unwrap();
    let backup = db.export_backup().unwrap();
    let restored = Db::open_in_memory().unwrap();
    restored.import_backup(&backup).unwrap();
    assert_eq!(restored.get_categories().unwrap()[0].name, "Work");
}
```

`export_backup` gains `"categories": serde_json::to_value(self.get_categories()?)?`; `import_backup` reads `data.get("categories")` and calls `save_categories` after `customTodoListIds`.

- [ ] **Step 6: Change the frontend model and the browser shim**

`src/types.ts`: add `Category`, replace `Task.color`/`Task.tags` with `category: string | null`. `newTask` returns `category: null`.

`src/lib/db.ts`: `BrowserState` gains `categories: Category[]`; `read` defaults it to `[]`; add `case "get_categories"` returning `clone(state.categories)` and `case "save_categories"` assigning `state.categories = clone(args.categories as Category[])`; `save_list` needs no change (tasks are stored whole). `buildBackup` adds `categories: state.categories`; `importJson` reads `data.categories ?? []`. Add `getCategories` / `saveCategories` to the `db` object.

- [ ] **Step 7: Update the shim unit test**

In `tests/unit/browser-db.spec.ts`, the search fixture's `tags` keys become `category`, and add a round-trip assertion:

```ts
it("round-trips categories", () => {
  browserBackend.call<void>("save_categories", { categories: [
    { id: "c1", name: "Work", color: "#06b6d4", emoji: "💼", position: 0 }
  ]});
  expect(browserBackend.call<Category[]>("get_categories")).toEqual([
    { id: "c1", name: "Work", color: "#06b6d4", emoji: "💼", position: 0 }
  ]);
});
```

- [ ] **Step 8: Move the priority constants and drop the dead test fixtures**

Create `src/lib/priority.ts` containing `PRIORITY_COLORS` and `PRIORITY_LEVELS` exactly as they are in `src/lib/tags.ts` today. Repoint the two imports in `src/components/TodoItem.vue:4` and `src/views/toDoModal/PriorityPicker.vue:2` to `../lib/priority` / `../../lib/priority`. Leave `lib/tags.ts` alone until Task 4.

Update the fixtures that still spell the old fields, or both suites fail for the wrong reason:

- `src-tauri/src/db.rs`: `sample_task` drops `color: "#77e785".into(),`; the search test's `accented.tags` block and its tag assertions are deleted.
- `tests/e2e/app.spec.ts`: every literal task object drops `color` / `tags` and gains `category: null`; `recurringTask` becomes `category: null` instead of `tags: ["Team"]`, and the two tag-specific tests (`re-typing a tag the recurring task…`, `adding the same tag twice…`) are deleted here.

- [ ] **Step 9: Run everything that compiles**

Run: `cd src-tauri && cargo test`
Expected: PASS, including the three new tests.
Run: `npx vitest run`
Expected: PASS. `tests/unit/tags.spec.ts` stays green because `lib/tags.ts` is untouched; Task 4 deletes both.
Run: `npm run typecheck`
Expected: errors only in `TodoItem.vue`, `ActiveTodo.vue`, `ToDoModal.vue`, `PriorityPicker.vue`, `TagFilterBar.vue`, `TodoList.vue` — the files Tasks 3 and 4 rewrite. **Exception:** if typecheck names any other file, stop and report it.

- [ ] **Step 10: Commit**

```bash
git add -A src tests
git commit -m "feat(categories): category table and a single category per task"
```

---

### Task 2: Category library store and the Settings manager

**Files:**
- Create: `src/stores/categories.ts`
- Create: `src/views/config/CategoriesTab.vue`
- Modify: `src/views/ConfigModal.vue`
- Modify: `src/i18n/locales/en.json`
- Test: `tests/unit/categories.spec.ts`, `tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: `Category`, `db.getCategories`, `db.saveCategories` from Task 1.
- Produces:
  - `categories: Category[]` (reactive), `categoriesLoaded: Ref<boolean>`
  - `loadCategories(): Promise<void>`
  - `categoryById(id: string | null | undefined): Category | undefined`
  - `createCategory(name: string): Category | null` — `null` when the name is a duplicate (case-insensitive) or blank
  - `updateCategory(id: string, patch: Partial<Pick<Category, "name" | "color" | "emoji">>): Promise<void>`
  - `deleteCategory(id: string): Promise<void>`
  - `CATEGORY_COLORS: string[]` — the old picker's swatches minus `"none"`.
  - `nextCategoryColor(): string` — cycles through `CATEGORY_COLORS` by `categories.length`.

- [ ] **Step 1: Write the failing unit test**

`tests/unit/categories.spec.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";

const store = async () => import("../src/stores/categories");

describe("category library", () => {
  beforeEach(() => localStorage.clear());

  it("creates with the next palette colour and rejects duplicate names in any case", async () => {
    const { createCategory, categories, loadCategories } = await store();
    await loadCategories();
    const work = createCategory("Work");
    expect(work?.color).toBeDefined();
    expect(createCategory("  work ")).toBeNull();
    expect(categories.length).toBe(1);
  });

  it("deleting a category leaves a lookup for its id undefined", async () => {
    const { createCategory, deleteCategory, categoryById, loadCategories } = await store();
    await loadCategories();
    const work = createCategory("Work")!;
    await deleteCategory(work.id);
    expect(categoryById(work.id)).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/categories.spec.ts`
Expected: FAIL — cannot resolve `../src/stores/categories`.

- [ ] **Step 3: Implement the store**

`src/stores/categories.ts`: a `reactive<Category[]>([])` array; `loadCategories` fills it from `db.getCategories()` and sets `categoriesLoaded`; every mutator writes the whole array through `db.saveCategories(JSON.parse(JSON.stringify(categories)))` after mutating in place, so a rename is one save. `createCategory` normalises like `normalizeTag` did (trim, collapse spaces) and returns `null` on a duplicate or empty name.

- [ ] **Step 4: Run the unit test**

Run: `npx vitest run tests/unit/categories.spec.ts`
Expected: PASS.

- [ ] **Step 5: Build the Settings tab**

Add `"categories": "Categories"` and `"categories"`, `"categoryName"`, `"categoryColor"`, `"categoryEmoji"`, `"newCategory"`, `"removeCategory"` under `settings.*` in `en.json`. `CategoriesTab.vue` renders one row per category: a text input bound to `name` (saved on blur/Enter through `updateCategory`), the `CATEGORY_COLORS` swatch row (click sets `color`), a single-character emoji input, and a delete button behind `ConfirmModal`. The empty state says `settings.newCategory` with an input to create one.

In `ConfigModal.vue`, add `"categories"` to the `Tab` union and `tabs` array (icon `PhTag`), and render `<CategoriesTab />` under `v-if="tab === 'categories'"`.

- [ ] **Step 6: Add an e2e that drives the tab**

In `tests/e2e/app.spec.ts`:

```ts
test("creates, renames and deletes a category in Settings", async ({ page }) => {
  await page.getByRole("button", { name: /settings/i }).click();
  await page.getByRole("button", { name: "Categories" }).click();
  await page.getByPlaceholder("New category").fill("Work");
  await page.getByPlaceholder("New category").press("Enter");
  const name = page.getByLabel("Category name").first();
  await expect(name).toHaveValue("Work");
  await name.fill("Office");
  await name.press("Enter");
  await page.reload();
  await ready(page);
  // still there after a reload
  await expect(page.getByLabel("Category name").first()).toHaveValue("Office");
});
```

- [ ] **Step 7: Run it**

Run: `npx playwright test -g "creates, renames and deletes a category"`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/stores/categories.ts src/views/config/CategoriesTab.vue src/views/ConfigModal.vue src/i18n/locales/en.json tests/
git commit -m "feat(categories): library store and a Settings manager"
```

---

### Task 3: Pick a category in the task modal; render it on the row

**Files:**
- Create: `src/views/toDoModal/CategoryPicker.vue`
- Delete: `src/views/toDoModal/ColorPicker.vue`
- Modify: `src/views/ToDoModal.vue`
- Modify: `src/components/TodoItem.vue`
- Modify: `src/components/ActiveTodo.vue`
- Modify: `src/i18n/locales/en.json`
- Test: `tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: `categories`, `categoryById`, `createCategory`, `CATEGORY_COLORS` from Task 2.
- Produces: `CategoryPicker` with props `{ category: string | null }` and emit `change: [category: string | null]`.

- [ ] **Step 1: Write the failing e2e**

```ts
test("assigns a category and shows its colour and emoji on the row", async ({ page }) => {
  await seed(page);
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Categories" }).click();
  await page.getByPlaceholder("New category").fill("Work");
  await page.getByPlaceholder("New category").press("Enter");
  await page.keyboard.press("Escape");

  await addTask(page, "ship the release");
  const overlay = await hoverOverlay(page, "ship the release");
  await overlay.locator("button").nth(1).click();
  await page.getByRole("combobox", { name: "Categories" }).selectOption({ label: "Work" });
  await page.keyboard.press("Escape");

  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "ship the release" });
  await expect(row.locator("[data-category-chip]")).toHaveText("Work");
  await expect(row.locator("[data-category-dot]")).toHaveAttribute("data-category-dot", "on");
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx playwright test -g "assigns a category and shows"`
Expected: FAIL — no "Categories" tab, no combobox named Category.

- [ ] **Step 3: Build the picker**

`CategoryPicker.vue`: a `<select>` labelled `settings.categories` whose first option is `""` → **No category**, then one per library entry showing `emoji + name`, then a final option `"__new"`. Choosing `__new` prompts inline (an input beside the select, not a native prompt) for a name, calls `createCategory`, and selects the result; a duplicate name keeps the input open and shows `settings.duplicateCategory`. Emits `change` with the id or `null`.

`ToDoModal.vue`: delete the `ColorPicker` import and its `<ColorPicker>` line; add `<CategoryPicker :category="todo.category" @change="changeCategory" />` in the same header slot, and replace `changeColor` with `changeCategory(category: string | null)` that assigns `todo.value.category` and calls `updateTodo()`. In the `watch`, replace `task.color ??= "none"` and `task.tags ??= []` with `task.category ??= null`. Delete `changeTags` and the `<TagEditor>` usage.

- [ ] **Step 4: Render it on the row**

`TodoItem.vue`: the leading dot reads `const category = computed(() => categoryById(props.task.category))`; `v-if="category"` renders `PhCheckCircle` with `:color="category.color"`, else the existing `PhCircle`. Replace the `v-for="tag in task.tags"` chip with one `data-category-chip` span showing `[category.emoji, category.name]` joined by a space, with `:style="{ color: category.color }"` and the same chip classes. `ActiveTodo.vue`: same substitution for its dot.

- [ ] **Step 5: Run the e2e**

Run: `npx playwright test -g "assigns a category and shows"`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/views/toDoModal src/views/ToDoModal.vue src/components/TodoItem.vue src/components/ActiveTodo.vue src/i18n/locales/en.json tests/e2e/app.spec.ts
git commit -m "feat(categories): pick one in the modal, render colour and emoji on the row"
```

---

### Task 4: Single-select category filter

**Files:**
- Create: `src/components/CategoryFilterBar.vue`
- Delete: `src/components/TagFilterBar.vue`, `src/lib/tags.ts`, `src/views/toDoModal/TagEditor.vue`, `tests/unit/tags.spec.ts`
- Modify: `src/App.vue:226`, `src/components/TodoList.vue:10-57`, `src/stores/ui.ts`
- Test: `tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: `categories`, `categoryById` from Task 2.
- Produces: `activeCategory: Ref<string | null>` in `src/stores/ui.ts`; `matchesCategory(task: Task, id: string | null): boolean` exported from `src/lib/categories.ts`.

- [ ] **Step 1: Write the failing e2e**

```ts
test("filters by one category, dims the rest, and survives its tasks leaving", async ({ page }) => {
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), firstTimeOpen: false },
    lists: { [DAY()]: [
      { ...recurringTask("work task"), repeatingEvent: null, category: "c1" },
      { ...recurringTask("other task"), repeatingEvent: null, category: null }
    ]},
    customLists: [],
    categories: [{ id: "c1", name: "Work", color: "#06b6d4", emoji: "💼", position: 0 }],
    repeatingEvents: {}, eventDates: {}
  }));
  await page.reload();
  await ready(page);

  await page.getByRole("button", { name: "Filter by category" }).click();
  await page.getByRole("menuitemradio", { name: /Work/ }).click();
  const work = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "work task" });
  const other = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "other task" });
  await expect(work).not.toHaveClass(/pointer-events-none/);
  await expect(other).toHaveClass(/pointer-events-none/);

  // Delete the only matching task: the bar must outlive its category's tasks.
  const overlay = await hoverOverlay(page, "work task");
  await overlay.locator("button").last().click();
  await expect(page.getByRole("button", { name: "Clear filter" })).toBeVisible();
});
```

`config()` and `recurringTask()` already exist in `app.spec.ts` and are reused here as plain task factories. `hoverOverlay`'s **last** button is the row's remove action — the overlay is check, details, remove.

- [ ] **Step 2: Run it to verify it fails**

Run: `npx playwright test -g "filters by one category"`
Expected: FAIL — no "Filter by category" button.

- [ ] **Step 3: Implement filtering**

Create `src/lib/categories.ts` with `matchesCategory(task: Task, id: string | null): boolean` returning `true` when `id` is `null`, else `task.category === id`. In `ui.ts`, replace `activeTags` with `export const activeCategory = ref<string | null>(null)`.

`TodoList.vue`: import `matchesCategory` and `activeCategory`; `const dimmed = (task: Task) => !matchesCategory(task, activeCategory.value)`.

- [ ] **Step 4: Build the bar**

`CategoryFilterBar.vue` mirrors the old bar: render when `categories.length || activeCategory`; a funnel trigger opening a single-select menu (`DropdownMenuRadioGroup`) of `emoji + name`; when a category is active, one chip with an × (`aria-label` `Remove category: <name>`) and a `Clear filter` button. Replace `<TagFilterBar />` with `<CategoryFilterBar />` in `App.vue`.

- [ ] **Step 5: Delete the tag machinery**

Delete `TagFilterBar.vue`, `lib/tags.ts`, `views/toDoModal/TagEditor.vue`, `tests/unit/tags.spec.ts`. Check nothing imports them: `grep -rn "lib/tags\|TagEditor\|TagFilterBar" src tests` must print nothing.

- [ ] **Step 6: Run the tests**

Run: `npx playwright test -g "filters by one category"`
Expected: PASS.
Run: `npm run typecheck && npx vitest run`

Expected: both clean. This is the first full typecheck in the plan; Task 1 deliberately left errors in the files Tasks 3 and 4 rewrite, and by this point every one is gone. If it reports a file outside that set, stop and report it.

Run: `npx playwright test`
Expected: PASS with the tag-specific tests gone and the new category tests present.

- [ ] **Step 7: Commit**

```bash
git add -A src tests
git commit -m "feat(categories): one filter, one category, dimmed rows that stay put"
```

---

### Task 5: Search matches a task's category name

**Files:**
- Modify: `src-tauri/src/db.rs:469-479`
- Modify: `src/lib/db.ts:161-178`
- Test: `src-tauri/src/db.rs` (tests), `tests/unit/browser-db.spec.ts`

**Interfaces:**
- Consumes: the `categories` table from Task 1.
- Produces: no new names; `search_tasks` keeps its signature.

- [ ] **Step 1: Write the failing Rust test**

```rust
#[test]
fn search_matches_a_category_name_and_ignores_orphans() {
    let db = Db::open_in_memory().unwrap();
    db.save_categories(&[Category { id: "c1".into(), name: "Épico".into(), color: "#f97316".into(), emoji: "🔥".into(), position: 0 }]).unwrap();
    let mut work = sample_task("first", "20261205");
    work.category = Some("c1".into());
    let mut orphan = sample_task("second", "20261205");
    orphan.category = Some("gone".into());
    db.save_list("20261205", &[work, orphan]).unwrap();

    assert_eq!(db.search_tasks("épico", 50).unwrap().len(), 1);
    assert_eq!(db.search_tasks("gone", 50).unwrap().len(), 0);
}
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd src-tauri && cargo test search_matches_a_category_name`
Expected: FAIL — 0 for `épico` (nothing matches a category yet).

- [ ] **Step 3: Replace the tag clause**

In `db.rs`, replace the `json_each(t.tags)` line with:

```sql
OR EXISTS (SELECT 1 FROM categories c WHERE c.id = t.category AND lower_unicode(c.name) LIKE ?1 ESCAPE '\\')
```

- [ ] **Step 4: Mirror it in the shim**

In `db.ts`'s `search_tasks` case, replace the `...(task.tags ?? [])` spread with the looked-up category name: `state.categories.find((c) => c.id === task.category)?.name ?? ""`, keeping the field-by-field comparison.

- [ ] **Step 5: Run both**

Run: `cd src-tauri && cargo test`
Expected: PASS, all tests.
Run: `npx vitest run`
Expected: PASS, including the updated shim search test which must assert an orphan category id matches nothing.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/db.rs src/lib/db.ts tests/unit/browser-db.spec.ts
git commit -m "feat(search): match a task's category name"
```

---

### Task 6: Edit a recurring series through the task modal

**Files:**
- Modify: `src/types.ts` (`SelectedTodo`)
- Modify: `src/views/ToDoModal.vue`
- Modify: `src/views/RecurringEventsModal.vue`
- Modify: `src/stores/repeating.ts`
- Modify: `src/i18n/locales/en.json`
- Test: `tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: everything above; `repeatingEvents`, `saveRepeatingEvent` from `src/stores/repeating.ts`; `todoLists`, `saveList`, `reorderWithConfig` from `src/stores/todoLists.ts`.
- Produces:
  - `SelectedTodo.seriesId?: string` in `src/types.ts`.
  - `applySeriesTemplate(seriesId: string, template: Task): Promise<void>` in `src/stores/repeating.ts`.

- [ ] **Step 1: Write the failing e2e**

```ts
test("edits a recurring series through the task dialog and updates tomorrow", async ({ page }) => {
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), firstTimeOpen: false }, lists: {}, customLists: [],
    repeatingEvents: { ev1: recurringEvent }, eventDates: {}
  }));
  await page.reload();
  await ready(page);

  await page.getByTitle("Recurring tasks").click();
  await page.getByRole("button", { name: "Edit Daily standup" }).click();
  // The title is a label until double-clicked, then it becomes an input.
  await page.locator("[data-todo-title]").dblclick();
  const title = page.locator("[data-todo-title-input]");
  await title.fill("Daily sync");
  await title.press("Enter");
  await page.getByRole("combobox", { name: "Priority" }).selectOption({ label: "High priority" });
  await page.keyboard.press("Escape");

  // tomorrow's generated instance already exists and must follow the edit
  const tomorrow = page.locator(`#list${DAY(1)}`).locator("[data-dragrow]", { hasText: "Daily sync" });
  await expect(tomorrow).toHaveCount(1);
  await expect(tomorrow.locator("[data-priority]")).toHaveAttribute("data-priority", "3");
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx playwright test -g "edits a recurring series through"`
Expected: FAIL — no "Edit …" button in the recurring list.

- [ ] **Step 3: Add series mode to the modal**

`SelectedTodo` gains `seriesId?: string`. In `ToDoModal.vue`: give priority its own labelled select (already a `<select>`; add `aria-label`) so the e2e can find it. Read `seriesId` from `selectedTodo` into a `seriesId` ref in the same `watch`. Hide, when `seriesId` is set: the date/list controls, the checkbox, `Duplicate`, `Remove`, and `<RepeatingEventEditor>`; keep title, description, subtasks, category, priority, time, alarm, and `Remove all`. Save routing:

```ts
async function persist(): Promise<void> {
  if (!todo.value) return;
  if (seriesId.value) {
    await applySeriesTemplate(seriesId.value, todo.value);
    return;
  }
  await saveList(todo.value.listId);
  refreshDayNotifications(todo.value.listId);
}
```

`updateTodo` and `updateWithReorder` call `persist()` instead of `saveList`, keeping their existing `repeatingEvent = null` behaviour only on the non-series path.

- [ ] **Step 4: Implement the template write and the sync**

In `src/stores/repeating.ts`:

```ts
export async function applySeriesTemplate(seriesId: string, edited: Task): Promise<void> {
  const event = repeatingEvents[seriesId];
  if (!event) return;
  const template: Task = JSON.parse(JSON.stringify(edited));
  template.listId = "";
  template.repeatingEvent = null;
  template.id = undefined;
  event.data = template;
  await saveRepeatingEvent(event);

  const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  for (const [listId, list] of Object.entries(todoLists)) {
    if (listId < today) continue;
    let changed = false;
    for (const task of list) {
      if (task.repeatingEvent !== seriesId) continue;
      task.text = template.text;
      task.desc = template.desc;
      task.category = template.category;
      task.priority = template.priority;
      task.time = template.time;
      task.alarm = template.alarm;
      task.subTaskList = template.subTaskList.map((sub, index) => ({
        text: sub.text,
        checked: task.subTaskList[index]?.checked ?? false
      }));
      changed = true;
    }
    if (changed) {
      await reorderWithConfig(listId);
      await saveList(listId);
    }
  }
}
```

Past days are skipped by the `< today` test, and `checked` on the task itself is never touched — both are spec calls.

- [ ] **Step 5: Add the edit action**

`RecurringEventsModal.vue`: add an edit button per row, `aria-label` `Edit ${task.data.text}`, which sets `selectedTodo.value = { toDo: repeatingEvents[task.id].data, index: 0, seriesId: task.id }` and `modalOpen.todo = true`.

- [ ] **Step 6: Run it**

Run: `npx playwright test -g "edits a recurring series through"`
Expected: PASS.

- [ ] **Step 7: Full sweep, then commit**

Run: `npx playwright test && npx vitest run && npm run typecheck && (cd src-tauri && cargo test)`
Expected: all green.

```bash
git add src/types.ts src/views/ToDoModal.vue src/views/RecurringEventsModal.vue src/stores/repeating.ts src/i18n/locales/en.json tests/e2e/app.spec.ts
git commit -m "feat(series): edit a recurring task through the same dialog"
```
