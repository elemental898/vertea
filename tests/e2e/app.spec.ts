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
    reportErrors: false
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

async function hoverOverlay(page: Page, text: string) {
  await page.locator(`#list${DAY()}`).getByText(text, { exact: true }).hover({ force: true });
  const overlay = page.locator("#todo-item-active");
  await expect(overlay).toBeVisible();
  return overlay;
}

test.beforeEach(async ({ page }) => {
  await seed(page);
  await page.goto("/");
  await ready(page);
});

test("adds, completes and persists a task", async ({ page }) => {
  await addTask(page, "Buy milk");
  const column = page.locator(`#list${DAY()}`);
  await hoverOverlay(page, "Buy milk");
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
  const overlay = await hoverOverlay(page, "Water plants");
  await overlay.locator("button").nth(1).click();

  const subInput = page.getByPlaceholder("Add Subtask");
  await subInput.fill("Kitchen");
  await subInput.press("Enter");
  await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await page.reload();
  await ready(page);
  const reopened = await hoverOverlay(page, "Water plants");
  await reopened.locator("button").nth(1).click();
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
  color: "none",
  priority: 0,
  time: null,
  alarm: false,
  repeatingEvent: "ev1",
  tags: ["Team"]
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
  const overlay = await hoverOverlay(page, "Task");
  await overlay.locator("button").nth(1).click();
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

  // A plain press inside a row must not start a drag: the checkbox still toggles.
  const first = subs.first();
  await first.locator("input[type=checkbox]").check();
  await expect(first.locator("input[type=checkbox]")).toBeChecked();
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
  // No hover action card may appear on day rows during a list drag.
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
          { id: 11, text: "Done one", checked: true, listId: today, desc: "", subTaskList: [], color: "none", priority: 0, tags: [], time: null, alarm: false, repeatingEvent: null },
          { id: 12, text: "Done two", checked: true, listId: today, desc: "", subTaskList: [], color: "none", priority: 0, tags: [], time: null, alarm: false, repeatingEvent: null },
          { id: 13, text: "Wanted", checked: false, listId: today, desc: "", subTaskList: [], color: "none", priority: 0, tags: [], time: null, alarm: false, repeatingEvent: null }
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

test("adds a tag and priority in the details modal and persists them", async ({ page }) => {
  await addTask(page, "ship the release");
  const overlay = await hoverOverlay(page, "ship the release");
  await overlay.locator("button").nth(1).click(); // open details

  const tagInput = page.getByPlaceholder("Add tag");
  await tagInput.fill("#Work");
  await tagInput.press("Enter");
  await expect(page.locator("[data-tag-edit-chip]")).toHaveText(["Work"]);


  await page.getByRole("combobox").selectOption({ label: "High priority" });
  await page.keyboard.press("Escape");
  await page.reload();
  await ready(page);

  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "ship the release" });
  await expect(row.locator("[data-tag-chip]").filter({ hasText: "Work" })).toHaveCount(1);
  await expect(row.locator("[data-priority]")).toHaveAttribute("data-priority", "3");
});

test("adding the same tag twice in different case keeps one chip", async ({ page }) => {
  await addTask(page, "one task");
  const overlay = await hoverOverlay(page, "one task");
  await overlay.locator("button").nth(1).click();
  const tagInput = page.getByPlaceholder("Add tag");
  await tagInput.fill("Work");
  await tagInput.press("Enter");
  await tagInput.fill("WORK");
  await tagInput.press("Enter");
  await expect(page.locator("[data-tag-edit-chip]")).toHaveText(["Work"]);
});

test.describe("Filter by tag", () => {
  test("filtering by a tag dims other tasks and clearing restores them", async ({ page }) => {
    await addTask(page, "tagged work");
    await addTask(page, "plain task");

    const overlay = await hoverOverlay(page, "tagged work");
    await overlay.locator("button").nth(1).click();
    const tagInput = page.getByPlaceholder("Add tag");
    await tagInput.fill("Work");
    await tagInput.press("Enter");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Filter by tag" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Work" }).click();
    await page.keyboard.press("Escape");

    const column = page.locator(`#list${DAY()}`);
    // Both rows stay in the DOM: the drag engine counts them.
    await expect(column.locator("[data-dragrow]")).toHaveCount(2);
    await expect(column.locator("li", { hasText: "plain task" })).toHaveClass(/opacity-25/);
    await expect(column.locator("li", { hasText: "tagged work" })).not.toHaveClass(/opacity-25/);

    await page.getByRole("button", { name: "Clear filter" }).click();
    await expect(column.locator("li", { hasText: "plain task" })).not.toHaveClass(/opacity-25/);
  });

  test("the filter bar survives hiding the calendar", async ({ page }) => {
    await addTask(page, "only task");
    const overlay = await hoverOverlay(page, "only task");
    await overlay.locator("button").nth(1).click();
    const tagInput = page.getByPlaceholder("Add tag");
    await tagInput.fill("Work");
    await tagInput.press("Enter");
    await page.keyboard.press("Escape");

    // Hide the calendar. Settings opens on its General tab, where "Calendar" is a
    // plain labelled checkbox; both labels exist in en.json as "Settings"/"Calendar".
    await page.getByTitle("Settings").click();
    await page.getByText("Calendar", { exact: true }).click();
    await page.keyboard.press("Escape");

    await expect(page.getByRole("button", { name: "Filter by tag" })).toBeVisible();
  });

  test("a filter outlives the tag it filters on and can still be cleared", async ({ page }) => {
    await addTask(page, "tagged work");
    await addTask(page, "plain task");
    const overlay = await hoverOverlay(page, "tagged work");
    await overlay.locator("button").nth(1).click();
    const tagInput = page.getByPlaceholder("Add tag");
    await tagInput.fill("Work");
    await tagInput.press("Enter");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Filter by tag" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Work" }).click();
    await page.keyboard.press("Escape");

    // Remove the only task carrying the filtered tag. Every remaining row stays
    // dimmed, so the filter itself must remain visible and clearable.
    const tagged = await hoverOverlay(page, "tagged work");
    await tagged.locator("button").nth(2).click();

    const column = page.locator(`#list${DAY()}`);
    await expect(column.locator("li", { hasText: "plain task" })).toHaveClass(/opacity-25/);
    // The tag is gone from every list, so the funnel menu has nothing to offer,
    // but the active chip and the clear button must both survive.
    await expect(page.getByRole("button", { name: "Filter by tag" })).toBeHidden();
    await page.getByRole("button", { name: "Clear filter" }).click();
    await expect(column.locator("li", { hasText: "plain task" })).not.toHaveClass(/opacity-25/);
  });

  test("drag still lands correctly while a filter is active", async ({ page }) => {
    await addTask(page, "alpha");
    await addTask(page, "beta");
    await addTask(page, "gamma");
    for (const text of ["alpha", "beta"]) {
      const overlay = await hoverOverlay(page, text);
      await overlay.locator("button").nth(1).click();
      const tagInput = page.getByPlaceholder("Add tag");
      await tagInput.fill("Work");
      await tagInput.press("Enter");
      await page.keyboard.press("Escape");
    }

    await page.getByRole("button", { name: "Filter by tag" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Work" }).click();
    await page.keyboard.press("Escape");

    const today = `#list${DAY()}`;
    const tomorrow = `#list${DAY(1)}`;
    const from = await centre(page, `${today} [data-dragrow] >> nth=0`);
    const to = await centre(page, `${tomorrow} .new-todo-input`);
    await pointerDrag(page, from, to);

    await expect(page.locator(tomorrow).getByText("alpha", { exact: true })).toBeVisible();
    // Compare task text only: the row also renders priority and tag chips.
    await expect
      .poll(() => page.locator(today).locator("[data-dragrow]").evaluateAll(
        (nodes) => nodes.map((node) => node.querySelector("span.min-w-0")?.textContent?.trim() ?? "")
      ))
      .toEqual(["beta", "gamma"]);
  });
});

test("searches by tag and opens the real task", async ({ page }) => {
  await addTask(page, "ship the release");
  const overlay = await hoverOverlay(page, "ship the release");
  await overlay.locator("button").nth(1).click();
  const tagInput = page.getByPlaceholder("Add tag");
  await tagInput.fill("Work");
  await tagInput.press("Enter");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search tasks").fill("work");
  const hit = page.locator("[data-search-hit]").filter({ hasText: "ship the release" });
  await expect(hit).toHaveCount(1);
  await hit.click();
  await expect(page.locator("[data-todo-title]")).toContainText("ship the release");
});

test("re-typing a tag the recurring task already has keeps it in its series", async ({ page }) => {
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

  // The generated instance carries the series tag.
  const row = page.locator(`#list${DAY()}`).locator("[data-dragrow]", { hasText: "Daily standup" });
  await expect(row.locator("[data-tag-chip]")).toHaveText(["Team"]);
  const overlay = await hoverOverlay(page, "Daily standup");
  await overlay.locator("button").nth(1).click();

  // Re-entering the same tag in different case is a no-op: `addTag` dedupes it,
  // so it must not detach the instance from its series.
  const tagInput = page.getByPlaceholder("Add tag");
  await tagInput.fill("team");
  await tagInput.press("Enter");
  await expect(page.locator("[data-tag-edit-chip]")).toHaveText(["Team"]);
  await page.keyboard.press("Escape");

  // The series link is persisted, not rendered: read it back from storage.
  const linked = await page.evaluate((day) => {
    const raw = JSON.parse(localStorage.getItem("vertea.browser") as string);
    const task = (raw.lists[day] as { text: string; repeatingEvent: string | null }[]).find(
      (candidate) => candidate.text === "Daily standup"
    );
    return task?.repeatingEvent ?? null;
  }, DAY() as unknown as string);
  expect(linked).toBe("ev1");
});
