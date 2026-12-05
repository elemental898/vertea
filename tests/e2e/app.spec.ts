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
    version: "3.0.0",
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
});

test("adds, completes and persists a task", async ({ page }) => {
  await addTask(page, "Buy milk");
  const column = page.locator(`#list${DAY()}`);
  await hoverOverlay(page, "Buy milk");
  await column.getByText("Buy milk", { exact: true }).click();
  await expect(column.getByText("Buy milk", { exact: true })).toHaveClass(/line-through/);

  await page.reload();
  await expect(page.locator(`#list${DAY()}`).getByText("Buy milk", { exact: true })).toHaveClass(/line-through/);
});

test("creates and renames a custom list that survives reload", async ({ page }) => {
  await page.getByTitle("New Custom List").last().click();
  const nameInput = page.locator("section input[type=text]").first();
  await nameInput.fill("Groceries");
  await nameInput.press("Enter");
  await expect(page.getByText("Groceries", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Groceries", { exact: true })).toBeVisible();
});

test("toggles dark theme from settings and persists it", async ({ page }) => {
  await page.getByTitle("Settings").click();
  await page.getByRole("button", { name: "Display" }).click();
  await page.getByLabel("Dark Theme").check();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.reload();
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
  const reopened = await hoverOverlay(page, "Water plants");
  await reopened.locator("button").nth(1).click();
  await expect(page.getByText("Kitchen", { exact: true })).toBeVisible();
});

test("drags a task to another day", async ({ page }) => {
  await addTask(page, "Drag me");
  const column = page.locator(`#list${DAY()}`);
  const tomorrow = page.locator(`#list${DAY(1)}`);
  await column.getByText("Drag me", { exact: true }).dragTo(tomorrow.locator(".new-todo-input"));
  await expect(tomorrow.getByText("Drag me", { exact: true })).toBeVisible();
  await expect(column.getByText("Drag me", { exact: true })).toHaveCount(0);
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
  tags: [],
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
  const alpha = page.locator("#listc1");
  const beta = page.locator("#listc2");
  await alpha.getByText("Alpha", { exact: true }).hover();
  await alpha.locator('[draggable="true"]').first().dragTo(beta);
  await expect(page.locator('main section[id^="listc"] h4')).toHaveText(["Beta", "Alpha"]);
});
