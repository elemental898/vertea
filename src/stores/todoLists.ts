import { reactive, ref } from "vue";
import type { CustomList, Task } from "../types";
import { nextTaskId } from "../types";
import { db } from "../lib/db";
import { config } from "./config";
import { reorderTasksList } from "../lib/tasks";
import { sortByPriority } from "../lib/prioritySort";

export const todoLists = reactive<Record<string, Task[]>>({});
export const customLists = reactive<CustomList[]>([]);
export const selectedDates = ref<string[]>([]);

export async function loadList(listId: string): Promise<Task[]> {
  todoLists[listId] = await db.loadList(listId);
  return todoLists[listId];
}

export async function saveList(listId: string): Promise<void> {
  await db.saveList(listId, JSON.parse(JSON.stringify(todoLists[listId] ?? [])));
}

export async function loadCustomLists(): Promise<void> {
  const lists = await db.getCustomLists();
  customLists.splice(0, customLists.length, ...lists);
}

export async function saveCustomLists(): Promise<void> {
  await db.saveCustomLists(JSON.parse(JSON.stringify(customLists)));
}

export async function addCustomList(id: string, name = ""): Promise<void> {
  customLists.push({ id, name, position: customLists.length });
  todoLists[id] = [];
  await saveCustomLists();
  await saveList(id);
}

export async function removeCustomList(id: string): Promise<void> {
  const index = customLists.findIndex((list) => list.id === id);
  if (index >= 0) customLists.splice(index, 1);
  delete todoLists[id];
  await saveCustomLists();
  await db.deleteList(id);
}

export async function renameCustomList(id: string, name: string): Promise<void> {
  const list = customLists.find((item) => item.id === id);
  if (list) list.name = name;
  await saveCustomLists();
  await db.renameList(id, name);
}

/** Tasks loaded from disk may predate stable ids; give them one lazily. */
function ensureId(task: Task): void {
  if (task.id === undefined || task.id === null) task.id = nextTaskId();
}

export function addTodo(task: Task): void {
  ensureId(task);
  (todoLists[task.listId] ??= []).push(task);
}

export function insertTodo(listId: string, index: number, task: Task): void {
  ensureId(task);
  (todoLists[listId] ??= []).splice(index, 0, task);
}

export function removeTodo(listId: string, index: number): Task | undefined {
  return todoLists[listId]?.splice(index, 1)[0];
}

export function moveTodoToEnd(listId: string, index: number): void {
  const list = todoLists[listId];
  if (list) list.push(list.splice(index, 1)[0]);
}

export function checkAllItems(listId: string): void {
  todoLists[listId]?.forEach((task) => (task.checked = true));
}

export function moveUndoneItems(originId: string, destinyId: string): number {
  const origin = todoLists[originId] ?? [];
  const destiny = (todoLists[destinyId] ??= []);
  let moved = 0;
  for (let i = origin.length - 1; i >= 0; i--) {
    if (!origin[i].checked) {
      const task = origin[i];
      task.repeatingEvent = null;
      task.listId = destinyId;
      destiny.unshift(task);
      origin.splice(i, 1);
      moved++;
    }
  }
  return moved;
}

/**
 * Is automatic ordering on?
 *
 * One flag decides this. `sortByPriority` was read by the add path while
 * `autoReorderTasks` was read here, so turning either one on sorted half the
 * time and left the list alone the rest. `autoReorderTasks` is still honoured
 * so existing configurations do not silently stop sorting.
 */
export function autoOrderEnabled(): boolean {
  return config.sortByPriority || config.autoReorderTasks;
}

/**
 * Re-order in memory, so the next save carries the order in one write.
 *
 * Replaces the contents of the existing array rather than swapping in a new
 * one: the list component is handed `todoLists[id]` as a prop, and a fresh
 * array would leave it rendering the old order until a reload.
 */
export function sortListNow(listId: string): void {
  const list = todoLists[listId];
  if (!list) return;
  list.splice(0, list.length, ...reorderTasksList(list, config.moveCompletedTaskToBottom));
}

/** Re-apply the configured order and persist it. */
export async function reorderWithConfig(listId: string): Promise<void> {
  if (autoOrderEnabled()) sortListNow(listId);
  await saveList(listId);
}
