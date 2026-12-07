import type { Category, Config, CustomList, RepeatingEvent, SearchHit, SyncConfig, Task } from "../types";
import { todayId } from "./date";
import { SCHEMA_VERSION } from "./syncCore";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

const BROWSER_STORAGE_KEY = "vertea.browser";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

interface BrowserState {
  config: Config | null;
  lists: Record<string, Task[]>;
  customLists: CustomList[];
  categories: Category[];
  repeatingEvents: Record<string, RepeatingEvent>;
  eventDates: Record<string, Record<string, boolean>>;
}

function defaultConfig(): Config {
  const today = todayId();
  const donate = new Date();
  donate.setDate(donate.getDate() + 15);
  const donateDate = `${donate.getFullYear()}-${String(donate.getMonth() + 1).padStart(2, "0")}-${String(donate.getDate()).padStart(2, "0")}`;
  return {
    darkTheme: false,
    customList: true,
    calendar: true,
    firstTimeOpen: true,
    language: "en",
    version: "3.2.0",
    checkUpdates: true,
    columns: 5,
    customColumns: 5,
    zoom: 100,
    calendarHeight: "calc(50% - 50px)",
    notificationOnStartup: true,
    notificationSound: "pop",
    openOnStartup: true,
    runInBackground: true,
    moveOldTasks: true,
    dateToShowInitialDonateModal: donateDate,
    InitialDonateModalShown: false,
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
    lastDayOpened: today,
    reportErrors: false,
    experimentalSearch: false,
    interfaceSounds: true,
    smartParsing: true,
    sortByPriority: false,
    syncEnabled: false,
    syncEveryMinutes: 15,
    syncOnChange: true,
    syncOnClose: true
  };
}

const clone = <T>(value: T): T => structuredClone(value);

const browser = {
  read(): BrowserState {
    try {
      const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<BrowserState>;
        return {
          config: parsed.config ?? null,
          lists: parsed.lists ?? {},
          customLists: parsed.customLists ?? [],
          categories: parsed.categories ?? [],
          repeatingEvents: parsed.repeatingEvents ?? {},
          eventDates: parsed.eventDates ?? {}
        };
      }
    } catch {
      /* corrupted storage falls back to a clean database */
    }
    return { config: null, lists: {}, customLists: [], categories: [], repeatingEvents: {}, eventDates: {} };
  },
  write(state: BrowserState): void {
    localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(state));
  },
  call<T>(command: string, args: Record<string, unknown> = {}): T {
    const state = this.read();
    switch (command) {
      case "get_config": {
        // A blob written by an older build lacks keys added since; fill them so
        // a missing flag never reads as "undefined" and silently disables a default.
        const merged = { ...defaultConfig(), ...(state.config ?? {}) };
        if (JSON.stringify(merged) !== JSON.stringify(state.config)) {
          state.config = merged;
          this.write(state);
        }
        return clone(merged) as T;
      }
      case "save_config":
        state.config = clone(args.config as Config);
        this.write(state);
        return undefined as T;
      case "load_list": {
        const id = args.listId as string;
        if (!state.lists[id]) {
          state.lists[id] = [];
          this.write(state);
        }
        return clone(state.lists[id]) as T;
      }
      case "save_list":
        state.lists[args.listId as string] = clone(args.tasks as Task[]);
        this.write(state);
        return undefined as T;
      case "delete_list":
        delete state.lists[args.listId as string];
        state.customLists = state.customLists.filter((list) => list.id !== args.listId);
        this.write(state);
        return undefined as T;
      case "rename_list": {
        const list = state.customLists.find((item) => item.id === args.listId);
        if (list) list.name = args.name as string;
        this.write(state);
        return undefined as T;
      }
      case "get_custom_lists":
        return clone(state.customLists) as T;
      case "save_custom_lists": {
        const next = clone(args.lists as CustomList[]);
        const keep = new Set(next.map((list) => list.id));
        for (const list of state.customLists) {
          if (!keep.has(list.id)) delete state.lists[list.id];
        }
        state.customLists = next.map((list, position) => ({ ...list, position }));
        this.write(state);
        return undefined as T;
      }
      case "get_categories":
        return clone(state.categories) as T;
      case "save_categories": {
        const next = clone(args.categories as Category[]);
        const keep = new Set(next.map((category) => category.id));
        for (const tasks of Object.values(state.lists)) {
          for (const task of tasks) {
            if (task.category && !keep.has(task.category)) task.category = null;
          }
        }
        for (const event of Object.values(state.repeatingEvents ?? {})) {
          if (event.data.category && !keep.has(event.data.category)) event.data.category = null;
        }
        state.categories = next.map((category, position) => ({ ...category, position }));
        this.write(state);
        return undefined as T;
      }
      case "sync_repeating_instances": {
        const id = String(args.id ?? "");
        const template = clone(args.template as Task);
        for (const tasks of Object.values(state.lists)) {
          for (const task of tasks) {
            if (task.repeatingEvent !== id) continue;
            task.text = template.text;
            task.desc = template.desc;
            task.priority = template.priority;
            task.category = template.category;
            task.time = template.time;
            task.alarm = template.alarm;
            task.subTaskList = template.subTaskList.map((sub, index) => ({
              text: sub.text,
              checked: task.subTaskList?.[index]?.checked ?? false
            }));
          }
        }
        this.write(state);
        return undefined as T;
      }
      case "load_repeating_events":
        return clone(state.repeatingEvents) as T;
      case "save_repeating_event": {
        const event = clone(args.event as RepeatingEvent);
        state.repeatingEvents[event.id] = event;
        this.write(state);
        return undefined as T;
      }
      case "delete_repeating_event": {
        const id = args.id as string;
        delete state.repeatingEvents[id];
        for (const date of Object.keys(state.eventDates)) {
          delete state.eventDates[date][id];
        }
        this.write(state);
        return undefined as T;
      }
      case "load_event_dates":
        return clone(state.eventDates[args.date as string] ?? {}) as T;
      case "save_event_dates":
        state.eventDates[args.date as string] = clone(args.ids as Record<string, boolean>);
        this.write(state);
        return undefined as T;
      case "clear_all_data":
        this.write({ config: null, lists: {}, customLists: [], categories: [], repeatingEvents: {}, eventDates: {} });
        return undefined as T;
      case "get_app_version":
        return "3.2.0" as T;
      case "search_tasks": {
        const needle = String(args.query ?? "").trim().toLowerCase();
        if (needle.length === 0) {
          return [] as unknown as T;
        }
        const limit = Number(args.limit ?? 50);
        const hits: SearchHit[] = [];
        for (const [listId, tasks] of Object.entries(state.lists)) {
          tasks.forEach((task, index) => {
            // Field by field, like the Rust query: joining first would let a query
            // match across a boundary that no single field contains.
            const category = state.categories.find((item) => item.id === task.category);
            const fields = [task.text, task.desc, category?.name ?? "", ...(task.subTaskList ?? []).map((sub) => sub.text)];
            if (fields.some((field) => (field ?? "").toLowerCase().includes(needle))) {
              hits.push({ listId, index, text: task.text, checked: task.checked });
            }
          });
        }
        hits.sort((a, b) => Number(a.checked) - Number(b.checked) || a.listId.localeCompare(b.listId) || a.index - b.index);
        return hits.slice(0, limit) as unknown as T;
      }
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  },
  exportJson(): string {
    const state = this.read();
    return JSON.stringify(buildBackup(state));
  },
  importJson(raw: string): void {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!("config" in data)) throw new Error("Invalid backup file");
    const config = typeof data.config === "string" ? JSON.parse(data.config) : data.config;
    const legacyCustom =
      typeof data.customTodoListIds === "string"
        ? JSON.parse(data.customTodoListIds)
        : (data.customTodoListIds ?? []);
    const state: BrowserState = {
      config: { ...defaultConfig(), ...(config as Config) },
      lists: clone((data.todoLists as Record<string, Task[]>) ?? {}),
      customLists: (legacyCustom as { listId: string; listName: string }[]).map((item, position) => ({
        id: item.listId,
        name: item.listName,
        position
      })),
      categories: clone((data.categories as Category[]) ?? []),
      repeatingEvents: clone((data.repeating_events as Record<string, RepeatingEvent>) ?? {}),
      eventDates: clone((data.repeating_events_by_date as Record<string, Record<string, boolean>>) ?? {})
    };
    this.write(state);
  }
};

function buildBackup(state: BrowserState) {
  const todoLists: Record<string, Task[]> = {};
  for (const [id, tasks] of Object.entries(state.lists)) todoLists[id] = tasks;
  return {
    config: JSON.stringify(state.config ?? defaultConfig()),
    customTodoListIds: JSON.stringify(state.customLists.map((list) => ({ listId: list.id, listName: list.name }))),
    categories: state.categories,
    todoLists,
    repeating_events: state.repeatingEvents,
    repeating_events_by_date: state.eventDates,
    vertea: { schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), engine: "browser" }
  };
}

/**
 * Commands that only read. Everything else writes and therefore marks the
 * database dirty for sync; keeping the allow-list here means new write commands
 * are tracked without remembering to hook them up.
 */
const READ_COMMANDS = new Set([
  "get_config",
  "load_list",
  "get_custom_lists",
  "get_categories",
  "load_repeating_events",
  "load_event_dates",
  "get_app_version",
  "search_tasks",
  "sync_load_config",
  "sync_test",
  "sync_pull",
  "sync_push",
  "sync_forget",
  "sync_apply"
]);

const mutationListeners = new Set<() => void>();

/** Subscribe to successful local writes. Returns an unsubscribe function. */
export function onDatabaseMutation(listener: () => void): () => void {
  mutationListeners.add(listener);
  return () => mutationListeners.delete(listener);
}

async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = isTauri() ? await invoke<T>(command, args) : await browser.call<T>(command, args);
  if (!READ_COMMANDS.has(command)) mutationListeners.forEach((listener) => listener());
  return result;
}

export const db = {
  getConfig: () => call<Config>("get_config"),
  saveConfig: (config: Config) => call<void>("save_config", { config }),
  loadList: (listId: string) => call<Task[]>("load_list", { listId }),
  saveList: (listId: string, tasks: Task[]) => call<void>("save_list", { listId, tasks }),
  deleteList: (listId: string) => call<void>("delete_list", { listId }),
  renameList: (listId: string, name: string) => call<void>("rename_list", { listId, name }),
  getCustomLists: () => call<CustomList[]>("get_custom_lists"),
  saveCustomLists: (lists: CustomList[]) => call<void>("save_custom_lists", { lists }),
  getCategories: () => call<Category[]>("get_categories"),
  saveCategories: (categories: Category[]) => call<void>("save_categories", { categories }),
  loadRepeatingEvents: () => call<Record<string, RepeatingEvent>>("load_repeating_events"),
  saveRepeatingEvent: (event: RepeatingEvent) => call<void>("save_repeating_event", { event }),
  syncRepeatingInstances: (id: string, template: Task) => call<void>("sync_repeating_instances", { id, template }),
  deleteRepeatingEvent: (id: string) => call<void>("delete_repeating_event", { id }),
  loadEventDates: (date: string) => call<Record<string, boolean>>("load_event_dates", { date }),
  saveEventDates: (date: string, ids: Record<string, boolean>) => call<void>("save_event_dates", { date, ids }),
  clearAllData: () => call<void>("clear_all_data"),
  appVersion: () => call<string>("get_app_version"),
  searchTasks: (query: string, limit = 50) => call<SearchHit[]>("search_tasks", { query, limit }),

  // ------------------------------------------------------------- sync
  syncLoadConfig: () => (isTauri() ? invoke<SyncConfig | null>("sync_load_config") : Promise.resolve(null)),
  syncSaveConfig: (config: SyncConfig) =>
    isTauri() ? invoke<void>("sync_save_config", { config }) : Promise.resolve(),
  syncTest: (config: SyncConfig) => (isTauri() ? invoke<string[]>("sync_test", { config }) : Promise.resolve(["browser"])),
  syncPull: (config: SyncConfig, stamp: number, device: string) =>
    isTauri()
      ? invoke<{ snapshot: Record<string, unknown> | null; pushed: boolean }>("sync_pull", { config, stamp, device })
      : Promise.resolve({ snapshot: null, pushed: false }),
  syncApply: (snapshot: Record<string, unknown>) =>
    isTauri() ? invoke<void>("sync_apply", { snapshot }) : Promise.resolve(),
  syncPush: (config: SyncConfig, stamp: number, device: string) =>
    isTauri() ? invoke<void>("sync_push", { config, stamp, device }) : Promise.resolve(),
  syncForget: (config: SyncConfig) => (isTauri() ? invoke<void>("sync_forget", { config }) : Promise.resolve())
};

/** Export the database through the native save dialog (Tauri) or a download (web). */
export async function exportBackup(): Promise<void> {
  if (isTauri()) {
    const path = await saveDialog({ defaultPath: "VerteaBackup.wtdb", filters: [{ name: "Vertea backup", extensions: ["wtdb", "json"] }] });
    if (!path) return;
    await invoke("export_backup", { path });
    return;
  }
  const blob = new Blob([browser.exportJson()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "VerteaBackup.wtdb";
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Import a backup selected by the user. Returns false when cancelled. */
export async function importBackup(): Promise<boolean> {
  if (isTauri()) {
    const path = await openDialog({ multiple: false, filters: [{ name: "Vertea backup", extensions: ["wtdb", "json"] }] });
    if (!path) return false;
    await invoke("import_backup", { path });
    return true;
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".wtdb,.json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(false);
      browser.importJson(await file.text());
      resolve(true);
    };
    input.oncancel = () => resolve(false);
    input.click();
  });
}

/** Full-dataset snapshot, the same shape Rust's `export_backup` writes. */
export function browserSnapshot(): Record<string, unknown> {
  return buildBackup(browser.read());
}

export const browserStorageKey = BROWSER_STORAGE_KEY;
export const browserBackend = browser;
