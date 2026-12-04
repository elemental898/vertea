import type { Task } from "../types";
import { todoLists } from "../stores/todoLists";
import { config } from "../stores/config";
import { formatTime, todayId } from "./date";
import { isTauri } from "./db";

let timers: ReturnType<typeof setTimeout>[] = [];

export function playNotificationSound(sound: string): void {
  if (sound === "none") return;
  const audio = new Audio(`/sounds/${soundToFile(sound)}`);
  audio.addEventListener("canplaythrough", () => void audio.play());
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
    const { isPermissionGranted, requestPermission, sendNotification } = await import("@tauri-apps/plugin-notification");
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (granted) sendNotification({ title, body });
  } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title, { body, icon: "/favicon.ico" });
  }
  playNotificationSound(config.notificationSound);
}

/** Reschedule alarms for today's list (the legacy app only alerts on today). */
export function refreshDayNotifications(listId: string): void {
  if (listId !== todayId()) return;
  timers.forEach(clearTimeout);
  timers = [];
  const list: Task[] = todoLists[listId] ?? [];
  const now = new Date();
  for (const task of list) {
    if (!task.alarm || task.checked || !task.time) continue;
    const [hours, minutes] = task.time.split(":").map(Number);
    const at = new Date();
    at.setHours(hours, minutes, 0, 0);
    if (at < now) continue;
    timers.push(setTimeout(() => void notify(formatTime(task.time, config.language), task.text), at.getTime() - now.getTime()));
  }
}

export function pendingNotificationText(yesterday: Task[] | undefined, today: Task[] | undefined, t: (key: string, args?: unknown) => string): string {
  const yesterdayCount = (yesterday ?? []).filter((task) => !task.checked).length;
  const todayCount = (today ?? []).filter((task) => !task.checked).length;
  if (yesterdayCount === 0 && todayCount === 0) return t("notifications.noPendingTasksToday");
  if (yesterdayCount === 0) return t("notifications.pendingTasksToday", [todayCount]);
  if (todayCount === 0) return t("notifications.pendingTasksYesterday", [yesterdayCount]);
  return t("notifications.pendingTasksYesterdayAndToday", [yesterdayCount, todayCount]);
}
