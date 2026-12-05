import { reactive, ref } from "vue";
import type { RepeatingEvent, Task } from "../types";
import { db } from "../lib/db";
import { expandRule } from "../lib/recurrence";
import { todoLists, saveList, reorderWithConfig } from "./todoLists";

export const repeatingEvents = reactive<Record<string, RepeatingEvent>>({});
export const repeatingByDate = reactive<Record<string, Record<string, boolean>>>({});
export const repeatingDateCache = reactive<Record<string, string[]>>({});
export const repeatingLoaded = ref(false);

export async function loadAllRepeatingEvents(): Promise<void> {
  const events = await db.loadRepeatingEvents();
  for (const key of Object.keys(repeatingEvents)) delete repeatingEvents[key];
  Object.assign(repeatingEvents, events);
  rebuildDateCache();
  repeatingLoaded.value = true;
}

export function rebuildDateCache(): void {
  for (const key of Object.keys(repeatingDateCache)) delete repeatingDateCache[key];
  const ids = Object.keys(repeatingEvents);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const future = new Date();
  future.setFullYear(today.getFullYear() + 10);
  for (const id of ids) {
    for (const date of expandRule(repeatingEvents[id].repeatingRule, today, future)) {
      (repeatingDateCache[date] ??= []).push(id);
    }
  }
}

export async function loadGeneratedByDate(date: string): Promise<void> {
  repeatingByDate[date] = await db.loadEventDates(date);
}

/** Create this day's instance of every repeating event that has not run yet. */
export async function generateInstances(listId: string): Promise<void> {
  if (!repeatingLoaded.value) return;
  const ids = repeatingDateCache[listId] ?? [];
  if (ids.length === 0) return;
  const byDate = (repeatingByDate[listId] ??= {});
  let changed = false;
  for (const id of ids) {
    const event = repeatingEvents[id];
    if (!event || byDate[id]) continue;
    const instance: Task = JSON.parse(JSON.stringify(event.data));
    instance.listId = listId;
    instance.repeatingEvent = id;
    (todoLists[listId] ??= []).push(instance);
    byDate[id] = true;
    changed = true;
  }
  if (changed) {
    await db.saveEventDates(listId, JSON.parse(JSON.stringify(byDate)));
    await reorderWithConfig(listId);
  }
}

/** Drop instances whose repeating event no longer exists. */
export async function removeGeneratedInstances(listId: string): Promise<void> {
  if (!repeatingLoaded.value) return;
  const list = todoLists[listId];
  if (!list) return;
  let changed = false;
  for (let index = list.length - 1; index >= 0; index--) {
    const task = list[index];
    if (task.repeatingEvent && !repeatingEvents[task.repeatingEvent]) {
      if (listId < new Date().toISOString().slice(0, 10).replaceAll("-", "")) {
        task.repeatingEvent = null;
      } else {
        list.splice(index, 1);
      }
      changed = true;
    }
  }
  if (changed) await saveList(listId);
}

/**
 * Apply an edited template to a series and to every occurrence of it.
 *
 * The write goes through the data layer so days that are not loaded right now
 * are covered too. Per-instance progress survives: a subtask already ticked on
 * an occurrence stays ticked as long as its position survives the edit.
 */
export async function applySeriesTemplate(id: string, template: Task): Promise<void> {
  const event = repeatingEvents[id];
  if (!event) return;
  const clean: Task = JSON.parse(JSON.stringify(template));
  clean.listId = "";
  clean.category = template.category ?? null;
  for (const sub of clean.subTaskList) sub.checked = false;

  await saveRepeatingEvent({ ...event, data: clean });
  await db.syncRepeatingInstances(id, clean);

  // Mirror the write into the lists already in memory so the UI updates now.
  for (const date of Object.keys(todoLists)) {
    for (const task of todoLists[date]) {
      if (task.repeatingEvent !== id) continue;
      task.text = clean.text;
      task.desc = clean.desc;
      task.priority = clean.priority;
      task.category = clean.category;
      task.time = clean.time;
      task.alarm = clean.alarm;
      mergeSubtasks(task, clean);
    }
  }
}

/** Positional merge: keep the instance's own tick state, take the template's text. */
function mergeSubtasks(task: Task, template: Task): void {
  const previous = task.subTaskList ?? [];
  task.subTaskList = template.subTaskList.map((sub, index) => ({
    text: sub.text,
    checked: previous[index]?.checked ?? false
  }));
}

export async function saveRepeatingEvent(event: RepeatingEvent): Promise<void> {
  repeatingEvents[event.id] = event;
  await db.saveRepeatingEvent(JSON.parse(JSON.stringify(event)));
  rebuildDateCache();
}

export async function deleteRepeatingEvent(id: string): Promise<void> {
  delete repeatingEvents[id];
  await db.deleteRepeatingEvent(id);
  rebuildDateCache();
}

export async function markGenerated(date: string, id: string): Promise<void> {
  const byDate = (repeatingByDate[date] ??= {});
  byDate[id] = true;
  await db.saveEventDates(date, JSON.parse(JSON.stringify(byDate)));
}
