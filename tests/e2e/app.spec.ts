import { expect, test, type Page } from "@playwright/test";

const DAY = (offset = 0): string => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
};

function config() {
  return {
    darkTheme: false,
    customList: true,
    calendar: true,
    firstTimeOpen: false,
    language: "en",
    version: "3.1.0",
    checkUpdates: false,
    columns: 5,
    customColumns: 5,
    zoom: 100,
    calendarHeight: "calc(50% - 50px)",
    notificationOnStartup: false,
    notificationSound: "none",
    openOnStartup: false,
    runInBackground: false,
    moveOldTasks: false,
    dateToShowInitialDonateModal: "2099-01-01",
    InitialDonateModalShown: true,
    mainDividerPosition: 1,
    darkTrayIcon: false,
    importing: false,
    compactView: true,
    startCalendarYesterday: false,
    notificationIndicator: true,
    autoReorderTasks: false,
    moveCompletedTaskToBottom: true,
    moveCompletedSubTaskToBottom: true,
    fullscreenToDoModal: false,
    weekStartOnMonday: true,
    lastDayOpened: DAY(),
    reportErrors: false,
    smartParsing: true,
    sortByPriority: false,
    syncEnabled: false,
    syncEveryMinutes: 15,
    syncOnChange: true,
    syncOnClose: true
  };
}

async function seed(page: Page) {
  await page.addInitScript((value: string) => {
    if (!localStorage.getItem("vertea.browser")) {
      localStorage.setItem("vertea.browser", value);
    }
  }, JSON.stringify({ config: config(), lists: {}, customLists: [], repeatingEvents: {}, eventDates: {} }));
}

/** The splash covers the app until load finishes; interactions before that are
 *  correctly ignored, so every test waits for the real surface. */
async function ready(page: Page) {
  await expect(page.locator("#splashScreen")).toHaveCount(0);
}

async function addTask(page: Page, text: string) {
  const column = page.locator(`#list${DAY()}`);
  await column.locator(".new-todo-input").fill(text);
  await column.locator(".new-todo-input").press("Enter");
  await expect(column.getByText(text, { exact: true })).toBeVisible();
}

/** Hover a row and hand back that row: all its controls live in it. */
async function hoverRow(page: Page, text: string) {
  await page.locator(`#list${DAY()}`).getByText(text, { exact: true }).hover({ force: true });
  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: text }).first();
  // The actions are always visible (muted); hover only lifts their opacity.
  await expect(row.getByRole("button", { name: "Task menu" })).toBeVisible();
  return row;
}

test.beforeEach(async ({ page }) => {
  await seed(page);
  await page.goto("/");
  await ready(page);
});

test("adds, completes and persists a task", async ({ page }) => {
  await addTask(page, "Buy milk");
  const column = page.locator(`#list${DAY()}`);
  await hoverRow(page, "Buy milk");
  await column.getByText("Buy milk", { exact: true }).click();
  await expect(column.getByText("Buy milk", { exact: true })).toHaveClass(/line-through/);

  await page.reload();
  await ready(page);
  await expect(page.locator(`#list${DAY()}`).getByText("Buy milk", { exact: true })).toHaveClass(/line-through/);
});

test("creates and renames a custom list that survives reload", async ({ page }) => {
  await page.getByTitle("New Custom List").last().click();
  const nameInput = page.locator("section input[type=text]").first();
  await nameInput.fill("Groceries");
  await nameInput.press("Enter");
  await expect(page.getByText("Groceries", { exact: true })).toBeVisible();

  await page.reload();
  await ready(page);
  await expect(page.getByText("Groceries", { exact: true })).toBeVisible();
});

test("toggles dark theme from settings and persists it", async ({ page }) => {
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Display" }).click();
  await page.getByLabel("Dark Theme").check();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.reload();
  await ready(page);
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("adds a subtask from the task details modal", async ({ page }) => {
  await addTask(page, "Water plants");
  const overlay = await hoverRow(page, "Water plants");
  await overlay.getByRole("button", { name: "Task menu" }).click();

  const subInput = page.getByPlaceholder("Add Subtask");
  await subInput.fill("Kitchen");
  await subInput.press("Enter");
  await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await page.reload();
  await ready(page);
  const reopened = await hoverRow(page, "Water plants");
  await reopened.getByRole("button", { name: "Task menu" }).click();
  await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();
});

/** Pointer-drag from one point to another with a hold, matching the engine. */
async function pointerDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.waitForTimeout(260); // hold threshold lifts the item
  // First move activates the lift; the rest drive the gap to the target.
  await page.mouse.move(from.x + 16, from.y + 10);
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(150);
}

async function centre(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`missing ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("drags a task to another day", async ({ page }) => {
  await addTask(page, "Drag me");
  const today = `#list${DAY()}`;
  const tomorrow = `#list${DAY(1)}`;
  const from = await centre(page, `${today} [data-dragrow]`);
  const to = await centre(page, `${tomorrow} .new-todo-input`);
  await pointerDrag(page, from, to);
  await expect(page.locator(tomorrow).getByText("Drag me", { exact: true })).toBeVisible();
  await expect(page.locator(today).getByText("Drag me", { exact: true })).toHaveCount(0);
});

test("shows a live gap and target highlight while dragging, and Esc cancels", async ({ page }) => {
  await addTask(page, "Alpha");
  await addTask(page, "Beta");
  const today = `#list${DAY()}`;
  const tomorrow = `#list${DAY(1)}`;
  const rows = page.locator(`${today} [data-dragrow]`);
  const from = await centre(page, `${today} [data-dragrow] >> nth=0`);
  const to = await centre(page, `${tomorrow} .new-todo-input`);

  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.waitForTimeout(220);
  await page.mouse.move(from.x + 16, from.y + 10, { steps: 3 });
  // Source collapses: the lifted row is gone, Beta remains.
  await expect(rows).toHaveCount(1);
  await page.mouse.move(to.x, to.y, { steps: 10 });
  // The release point is marked by the gap itself, not a column-wide wash.
  await expect(page.locator(`${tomorrow} .drag-placeholder`)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(`${tomorrow} .drag-placeholder`)).toHaveCount(0);
  await expect(page.locator(today).getByText("Alpha", { exact: true })).toBeVisible();
  await page.mouse.up();
});

test("picking a date in the sidebar keeps day ids valid", async ({ page }) => {
  await page.getByTitle("Calendar").click();
  await page.locator('[data-today]').click();
  await expect(page.locator(`#list${DAY()}`)).toBeVisible();
  await expect(page.locator('[id^="listNaN"]')).toHaveCount(0);
});

test("the week does not scroll when the lists fit", async ({ page }) => {
  const week = page.locator("main div.overflow-y-auto").first();
  const overflows = await week.evaluate((element) => element.scrollHeight > element.clientHeight + 1);
  expect(overflows).toBe(false);
});

test("the list actions button appears on hover", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  const actions = column.getByRole("button", { name: "Actions" });
  await expect(actions).toHaveCSS("opacity", "0");
  await column.locator("h4").first().hover();
  await expect(actions).toHaveCSS("opacity", "1");
});

test("dialogs close with the X button and Escape", async ({ page }) => {
  await page.getByTitle("Settings").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await page.getByTitle("Settings").click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

const recurringTask = (text: string) => ({
  text,
  checked: false,
  listId: DAY(),
  desc: "",
  subTaskList: [],
  priority: 0,
  category: null,
  time: null,
  alarm: false,
  repeatingEvent: "ev1"
});
const recurringEvent = {
  id: "ev1",
  startDate: "2026-01-01T00:00:00.000Z",
  repeatingRule: "DTSTART:20260101T000000Z\nRRULE:FREQ=DAILY",
  type: "3",
  data: recurringTask("Daily standup")
};

test("generates repeating events into the day lists on load", async ({ page }) => {
  await page.evaluate(
    (value) => localStorage.setItem("vertea.browser", value),
    JSON.stringify({
      config: { ...config(), firstTimeOpen: false },
      lists: {},
      customLists: [],
      repeatingEvents: { ev1: recurringEvent },
      eventDates: {}
    })
  );
  await page.reload();
  await ready(page);
  await expect(page.locator(`#list${DAY()}`).getByText("Daily standup", { exact: true })).toBeVisible();
});

test("keeps imported repeating instances when the app starts", async ({ page }) => {
  await page.evaluate(
    (value) => localStorage.setItem("vertea.browser", value),
    JSON.stringify({
      config: { ...config(), firstTimeOpen: false },
      lists: { [DAY()]: [recurringTask("Imported standup")] },
      customLists: [],
      repeatingEvents: { ev1: recurringEvent },
      eventDates: { [DAY()]: { ev1: true } }
    })
  );
  await page.reload();
  await ready(page);
  await expect(page.locator(`#list${DAY()}`).getByText("Imported standup", { exact: true })).toBeVisible();
});

test("reorders custom lists by dragging their grip", async ({ page }) => {
  await page.evaluate(
    (value) => localStorage.setItem("vertea.browser", value),
    JSON.stringify({
      config: { ...config(), firstTimeOpen: false },
      lists: { c1: [], c2: [] },
      customLists: [
        { id: "c1", name: "Alpha", position: 0 },
        { id: "c2", name: "Beta", position: 1 }
      ],
      repeatingEvents: {},
      eventDates: {}
    })
  );
  await page.reload();
  await ready(page);
  const alphaGrip = "#listc1 .cursor-grab";
  await page.locator("#listc1").getByText("Alpha", { exact: true }).hover();
  const from = await centre(page, alphaGrip);
  const to = await centre(page, "#listc2");
  await pointerDrag(page, from, to);
  await expect(page.locator('main section[id^="listc"] h4')).toHaveText(["Beta", "Alpha"]);
});

test("reorders subtasks by dragging in the details modal", async ({ page }) => {
  await addTask(page, "Task");
  const overlay = await hoverRow(page, "Task");
  await overlay.getByRole("button", { name: "Task menu" }).click();
  const add = page.getByPlaceholder("Add Subtask");
  for (const text of ["One", "Two", "Three"]) {
    await add.fill(text);
    await add.press("Enter");
  }
  const subs = page.locator("li[data-subrow]");
  await expect(subs).toHaveText(["One", "Two", "Three"]);

  const one = (await subs.nth(0).boundingBox())!;
  const three = (await subs.nth(2).boundingBox())!;
  await page.mouse.move(one.x + one.width / 2, one.y + one.height / 2);
  await page.mouse.down();
  await page.mouse.move(one.x + one.width / 2, one.y + 20, { steps: 3 });
  await page.mouse.move(three.x + three.width / 2, three.y + three.height - 4, { steps: 10 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(250);
  await expect(subs).toHaveText(["Two", "Three", "One"]);

  // A plain press inside a row must not start a drag: the checkbox still
  // toggles. Tick the last row, since a ticked subtask moves to the bottom.
  const last = subs.nth(2);
  await last.locator("input[type=checkbox]").check();
  await expect(subs.nth(2).locator("input[type=checkbox]")).toBeChecked();
});

test("day lists stay still and stay hover-quiet while a custom list is dragged", async ({ page }) => {
  await page.evaluate(
    (value) => localStorage.setItem("vertea.browser", value),
    JSON.stringify({
      config: { ...config(), firstTimeOpen: false },
      lists: { c1: [], c2: [] },
      customLists: [
        { id: "c1", name: "Alpha", position: 0 },
        { id: "c2", name: "Beta", position: 1 }
      ],
      repeatingEvents: {},
      eventDates: {}
    })
  );
  await page.reload();
  await ready(page);
  const today = `#list${DAY()}`;
  const dayBox = (await page.locator(today).boundingBox())!;
  const from = await centre(page, "#listc1 .cursor-grab");
  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(120);
  const scrollBefore = await page.evaluate(() => document.querySelector<HTMLElement>("main .overflow-y-auto")?.scrollTop ?? 0);
  await page.mouse.down();
  await page.waitForTimeout(260);
  // Drag through the middle of the day grid and hold near its edge.
  await page.mouse.move(dayBox.x + dayBox.width / 2, dayBox.y + dayBox.height - 4, { steps: 8 });
  await page.waitForTimeout(400);
  const scrollAfter = await page.evaluate(() => document.querySelector<HTMLElement>("main .overflow-y-auto")?.scrollTop ?? 0);
  expect(scrollAfter).toBe(scrollBefore); // day columns must not crawl
  // A list drag must not spawn a hover card: there is none to spawn.
  await page.mouse.move(dayBox.x + dayBox.width / 2, dayBox.y + 90, { steps: 4 });
  await page.waitForTimeout(500);
  expect(await page.locator("#todo-item-active").count()).toBe(0);
  await page.mouse.up();
});

test("dropping between completed and active tasks keeps the chosen slot", async ({ page }) => {
  const today = DAY();
  await page.evaluate(
    (value) => localStorage.setItem("vertea.browser", value),
    JSON.stringify({
      config: { ...config(), firstTimeOpen: false, moveCompletedTaskToBottom: false, autoReorderTasks: false },
      lists: {
        [today]: [
          { id: 11, text: "Done one", checked: true, listId: today, desc: "", subTaskList: [], priority: 0, category: null, time: null, alarm: false, repeatingEvent: null },
          { id: 12, text: "Done two", checked: true, listId: today, desc: "", subTaskList: [], priority: 0, category: null, time: null, alarm: false, repeatingEvent: null },
          { id: 13, text: "Wanted", checked: false, listId: today, desc: "", subTaskList: [], priority: 0, category: null, time: null, alarm: false, repeatingEvent: null }
        ]
      },
      customLists: [],
      repeatingEvents: {},
      eventDates: {}
    })
  );
  await page.reload();
  await ready(page);
  const column = `#list${today}`;
  const rows = page.locator(`${column} [data-dragrow]`);
  await expect(rows).toHaveText(["Done one", "Done two", "Wanted"]);

  // "Wanted" is last; drop it between the two completed rows.
  const from = await centre(page, `${column} [data-dragrow] >> nth=2`);
  // Aim exactly on the boundary between the two completed rows.
  const box = (await page.locator(`${column} [data-dragrow] >> nth=0`).boundingBox())!;
  // Four pixels inside row 0's lower half: unambiguously "after Done one".
  await pointerDrag(page, from, { x: box.x + 24, y: box.y + box.height - 4 });
  // innerText comparisons ignore the trailing whitespace each row carries.
  await expect
    .poll(() => rows.evaluateAll((nodes) => nodes.map((node) => node.textContent?.trim() ?? "")))
    .toEqual(["Done one", "Wanted", "Done two"]);
});

test("assigns a category in the details modal and shows its chip and colour", async ({ page }) => {
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Categories" }).click();
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByPlaceholder("Category name").fill("Work");
  await page.getByRole("button", { name: "Create" }).click();
  // The dialog closes itself once the category is stored; Escape would race it.
  await expect(page.getByPlaceholder("Category name")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Categories" })).toHaveCount(0);

  await addTask(page, "ship the release");
  const overlay = await hoverRow(page, "ship the release");
  await overlay.getByRole("button", { name: "Task menu" }).click();
  await page.getByRole("combobox", { name: "Category" }).selectOption({ index: 1 });
  await page.getByRole("combobox", { name: "Priority" }).selectOption({ label: "High priority" });
  await page.keyboard.press("Escape");
  await page.reload();
  await ready(page);

  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "ship the release" });
  await expect(row.locator("[data-category-chip]")).toHaveText("Work");
  await expect(row.locator("[data-category-dot]")).toHaveAttribute("data-category-dot", "on");
  await expect(row.locator("[data-priority]")).toHaveAttribute("data-priority", "3");
});

test("a category created from the task dialog is added to the library", async ({ page }) => {
  await addTask(page, "one task");
  const overlay = await hoverRow(page, "one task");
  await overlay.getByRole("button", { name: "Task menu" }).click();

  await page.getByRole("combobox", { name: "Category" }).selectOption("__new");
  await page.getByPlaceholder("Category name").fill("Errands");
  await page.getByRole("button", { name: "Create" }).click();
  await page.keyboard.press("Escape");

  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "one task" });
  await expect(row.locator("[data-category-chip]")).toHaveText("Errands");
});

test("searches by category name and opens the real task", async ({ page }) => {
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), experimentalSearch: true },
    lists: { [DAY()]: [{ ...recurringTask("ship the release"), repeatingEvent: null, category: "c1" }] },
    customLists: [],
    categories: [{ id: "c1", name: "Work", color: "#06b6d4", emoji: "", position: 0 }],
    repeatingEvents: {}, eventDates: {}
  }));
  await page.reload();
  await ready(page);

  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search tasks").fill("work");
  const hit = page.locator("[data-search-hit]").filter({ hasText: "ship the release" });
  await expect(hit).toHaveCount(1);
  await hit.click();
  await expect(page.locator("[data-todo-title]")).toContainText("ship the release");
});

test("edits a recurring series through the task dialog and updates tomorrow", async ({ page }) => {
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), firstTimeOpen: false }, lists: {}, customLists: [],
    categories: [{ id: "c1", name: "Work", color: "#06b6d4", emoji: "💼", position: 0 }],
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
  // Options render as `emoji + name`, so select the id rather than the label.
  await page.getByRole("combobox", { name: "Category" }).selectOption("c1");
  await page.keyboard.press("Escape");

  // Tomorrow's generated instance already exists and must follow the edit.
  const tomorrow = () => page.locator(`#list${DAY(1)}`).locator("[data-dragrow]", { hasText: "Daily sync" });
  await expect(tomorrow()).toHaveCount(1);
  await expect(tomorrow().locator("[data-priority]")).toHaveAttribute("data-priority", "3");
  await expect(tomorrow().locator("[data-category-chip]")).toHaveText("💼 Work");
});

test("a series edit keeps a subtask already ticked on an existing instance", async ({ page }) => {
  const template = {
    ...recurringTask("Daily standup"),
    subTaskList: [{ text: "check mail", checked: false }]
  };
  const instance = {
    ...recurringTask("Daily standup"),
    id: 991,
    subTaskList: [{ text: "check mail", checked: true }]
  };
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), firstTimeOpen: false },
    lists: { [DAY(1)]: [instance] },
    customLists: [],
    categories: [],
    repeatingEvents: { ev1: { ...recurringEvent, data: template } },
    eventDates: { [DAY(1)]: { ev1: true } }
  }));
  await page.reload();
  await ready(page);

  await page.getByTitle("Recurring tasks").click();
  await page.getByRole("button", { name: "Edit Daily standup" }).click();
  await page.getByPlaceholder("Add Subtask").fill("take notes");
  await page.getByPlaceholder("Add Subtask").press("Enter");
  await page.keyboard.press("Escape");

  // The template gained a subtask; the already-generated instance keeps its tick
  // on the first one and gains the new one unchecked.
  const stored = await page.evaluate((day) => {
    const raw = JSON.parse(localStorage.getItem("vertea.browser") as string);
    return (raw.lists[day] as { text: string; subTaskList: { text: string; checked: boolean }[] }[])[0];
  }, DAY(1) as unknown as string);
  expect(stored.subTaskList.map((sub) => [sub.text, sub.checked])).toEqual([
    ["check mail", true],
    ["take notes", false]
  ]);
});

test("a series edit rewrites every stored occurrence, including unloaded days", async ({ page }) => {
  // DAY(9) is outside the visible week, so its instance is never loaded in the UI.
  const far = DAY(9);
  const farInstance = { ...recurringTask("Daily standup"), id: 992, listId: far, repeatingEvent: "ev1" };
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), firstTimeOpen: false },
    lists: { [far]: [farInstance] },
    customLists: [],
    categories: [{ id: "c1", name: "Work", color: "#06b6d4", emoji: "💼", position: 0 }],
    repeatingEvents: { ev1: recurringEvent },
    eventDates: { [far]: { ev1: true } }
  }));
  await page.reload();
  await ready(page);

  await page.getByTitle("Recurring tasks").click();
  await page.getByRole("button", { name: "Edit Daily standup" }).click();
  await page.locator("[data-todo-title]").dblclick();
  const title = page.locator("[data-todo-title-input]");
  await title.fill("Daily sync");
  await title.press("Enter");
  await page.keyboard.press("Escape");

  const stored = await page.evaluate((day) => {
    const raw = JSON.parse(localStorage.getItem("vertea.browser") as string);
    return (raw.lists[day] as { text: string }[]).map((task) => task.text);
  }, far as unknown as string);
  expect(stored).toEqual(["Daily sync"]);
});

test("the calendar popover highlights the selected day, not today", async ({ page }) => {
  // Pick a day that is definitely not today, through the day picker's own calendar.
  const today = Number(DAY().slice(-2));
  const target = today === 15 ? 16 : 15;
  const targetId = `${DAY().slice(0, 6)}${String(target).padStart(2, "0")}`;

  await page.getByTitle("Calendar").click();
  await page.locator("[data-reka-calendar-cell-trigger]").filter({ hasText: new RegExp(`^${target}$`) }).first().click();
  await expect(page.locator(`#list${targetId}`)).toBeVisible();

  // Close and reopen: the filled cell must be the day the app moved to, and today
  // must only carry its subtle ring, never the selected fill.
  await page.keyboard.press("Escape");
  await page.getByTitle("Calendar").click();
  const selected = page.locator("[data-reka-calendar-cell-trigger][data-selected]");
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute("data-value", `${targetId.slice(0, 4)}-${targetId.slice(4, 6)}-${targetId.slice(6)}`);
});

test("the date control lives in the kebab menu, not the modal header", async ({ page }) => {
  await addTask(page, "move me");
  const overlay = await hoverRow(page, "move me");
  await overlay.getByRole("button", { name: "Task menu" }).click();

  const dialog = page.getByRole("dialog");
  // The header no longer carries a bare date input; only the date dialog has one.
  await expect(dialog.locator('header input[type="date"]')).toHaveCount(0);

  await page.getByRole("button", { name: "Task menu" }).click();
  await page.getByRole("menuitem", { name: "Change date" }).click();
  const target = DAY(2);
  await page.locator('input[type="date"]').fill(`${target.slice(0, 4)}-${target.slice(4, 6)}-${target.slice(6)}`);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // The task followed the date to its new column.
  await expect(page.locator(`#list${target}`).getByText("move me", { exact: true })).toBeVisible();
  await expect(page.locator(`#list${DAY()}`).getByText("move me", { exact: true })).toHaveCount(0);
});

test("an emoji is chosen from the collection, never typed", async ({ page }) => {
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Categories" }).click();
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByPlaceholder("Category name").fill("Work");

  await page.getByTitle("Pick an emoji").click();
  await page.getByRole("button", { name: "💼" }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByPlaceholder("Category name")).toHaveCount(0);

  // Stored as a real emoji, and drawn in front of the name.
  const stored = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("vertea.browser") as string);
    return (raw.categories as { name: string; emoji: string }[]).map((c) => [c.name, c.emoji]);
  });
  expect(stored).toEqual([["Work", "💼"]]);
  await expect(page.getByText("💼 Work")).toBeVisible();
});

test("the support dialog links to Ko-fi", async ({ page }) => {
  // The support entry lives in the sidebar's collapsed menu, which opens on hover.
  await page.locator("aside .group").hover();
  await page.getByRole("button", { name: "Support Us" }).click();
  const link = page.getByRole("button", { name: /Ko-fi/ });
  await expect(link).toBeVisible();

  const popup = page.waitForEvent("popup");
  await link.click();
  expect((await popup).url()).toBe("https://ko-fi.com/elemental898");
});

test("a category can be renamed, recoloured and deleted without losing its tasks", async ({ page }) => {
  await page.evaluate((value) => localStorage.setItem("vertea.browser", value), JSON.stringify({
    config: { ...config(), firstTimeOpen: false },
    lists: { [DAY()]: [{ id: 1, text: "keep me", checked: false, listId: DAY(), desc: "", subTaskList: [], priority: 0, category: "c1", time: null, alarm: false, repeatingEvent: null }] },
    customLists: [],
    categories: [{ id: "c1", name: "Work", color: "#06b6d4", emoji: "💼", position: 0 }],
    repeatingEvents: {},
    eventDates: {}
  }));
  await page.reload();
  await ready(page);

  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Categories" }).click();

  // Rename through the dialog, not an inline field.
  await page.getByRole("button", { name: "Edit: Work" }).click();
  await expect(page.getByPlaceholder("Category name")).toBeVisible();
  await page.getByPlaceholder("Category name").fill("Job");
  await page.getByRole("button", { name: "Save" }).click();
  // The list row and the chip both render `emoji + name`; assert the settings row
  // strictly and the chip separately.
  await expect(page.getByRole("listitem").filter({ hasText: "💼 Job" })).toBeVisible();
  await expect(page.locator(`#list${DAY()}`).locator("[data-category-chip]")).toHaveText("💼 Job");

  // Deleting asks first, then leaves the task intact and unfiled.
  await page.getByRole("button", { name: "Remove category: Job" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "💼 Job" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "keep me" });
  await expect(row).toBeVisible();
  await expect(row.locator("[data-category-chip]")).toHaveCount(0);
});

test("search is off by default and turns on from the Experimental tab", async ({ page }) => {
  // Default config: no search button, and Ctrl+K does nothing.
  await expect(page.getByTitle("Search")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Search tasks")).toHaveCount(0);

  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Experimental" }).click();
  await page.getByText("Search (Ctrl+K)").click();
  await page.keyboard.press("Escape");

  await expect(page.getByTitle("Search")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Search tasks")).toBeVisible();
});

test("interface cues are dark, soft and loud enough", async ({ page }) => {
  await page.goto("/");
  // Rendered offline in the page, so this asserts what a speaker receives
  // rather than the gain numbers in the source.
  const cues = await page.evaluate(async () => {
    // A variable path keeps TypeScript from resolving a browser-relative module.
    const modulePath = "/src/lib/sfx.ts";
    const mod = await import(/* @vite-ignore */ modulePath);
    const names = ["complete", "uncomplete", "delete", "reorder", "add", "timerStart", "timerPause", "timerStop", "timerDone", "overdue"] as const;
    const out: Record<string, { peakDb: number; attack: number; brightness: number; notes: typeof mod.CUES.add }> = {};
    for (const name of names) {
      out[name] = { ...(await mod.measureCue(name)), notes: mod.CUES[name] };
    }
    return out;
  });
  const names = Object.keys(cues);

  // Every cue clears a laptop's noise floor and none is startling. The whole
  // set sits near standard system-UI level (about -12 dBFS); a drag landing is
  // deliberately the quietest thing in the app.
  for (const name of names) {
    expect(cues[name].peakDb, `${name} too quiet`).toBeGreaterThan(-21);
    expect(cues[name].peakDb, `${name} too loud`).toBeLessThan(-8);
  }

  // Intensity stays in a narrow band: loudness is the main cause of annoyance,
  // so salience has to come from pitch and rhythm instead.
  const peaks = names.map((name) => cues[name].peakDb);
  expect(Math.max(...peaks) - Math.min(...peaks), "cue loudness spread").toBeLessThanOrEqual(8);

  // The difference between an elegant mallet and a cheap-game beep: almost no
  // energy up where the ear reads "bite", and an onset slow enough not to click.
  for (const name of names) {
    expect(cues[name].brightness, `${name} too bright`).toBeLessThan(0.08);
    expect(cues[name].attack, `${name} attacks like a click`).toBeGreaterThan(0.012);
    expect(cues[name].attack, `${name} attacks too slowly`).toBeLessThan(0.08);
  }

  // Sines alone are ineffective, so every note carries at least one partial,
  // and nothing sits above the range where age-related hearing loss bites.
  for (const name of names) {
    for (const note of cues[name].notes) {
      expect(note.partials, `${name} needs harmonics`).toBeGreaterThanOrEqual(2);
      expect(note.freq, `${name} pitched too high`).toBeLessThan(900);
      expect(note.freq, `${name} pitched too low`).toBeLessThanOrEqual(note.freq);
      expect(note.freq).toBeGreaterThan(100);
    }
  }

  // Each cue must differ in at least two of rhythm, register and shape, or the
  // pair is confusable when heard without context.
  for (const a of names) {
    for (const b of names) {
      if (a >= b) continue;
      const diffs = [
        cues[a].notes.length !== cues[b].notes.length,
        Math.abs(cues[a].notes[0].freq - cues[b].notes[0].freq) > 40,
        Math.abs(cues[a].notes[0].dur - cues[b].notes[0].dur) > 0.1
      ].filter(Boolean).length;
      expect(diffs, `${a} and ${b} are too alike`).toBeGreaterThanOrEqual(2);
    }
  }

  // Completion is the moment worth marking, so it is the loudest cue; a drag
  // landing is ambient and stays the quietest.
  expect(cues.complete.peakDb).toBeGreaterThan(cues.reorder.peakDb);
  expect(cues.reorder.peakDb).toBeLessThan(cues.add.peakDb);
  expect(cues.reorder.peakDb).toBeLessThan(cues.delete.peakDb);
  // A finished timer is a completion, but a lesser one than finishing the task.
  expect(cues.timerDone.peakDb).toBeLessThan(cues.complete.peakDb);
  expect(cues.timerDone.peakDb).toBeGreaterThan(cues.reorder.peakDb);
});

test("a reorder cue plays on every drop, not once per gesture window", async ({ page }) => {
  // Count oscillators: each cue builds one per harmonic, so a single reorder
  // drop is exactly the partial count of its note.
  await page.evaluate(() => {
    const state = window as unknown as { __oscillators: number };
    state.__oscillators = 0;
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      state.__oscillators++;
      return original.call(this);
    };
  });

  await addTask(page, "first drop");
  await addTask(page, "second drop");

  const dropTask = async () => {
    const rows = page.locator(`#list${DAY()}`).locator("[data-dragrow]");
    const source = (await rows.first().boundingBox())!;
    const target = (await rows.last().boundingBox())!;
    await page.mouse.move(source.x + 10, source.y + source.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(250); // clear the 150 ms hold threshold
    await page.mouse.move(source.x + 10, source.y + source.height / 2 + 12);
    await page.waitForTimeout(60);
    await page.mouse.move(source.x + 10, target.y + target.height - 2);
    await page.waitForTimeout(120);
    await page.mouse.up();
    await page.waitForTimeout(250);
  };

  const count = () => page.evaluate(() => (window as unknown as { __oscillators: number }).__oscillators);
  const before = await count();
  await dropTask();
  const afterFirst = await count();
  await dropTask();
  const afterSecond = await count();

  expect(afterFirst - before, "first drop plays a cue").toBeGreaterThan(0);
  // The second drop must add its own cue. A rate limit would swallow it.
  expect(afterSecond - afterFirst, "second drop plays again").toBeGreaterThan(0);
  expect(afterSecond - afterFirst).toBe(afterFirst - before);
});

test("smart parsing splits a trailing duration off the title", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  await column.locator(".new-todo-input").fill("Meditate for 15 minutes");
  await column.locator(".new-todo-input").press("Enter");
  await expect(column.getByText("Meditate", { exact: true })).toBeVisible();
  // The duration phrase is gone from the title and lives on the badge.
  await expect(column.getByText("15 minutes", { exact: true })).toHaveCount(0);
  await expect(column.locator("[data-timer-toggle]", { hasText: "15m" })).toBeVisible();
});

test("a duration badge becomes a play button, then a running clock with a progress bar", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  // Seed the duration directly: the point here is the timer, and a 1-minute run
  // moves its bar visibly within the test, which a 45-minute one does not.
  await page.evaluate((today) => {
    const raw = localStorage.getItem("vertea.browser")!;
    const data = JSON.parse(raw) as { lists: Record<string, unknown[]> };
    data.lists[today] = [{ text: "Stretch", checked: false, listId: today, duration: 1, subTaskList: [] }];
    localStorage.setItem("vertea.browser", JSON.stringify(data));
  }, DAY());
  await page.reload();
  await ready(page);
  // While running the badge reads the clock, not the duration, so the button is
  // located on its own and the text is asserted separately.
  const toggle = column.locator("[data-timer-toggle]");
  await expect(toggle).toHaveText(/1m/);

  // Hover reveals the play affordance on the badge.
  await column.getByText("Stretch", { exact: true }).hover();
  await expect(toggle).toBeVisible();

  // Every control lives in the row, so nothing can cover the badge: a hover
  // card used to repeat the text and swallow the click on it.
  await expect(page.locator("#todo-item-active")).toHaveCount(0);
  const reachable = await page.evaluate(() => {
    const badge = document.querySelector("[data-timer-toggle]") as HTMLElement;
    const box = badge.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !!hit?.closest("[data-timer-toggle]");
  });
  expect(reachable).toBe(true);

  await toggle.click();
  const row = column.locator("[data-dragrow]", { hasText: "Stretch" });
  await expect(row.locator("[data-timer-clock]")).not.toHaveText("45m");
  const bar = row.locator("[data-timer-progress]");
  await expect(bar).toBeVisible();
  // A bar nobody can see is not a progress bar: the fill needs a real colour and
  // must widen as the run goes on.
  const fill = async () =>
    page.evaluate(() => {
      const inner = document.querySelector("[data-timer-progress] > div") as HTMLElement;
      return { width: inner.getBoundingClientRect().width, color: getComputedStyle(inner).backgroundColor };
    });
  const first = await fill();
  expect(first.color).not.toBe("rgba(0, 0, 0, 0)");
  expect(first.width).toBeGreaterThan(0);
  await page.waitForTimeout(1600);
  expect((await fill()).width).toBeGreaterThan(first.width);

  // Focus mode: the overlay dims the app and the row stays above it.
  await expect(page.locator("[data-focus-overlay]")).toBeVisible();
  // Prove the layering rather than trusting it: the running row must paint
  // above the dimmer, and the clock must actually advance.
  const layering = await page.evaluate(() => {
    const bar = document.querySelector("[data-timer-progress]")!;
    const row = bar.closest("[data-dragrow]") as HTMLElement;
    const overlay = document.querySelector("[data-focus-overlay]") as HTMLElement;
    return { row: Number(getComputedStyle(row).zIndex), overlay: Number(getComputedStyle(overlay).zIndex) };
  });
  expect(layering.row).toBeGreaterThan(layering.overlay);
  const clock = row.locator("[data-timer-clock]");
  const before = await clock.innerText();
  await page.waitForTimeout(1600);
  expect(await clock.innerText()).not.toBe(before);

  // Pause keeps the clock; stop clears back to the badge.
  await toggle.click();
  await expect(page.locator("[data-focus-overlay]")).toBeVisible(); // paused, still focused
  await row.locator("[data-timer-stop]").click();
  await expect(page.locator("[data-focus-overlay]")).toHaveCount(0);
  await expect(row.locator("[data-timer-toggle]", { hasText: "1m" })).toBeVisible();
});

test("a used-up timer pauses with a plus that buys more time", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  // Seed a timer that is a minute in on a one-minute plan: it is used up the
  // moment the app restores it, without waiting a real minute.
  await page.evaluate((today) => {
    const raw = localStorage.getItem("vertea.browser")!;
    const data = JSON.parse(raw) as { lists: Record<string, unknown[]> };
    data.lists[today] = [
      {
        text: "Stretch",
        id: 777,
        checked: false,
        listId: today,
        duration: 1,
        subTaskList: [],
        timer: { startedAt: Date.now(), accumulated: 60_000, running: true }
      }
    ];
    localStorage.setItem("vertea.browser", JSON.stringify(data));
  }, DAY());
  await page.reload();
  await ready(page);

  // Instead of vanishing, the row keeps its clock and swaps play for plus.
  const extend = column.locator("[data-timer-extend]");
  await expect(extend).toBeVisible();
  await expect(column.locator("[data-timer-toggle]")).toHaveCount(0);

  await extend.click();
  await page.getByRole("button", { name: "+5m" }).click();

  // The planned length now covers the work plus the five minutes bought, and
  // the run resumes, so the play control comes back and plus goes away.
  await expect(column.locator("[data-timer-toggle]")).toBeVisible();
  await expect(column.locator("[data-timer-extend]")).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate((today) => {
        const data = JSON.parse(localStorage.getItem("vertea.browser")!) as {
          lists: Record<string, { duration: number }[]>;
        };
        return data.lists[today][0]?.duration;
      }, DAY())
    )
    // At least the minute worked plus the five bought; the exact value depends
    // on how many seconds passed before the click.
    .toBeGreaterThanOrEqual(6);
  expect(
    await page.evaluate((today) => {
      const data = JSON.parse(localStorage.getItem("vertea.browser")!) as {
        lists: Record<string, { timer: { running: boolean } | null }[]>;
      };
      return data.lists[today][0]?.timer?.running;
    }, DAY())
  ).toBe(true);
});

test("priority auto-sort lifts a high-priority task above plain ones", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  // Seed directly: the point is ordering, not the priority picker UI.
  await page.evaluate((today) => {
    const raw = localStorage.getItem("vertea.browser")!;
    const data = JSON.parse(raw) as { lists: Record<string, { text: string; priority: number }[]> };
    data.lists[today] = [
      { text: "low first", priority: 0 },
      { text: "urgent", priority: 3 },
      { text: "medium", priority: 2 }
    ];
    localStorage.setItem("vertea.browser", JSON.stringify(data));
  }, DAY());
  await page.reload();
  await ready(page);

  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Experimental" }).click();
  await page.getByText("Sort tasks by priority automatically").click();
  await page.keyboard.press("Escape");

  // A new low-priority task must land below the sorted ones.
  await addTask(page, "another low");
  const texts = await column.locator("[data-dragrow]").allInnerTexts();
  const indexOf = (needle: string) => texts.findIndex((line) => line.includes(needle));
  expect(indexOf("urgent")).toBeLessThan(indexOf("medium"));
  expect(indexOf("medium")).toBeLessThan(indexOf("another low"));
});

test("an overdue task shows elapsed time in red", async ({ page }) => {
  // The due instant is derived from the day list id, so the task has to live in
  // yesterday's list. A fixed "00:30" only counted as past after half past
  // midnight; yesterday's 09:00 is always in the past whenever this runs.
  const yesterday = await page.evaluate(() => {
    const day = new Date(Date.now() - 86_400_000);
    return `${day.getFullYear()}${String(day.getMonth() + 1).padStart(2, "0")}${String(day.getDate()).padStart(2, "0")}`;
  });
  await page.evaluate((day) => {
    const raw = localStorage.getItem("vertea.browser")!;
    const data = JSON.parse(raw) as { lists: Record<string, Record<string, unknown>[]> };
    data.lists[day] = [
      { text: "overdue chore", checked: false, listId: day, time: "09:00", alarm: true }
    ];
    localStorage.setItem("vertea.browser", JSON.stringify(data));
  }, yesterday);
  await page.reload();
  await ready(page);
  const overdue = page.locator(`#list${yesterday}`).locator("[data-overdue]");
  await expect(overdue).toBeVisible();
  await expect(overdue).toHaveClass(/text-red-600/);
  // It must say how long, not just that it is late.
  await expect(overdue).not.toBeEmpty();
});

test("sync settings show the wizard entry and an honest status", async ({ page }) => {
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Sync" }).click();

  await expect(page.getByText("Not connected")).toBeVisible();
  await page.getByRole("button", { name: "Set up" }).click();

  // Provider choice is the first step; every supported provider is offered.
  const dialog = page.locator('[role="dialog"]', { hasText: "Choose where Vertea stores your data" });
  await expect(dialog).toBeVisible();
  for (const provider of ["Nextcloud", "WebDAV"]) {
    await expect(dialog.getByText(provider, { exact: true })).toBeVisible();
  }
  await dialog.getByText("Nextcloud", { exact: true }).click();
  // Step 2 replaces the intro; anchor on the dialog that still says "Sync".
  const wizard = page.locator('[role="dialog"]', { has: page.getByRole("heading", { name: "Sync" }) });
  await expect(wizard.getByRole("textbox", { name: "Server address" })).toBeVisible();
  await expect(wizard.getByRole("textbox", { name: "Username" })).toBeVisible();
  await expect(wizard.getByRole("textbox", { name: "Password or app password" })).toBeVisible();
});

test("smart parsing can be turned off in Experimental", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Experimental" }).click();
  await page.getByText('Smart parsing (type "Meditate for 15 minutes")').click();
  await page.keyboard.press("Escape");

  await column.locator(".new-todo-input").fill("Meditate for 15 minutes");
  await column.locator(".new-todo-input").press("Enter");
  // The whole sentence stays the title and no badge appears.
  await expect(column.getByText("Meditate for 15 minutes", { exact: true })).toBeVisible();
  await expect(column.locator("[data-timer-toggle]")).toHaveCount(0);
});

test("a due reminder fires a notification and its sound", async ({ page }) => {
  // Stub the browser notification and audio before the app boots so the test can
  // observe exactly what the reminder engine emits.
  await page.addInitScript(() => {
    const w = window as unknown as { __cues: string[]; __notes: string[] };
    w.__cues = [];
    w.__notes = [];
    class FakeAudio {
      src: string;
      constructor(src: string) {
        this.src = src;
      }
      addEventListener(_event: string, handler: () => void) {
        handler();
      }
      play() {
        w.__cues.push(this.src);
        return Promise.resolve();
      }
    }
    (window as unknown as { Audio: unknown }).Audio = FakeAudio;
    class FakeNotification {
      static permission = "granted";
      constructor(title: string, options: { body: string }) {
        w.__notes.push(`${title} :: ${options.body}`);
      }
    }
    (window as unknown as { Notification: unknown }).Notification = FakeNotification;
  });

  // Due in the current minute — already reached, so the engine must announce it
  // on load. (The "fires the moment the clock hits the minute" path is covered
  // deterministically with fake timers in tests/unit/reminders.spec.ts.)
  const when = await page.evaluate(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  });
  await page.evaluate(
    ({ today, time }) => {
      const raw = localStorage.getItem("vertea.browser")!;
      const data = JSON.parse(raw) as {
        lists: Record<string, { text: string; time: string | null; alarm: boolean }[]>;
        config: { notificationSound: string };
      };
      const list = data.lists[today] ?? (data.lists[today] = []);
      list.push({ text: "announce me", time, alarm: true } as never);
      data.config.notificationSound = "soft-bell";
      localStorage.setItem("vertea.browser", JSON.stringify(data));
    },
    { today: DAY(), time: when }
  );
  await page.reload();
  await ready(page);

  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __notes: string[] }).__notes.length), {
      timeout: 15_000
    })
    .toBeGreaterThan(0);

  const notes = await page.evaluate(() => (window as unknown as { __notes: string[] }).__notes);
  const cues = await page.evaluate(() => (window as unknown as { __cues: string[] }).__cues);
  expect(notes.some((line) => line.includes("announce me"))).toBe(true);
  expect(cues.some((src) => src.includes("soft-bell"))).toBe(true);
});

test("non-text row content is right-aligned and the actions still click", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  await addTask(page, "short");
  const row = column.locator("[data-dragrow]", { hasText: "short" });
  await row.hover();
  // The controls share one group flush with the right edge, floating over
  // the text column rather than shrinking it.
  const geometry = await row.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const title = el.querySelector("span.flow-root") as HTMLElement;
    const remove = el.querySelector("[data-task-remove]") as HTMLElement;
    return {
      trail: Math.round(box.right - remove.getBoundingClientRect().right),
      // The actions used to be opacity-0 until hover, reserving space that
      // read as dead row.
      removeOpacity: Number(getComputedStyle(remove).opacity),
      // The text column is the whole row, not the slot left of the controls:
      // that is what lets a wrapped title use every line's full width.
      titleWidth: Math.round(title.getBoundingClientRect().width),
      rowWidth: Math.round(box.width)
    };
  });
  expect(geometry.trail).toBeLessThan(16);
  expect(geometry.removeOpacity).toBeGreaterThan(0.2);
  expect(geometry.titleWidth).toBeGreaterThan(geometry.rowWidth - 30);
  // The actions sit far right now, so a plain click must still open the menu.
  await row.locator("[data-task-menu]").click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a category chip, time and timer all align to the right edge", async ({ page }) => {
  const day = DAY();
  await addTask(page, "Buy milk");
  await page.evaluate((d) => {
    const state = JSON.parse(localStorage.getItem("vertea.browser")!);
    state.categories = [{ id: "cat1", name: "Life", color: "#15803d", emoji: "", position: 0 }];
    state.lists[d].forEach((task: Record<string, unknown>) => {
      task.category = "cat1";
      task.time = "09:30";
      task.duration = 15;
    });
    localStorage.setItem("vertea.browser", JSON.stringify(state));
  }, day);
  await page.reload();
  await ready(page);
  const row = page.locator(`#list${day} [data-dragrow]`).first();
  const cluster = await row.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const meta = el.querySelector("[data-row-meta]") as HTMLElement;
    const title = el.querySelector("span.flow-root") as HTMLElement;
    const parts = Array.from(meta.children).map((node) => node.getBoundingClientRect());
    return {
      trail: Math.round(box.right - parts[parts.length - 1].right),
      // No dead space inside the group: each part follows the previous one.
      gaps: parts.slice(1).map((rect, index) => Math.round(rect.left - parts[index].right)),
      // The title column owns the row from its left edge, under the controls.
      titleStart: Math.round(title.getBoundingClientRect().left - box.left)
    };
  });
  expect(cluster.trail).toBeLessThan(16);
  expect(Math.max(...cluster.gaps)).toBeLessThan(16);
  expect(cluster.titleStart).toBeLessThan(16);
});

test("a task's subtask progress stays in the row and ticking one updates it", async ({ page }) => {
  const day = DAY();
  await addTask(page, "with subs");
  const row = page.locator(`#list${day}`).locator("[data-dragrow]", { hasText: "with subs" });
  await row.hover();
  await row.getByRole("button", { name: "Task menu" }).click();
  const add = page.getByPlaceholder("Add Subtask");
  for (const text of ["a", "b"]) {
    await add.fill(text);
    await add.press("Enter");
  }
  await page.keyboard.press("Escape");
  // The hover card used to be the only place a checklist was visible; the row
  // must carry the count itself so the info is not hidden behind a dialog.
  const chip = row.locator("[data-subtask-chip]");
  await expect(chip).toHaveText("0/2");
  await chip.click();
  // Tick the last one: config moves completed subtasks to the bottom, so the
  // last is the only index that does not shift out from under the click.
  await page.locator("li[data-subrow] input[type=checkbox]").nth(1).check();
  await page.keyboard.press("Escape");
  await expect(chip).toHaveText("1/2");
  await page.reload();
  await ready(page);
  await expect(page.locator(`#list${day} [data-subtask-chip]`)).toHaveText("1/2");
});

test("a hovered task stays one row: controls join it, no duplicate card", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  await addTask(page, "hover me");
  const row = column.locator("[data-dragrow]", { hasText: "hover me" });
  await row.getByText("hover me", { exact: true }).hover();
  // The card that used to appear carried its own copy of the title, so the task
  // read twice on screen. It is gone; the row owns the timer, menu and delete.
  await expect(row.locator("[data-task-menu]")).toBeVisible();
  await expect(row.locator("[data-task-remove]")).toBeVisible();
  await expect(page.locator("#todo-item-active")).toHaveCount(0);
  const copies = await page.getByText("hover me", { exact: true }).count();
  expect(copies).toBe(1);
});

test("a task renders as one row, not row plus ghost edit field", async ({ page }) => {
  const column = page.locator(`#list${DAY()}`);
  await addTask(page, "single line of content");
  await hoverRow(page, "single line of content");
  // The edit input must exist only while editing; the 3.2.0 progress-bar
  // change accidentally made it render under every non-timed task, doubling
  // each row's content.
  const row = column.locator("[data-dragrow]", { hasText: "single line of content" });
  await expect(row.locator("input")).toHaveCount(0);
  // The text lives in exactly one text-bearing span (the wrapping layout span
  // also matches hasText, so count only leaf spans that carry the words).
  const leaves = await row
    .locator("span")
    .filter({ hasText: "single line of content" })
    .evaluateAll((nodes) => nodes.filter((node) => node.children.length === 0).length);
  expect(leaves).toBe(1);
});

test("a failed sync shows a persistent toast with Retry", async ({ page }) => {
  // The browser build has no transport, so turning sync on fails for a real
  // reason rather than a stubbed one.
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Sync" }).click();
  await page.getByRole("button", { name: "Set up" }).click();
  await page.getByRole("button", { name: "Nextcloud" }).click();
  await page.getByPlaceholder("https://example.com/cloud").fill("https://box.etwan.com/cloud");
  await page.getByLabel(/username/i).fill("someone");
  await page.getByLabel(/password|app password/i).fill("secret");
  await page.getByRole("button", { name: "Test connection" }).click();
  // The probe cannot succeed without a transport either, so go on regardless.
  await expect(page.getByRole("button", { name: "Turn on sync" })).toBeVisible({ timeout: 10_000 }).catch(async () => {
    await page.getByRole("button", { name: "Test connection" }).click();
  });
  await page.getByRole("button", { name: "Turn on sync" }).click({ force: true });

  // A failed setup keeps the wizard open with the error; the toast sits under
  // the modal, and the dialog hides everything outside it from the
  // accessibility tree, so close it the way the user would.
  // Several dialogs stack (settings + sync tab); close from the topmost.
  const close = page.getByRole("button", { name: "Close" }).last();
  await close.click();
  await close.click();
  const toast = page.locator("[role=alert]", { hasText: "Sync failed" });
  await expect(toast).toBeVisible();
  await expect(toast.getByRole("button", { name: "Retry" })).toBeVisible();

  // A failure must not evaporate on its own: wait past the 5 s auto-dismiss.
  await page.waitForTimeout(6000);
  await expect(toast).toBeVisible();
});
