export interface SubTask {
  id?: number;
  text: string;
  checked: boolean;
  editing?: boolean;
}

export interface Task {
  id?: number;
  text: string;
  checked: boolean;
  listId: string;
  desc: string;
  subTaskList: SubTask[];
  priority: number;
  category: string | null;
  time: string | null;
  alarm: boolean;
  repeatingEvent: string | null;
  /** Planned length in minutes; null when the task has no timer. */
  duration: number | null;
  /** Running timer bookkeeping, persisted so a timer survives a reload. */
  timer: TaskTimer | null;
}

export interface TaskTimer {
  /** Epoch ms the current run started. */
  startedAt: number;
  /** Total ms accumulated in previous runs of this task. */
  accumulated: number;
  /** True while the timer is counting. */
  running: boolean;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  emoji: string;
  position: number;
}

export interface SearchHit {
  listId: string;
  index: number;
  text: string;
  checked: boolean;
}

export interface RepeatingEvent {
  id: string;
  startDate?: string;
  repeatingRule: string;
  type?: string;
  ocurrencesType?: string;
  endDate?: string;
  data: Task;
}

export type SyncProvider = "nextcloud" | "webdav" | "dropbox";

/** Provider credentials; stored in the app-data dir, never in the database. */
export interface SyncConfig {
  provider: SyncProvider;
  url: string;
  username: string;
  password: string;
}

export interface CustomList {
  id: string;
  name: string;
  position: number;
}

export interface Config {
  darkTheme: boolean;
  customList: boolean;
  calendar: boolean;
  firstTimeOpen: boolean;
  language: string;
  version: string;
  checkUpdates: boolean;
  columns: number;
  customColumns: number;
  zoom: number;
  calendarHeight: string;
  notificationOnStartup: boolean;
  notificationSound: string;
  openOnStartup: boolean;
  runInBackground: boolean;
  moveOldTasks: boolean;
  dateToShowInitialDonateModal: string;
  InitialDonateModalShown: boolean;
  mainDividerPosition: number;
  darkTrayIcon: boolean;
  importing: boolean;
  compactView: boolean;
  startCalendarYesterday: boolean;
  notificationIndicator: boolean;
  autoReorderTasks: boolean;
  moveCompletedTaskToBottom: boolean;
  moveCompletedSubTaskToBottom: boolean;
  fullscreenToDoModal: boolean;
  weekStartOnMonday: boolean;
  lastDayOpened: string;
  reportErrors: boolean;
  experimentalSearch: boolean;
  interfaceSounds: boolean;
  /** Smart task parsing: "Meditate for 15 minutes" → title + duration. */
  smartParsing: boolean;
  /** Automatic priority ordering of every list. */
  sortByPriority: boolean;
  /** Sync opt-in and trigger cadence; credentials live outside the database. */
  syncEnabled: boolean;
  syncEveryMinutes: number;
  syncOnChange: boolean;
  syncOnClose: boolean;
  [key: string]: unknown;
}

export interface ActiveTodo {
  toDo: Task;
  index: number;
  toDoListId: string;
  edit: () => void;
  container: HTMLElement;
}

export interface SelectedTodo {
  toDo: Task;
  index: number;
  /** Set when the dialog edits a recurring series rather than one day's instance. */
  seriesId?: string;
}

export interface UndoElement {
  type: "task";
  todo: Task;
  index: number;
}

export interface Toast {
  id: number;
  text: string;
  subText?: string;
  onSubText?: () => void;
  /** A spinner instead of static text — used while a background job runs. */
  busy?: boolean;
  /** Never auto-dismissed. Used for failures the user has to act on. */
  persistent?: boolean;
}

let taskId = 0;

/** Monotonic id; positive means real task, negative is reserved for drag placeholders. */
export function nextTaskId(): number {
  return Date.now() * 1000 + (taskId++ % 1000);
}

export function newTask(listId: string, text = ""): Task {
  return {
    id: nextTaskId(),
    text,
    checked: false,
    listId,
    desc: "",
    subTaskList: [],
    priority: 0,
    category: null,
    time: null,
    alarm: false,
    repeatingEvent: null,
    duration: null,
    timer: null
  };
}
