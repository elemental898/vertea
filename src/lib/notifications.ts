import type { Task } from "../types";
import { todoLists } from "../stores/todoLists";
import { config } from "../stores/config";
import { formatTime, isDayList, todayId } from "./date";
import { isTauri } from "./db";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { i18n } from "../i18n";

/**
 * Reminders.
 *
 * A reminder is a `time` (`HH:mm`) and `alarm` on a task inside a day list; the
 * day list's date is the rest of the due datetime, which is why the day id is
 * passed around everywhere. Two behaviours, both required by the feature:
 *
 * - **Due**: at the exact minute, notify once (system notification where the
 *   platform allows one, in-app toast otherwise) and play the alert sound.
 * - **Overdue**: a task whose due moment passed and is still unchecked stays
 *   overdue. Its row shows how long by, and the alert repeats on a slow cadence
 *   so it is not missed without becoming a siren.
 *
 * One scheduler owns every timer: replacing the whole set on any change is
 * cheaper and less error-prone than diffing, because lists are small.
 */

const REPEAT_MS = 5 * 60_000;

let dueTimers: number[] = [];
let overdueTimer: number | undefined;
/** Tasks already announced, so a reschedule does not re-fire the same minute. */
const announced = new Set<string>();

export function playNotificationSound(sound: string): void {
  if (sound === "none") return;
  const audio = new Audio(`/sounds/${soundToFile(sound)}`);
  audio.preload = "auto";
  // `canplaythrough` may already have fired for a cached file, so play as soon
  // as the data is there either way; a refused play must not throw unhandled.
  const attempt = () => void audio.play().catch(() => {});
  if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) attempt();
  else audio.addEventListener("canplaythrough", attempt, { once: true });
}

function soundToFile(sound: string): string {
  switch (sound) {
    case "pop":
      return "pop-alert.ogg";
    case "positive":
      return "positive.ogg";
    case "bell":
      return "loud-bell.ogg";
    case "soft":
      return "soft.ogg";
    case "tiny":
      return "tiny.ogg";
    case "piano":
      return "piano.ogg";
    case "soft-bell":
      return "soft-bell.ogg";
    case "metal":
      return "metal-gear.ogg";
    default:
      return "pop-alert.ogg";
  }
}

async function notify(title: string, body: string): Promise<void> {
  if (isTauri()) {
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (granted) sendNotification({ title, body });
  } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title, { body, icon: "/favicon.ico" });
  }
  playNotificationSound(config.notificationSound);
}

const TIME_RE = /^(\d{1,2}):(\d{2})$/;

/** A task's due instant, derived from its day list id plus `HH:mm`. */
export function dueAt(listId: string, task: Task): Date | null {
  if (!isDayList(listId) || typeof task.time !== "string") return null;
  const match = TIME_RE.exec(task.time.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  // `new Date` would happily roll 24:00 or 25:00 into the next day and -1:00
  // into the previous one, turning a typo into a real reminder on the wrong
  // day. Reject instead.
  if (hours > 23 || minutes > 59) return null;
  const year = Number(listId.slice(0, 4));
  const month = Number(listId.slice(4, 6)) - 1;
  const day = Number(listId.slice(6, 8));
  const due = new Date(year, month, day, hours, minutes, 0, 0);
  // A day id like 20260230 rolls into March; it is not a date we can schedule.
  if (due.getFullYear() !== year || due.getMonth() !== month || due.getDate() !== day) return null;
  return due;
}

export interface OverdueInfo {
  /** How long the task has been overdue, already localised. */
  label: string;
  ms: number;
}

/** Overdue only when the due instant is in the past and the task is open. */
export function overdueOf(listId: string, task: Task, now = Date.now()): OverdueInfo | null {
  if (task.checked) return null;
  const due = dueAt(listId, task);
  if (!due) return null;
  const ms = now - due.getTime();
  if (ms <= 0) return null;
  return { ms, label: formatSpan(ms) };
}

/** `3h 20m`, `2d 4h`, `45m` — the length overdue, at a glance. */
export function formatSpan(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days}d ${rest}h` : `${days}d`;
}

/** Every open task with a due time that has passed, newest due first. */
export function overdueTasks(now = Date.now()): { listId: string; task: Task; info: OverdueInfo }[] {
  const found: { listId: string; task: Task; info: OverdueInfo }[] = [];
  for (const [listId, tasks] of Object.entries(todoLists)) {
    if (!isDayList(listId) || !tasks) continue;
    for (const task of tasks) {
      if (!task.alarm) continue;
      const info = overdueOf(listId, task, now);
      if (info) found.push({ listId, task, info });
    }
  }
  return found.sort((a, b) => dueAt(a.listId, a.task)!.getTime() - dueAt(b.listId, b.task)!.getTime());
}

/** Identity of one alert: the task, the due moment, and what is being said. */
export function announcementKey(kind: "due" | "overdue", listId: string, task: Task): string {
  return `${kind}:${listId}:${task.id ?? task.text}:${task.time ?? ""}`;
}

function announce(task: Task, listId: string, kind: "due" | "overdue", extra?: string, repeat = false): void {
  const key = announcementKey(kind, listId, task);
  // The due moment is announced exactly once even if a save reschedules right
  // after the timer fires. Overdue *repeats* on its interval, so it bypasses
  // the dedupe deliberately.
  if (!repeat && announced.has(key)) return;
  announced.add(key);
  const title = kind === "due" ? i18n.global.t("notifications.reminderDue") : i18n.global.t("notifications.reminderOverdue");
  const time = task.time ? formatTime(task.time, config.language) : "";
  const body = extra ? `${task.text} · ${extra}` : `${task.text}${time ? ` · ${time}` : ""}`;
  void notify(title, body);
}

/**
 * Rebuild every scheduled alert.
 *
 * Rescheduling is idempotent: calling it from any list change is safe, and the
 * `announced` set stops the same task from alerting twice for the same due
 * minute when a save arrives just after the timer fired.
 */
export function rescheduleReminders(): void {
  dueTimers.forEach((timer) => window.clearTimeout(timer));
  dueTimers = [];
  window.clearInterval(overdueTimer);
  overdueTimer = undefined;
  const now = Date.now();

  for (const [listId, tasks] of Object.entries(todoLists)) {
    if (!isDayList(listId) || !tasks) continue;
    for (const task of tasks) {
      if (!task.alarm || task.checked) continue;
      const due = dueAt(listId, task);
      if (!due) continue;
      const delay = due.getTime() - now;
      if (delay <= 0) {
        // Already overdue when the app opened: one announcement, then the
        // repeating alarm below covers it.
        if (!announced.has(announcementKey("due", listId, task))) {
          const info = overdueOf(listId, task, now);
          if (info) announce(task, listId, "overdue", info.label);
        }
        continue;
      }
      // setTimeout clips above ~24.8 days; noon-of-today arithmetic is plenty
      // for a due time, and the repeat interval re-arms every launch anyway.
      if (delay > 2_147_483_647) continue;
      dueTimers.push(
        window.setTimeout(() => {
          // Tasks written before ids existed all share `undefined`, so match on
          // identity first and fall back to the exact text.
          const list = todoLists[listId] ?? [];
          const fresh = (task.id !== undefined ? list.find((entry) => entry.id === task.id) : undefined) ?? list.find((entry) => entry.text === task.text);
          if (!fresh || fresh.checked) return;
          announce(fresh, listId, "due");
        }, delay)
      );
    }
  }

  overdueTimer = window.setInterval(() => {
    const open = overdueTasks().filter((entry) => entry.task.alarm);
    if (!open.length) return;
    // One reminder per cycle: the oldest is the one that has waited longest.
    const oldest = open[0];
    announce(oldest.task, oldest.listId, "overdue", oldest.info.label, true);
  }, REPEAT_MS);
}

/** Called after any list save; the day id is no longer needed to decide. */
export function refreshDayNotifications(listId: string): void {
  void listId;
  rescheduleReminders();
}

/** The in-app banner text for tasks due today that are still open. */
export function pendingNotificationText(yesterday: Task[] | undefined, today: Task[] | undefined, t: (key: string, args?: unknown) => string): string {
  const yesterdayCount = (yesterday ?? []).filter((task) => !task.checked).length;
  const todayCount = (today ?? []).filter((task) => !task.checked).length;
  if (yesterdayCount === 0 && todayCount === 0) return t("notifications.noPendingTasksToday");
  if (yesterdayCount === 0) return t("notifications.pendingTasksToday", [todayCount]);
  if (todayCount === 0) return t("notifications.pendingTasksYesterday", [yesterdayCount]);
  return t("notifications.pendingTasksYesterdayAndToday", [yesterdayCount, todayCount]);
}

export { todayId };
