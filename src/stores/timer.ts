import { computed, reactive } from "vue";
import { playCue } from "../lib/sfx";
import { pushToast } from "./ui";
import { i18n } from "../i18n";
import { config } from "./config";
import { formatDuration } from "../lib/smartParse";
import { saveList, todoLists } from "./todoLists";
import type { Task, TaskTimer } from "../types";

/**
 * One running focus timer at a time, app-wide.
 *
 * The timer is stored on the task itself (`task.duration` + `task.timer`) so it
 * survives a reload, a sync and a device switch; this store only keeps the
 * ticking clock and the UI state derived from it. Nothing here owns data the
 * database does not already have.
 */

export interface FocusState {
  /** Id of the task being worked on, null when no timer is running or paused. */
  taskId: number | null;
  listId: string | null;
  /** Epoch ms of the last tick, so the UI re-renders once a second. */
  tick: number;
}

export const focus = reactive<FocusState>({ taskId: null, listId: null, tick: Date.now() });

let ticker: ReturnType<typeof setInterval> | undefined;

export function timerOf(task: Task | null | undefined): TaskTimer | null {
  if (!task?.timer) return null;
  const timer = task.timer;
  if (typeof timer.startedAt !== "number" || typeof timer.accumulated !== "number") return null;
  return timer;
}

/** Milliseconds a task has been worked on, including a run in progress. */
export function elapsedMs(task: Task, now = Date.now()): number {
  const timer = timerOf(task);
  if (!timer) return 0;
  return timer.accumulated + (timer.running ? Math.max(0, now - timer.startedAt) : 0);
}

/** 0..1 progress toward the planned duration, clamped so overtime reads as full. */
export function progressOf(task: Task, now = Date.now()): number {
  const planned = (task.duration ?? 0) * 60_000;
  if (!Number.isFinite(planned) || planned <= 0) return 0;
  const ratio = elapsedMs(task, now) / planned;
  return Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
}

/** `mm:ss` under an hour, `h:mm:ss` above it, so the digits never jump width. */
export function clockOf(task: Task, now = Date.now()): string {
  const total = Math.max(0, Math.floor(elapsedMs(task, now) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** True once the planned time is used up; drives the "done" affordance. */
export function isFinished(task: Task, now = Date.now()): boolean {
  const planned = (task.duration ?? 0) * 60_000;
  return planned > 0 && elapsedMs(task, now) >= planned;
}

export const runningTask = computed<Task | null>(() => {
  if (focus.taskId === null || !focus.listId) return null;
  return todoLists[focus.listId]?.find((task) => task.id === focus.taskId) ?? null;
});

export const running = computed(() => !!timerOf(runningTask.value)?.running);

function startTicker(): void {
  if (ticker) return;
  ticker = setInterval(() => {
    focus.tick = Date.now();
    // A finished run stops itself so a background tab does not gain hours of
    // "work" after the user walked away.
    const task = runningTask.value;
    if (task && isFinished(task)) void finishTimer();
  }, 1000);
}

function stopTicker(): void {
  clearInterval(ticker);
  ticker = undefined;
}

function patchTimer(listId: string, taskId: number, timer: TaskTimer | null): void {
  const task = todoLists[listId]?.find((entry) => entry.id === taskId);
  if (task) task.timer = timer;
}

export async function startTimer(listId: string, taskId: number): Promise<void> {
  const task = todoLists[listId]?.find((entry) => entry.id === taskId);
  if (!task?.duration) return;
  // Switching tasks keeps the old task's elapsed time and pauses it: two
  // timers at once would make every report a half-truth.
  if (focus.taskId !== null && focus.taskId !== taskId) await pauseTimer();
  const existing = timerOf(task);
  task.timer = {
    startedAt: Date.now(),
    // Bank what the previous run already earned before restarting the clock.
    // Reading only `accumulated` threw away the live segment: starting a task
    // that was already running reset its elapsed time to zero.
    accumulated: existing ? elapsedMs(task) : 0,
    running: true
  };
  focus.taskId = taskId;
  focus.listId = listId;
  focus.tick = Date.now();
  playCue("timerStart", config.interfaceSounds);
  startTicker();
  await saveList(listId);
}

export async function pauseTimer(): Promise<void> {
  const task = runningTask.value;
  const timer = timerOf(task);
  if (!task || !timer || !focus.listId) return;
  if (!timer.running) return;
  task.timer = { startedAt: timer.startedAt, accumulated: elapsedMs(task), running: false };
  focus.tick = Date.now();
  playCue("timerPause", config.interfaceSounds);
  stopTicker();
  await saveList(focus.listId);
}

export async function resumeTimer(): Promise<void> {
  if (focus.taskId === null || !focus.listId) return;
  await startTimer(focus.listId, focus.taskId);
}

/**
 * The planned time is used up: pause instead of stopping. The row keeps its
 * clock and offers more time, and the work stays banked on the task rather than
 * being thrown away by a hard stop.
 */
async function finishTimer(): Promise<void> {
  const task = runningTask.value;
  const timer = timerOf(task);
  if (!task || !timer?.running || !focus.listId) return;
  task.timer = { startedAt: timer.startedAt, accumulated: elapsedMs(task), running: false };
  focus.tick = Date.now();
  playCue("timerDone", config.interfaceSounds);
  const label = formatDuration(task.duration);
  pushToast(label ? i18n.global.t("timer.finished", { duration: label }) : i18n.global.t("timer.finishedTitle"));
  stopTicker();
  await saveList(focus.listId);
}

/** Stop and clear the timer; the next start begins at zero. */
export async function stopTimer(): Promise<void> {
  const task = runningTask.value;
  const listId = focus.listId;
  if (task && listId) {
    playCue("timerStop", config.interfaceSounds);
    task.timer = null;
    await saveList(listId);
  }
  focus.taskId = null;
  focus.listId = null;
  stopTicker();
}

/**
 * Give a used-up timer more time: the planned length is overwritten with the
 * time worked so far plus the extra, so the chosen minutes are still ahead of
 * the user and the new length sticks for the task's next runs. The run resumes,
 * since asking for more time is asking to keep working.
 */
export async function extendTimer(minutes: number): Promise<void> {
  const task = runningTask.value;
  const listId = focus.listId;
  if (!task || !listId || !Number.isFinite(minutes) || minutes <= 0) return;
  const timer = timerOf(task);
  if (!timer) return;
  task.duration = Math.ceil(elapsedMs(task) / 60_000) + Math.round(minutes);
  if (!timer.running) task.timer = { startedAt: Date.now(), accumulated: elapsedMs(task), running: true };
  focus.tick = Date.now();
  playCue("timerStart", config.interfaceSounds);
  startTicker();
  await saveList(listId);
}

/** Re-arm the clock after a reload when a task was left running. */
export function restoreTimer(): void {
  for (const [listId, tasks] of Object.entries(todoLists)) {
    const task = tasks.find((entry) => timerOf(entry)?.running);
    if (task) {
      focus.taskId = task.id ?? null;
      focus.listId = listId;
      startTicker();
      return;
    }
  }
}

/** Keep the store consistent when a task is deleted or its list unloaded. */
export function forgetTask(taskId: number): void {
  if (focus.taskId !== taskId) return;
  focus.taskId = null;
  focus.listId = null;
  stopTicker();
}
