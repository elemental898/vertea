import type { Task } from "../types";

export function pendingTasksCount(list: Task[] | undefined): number {
  if (!list) return 0;
  return list.filter((task) => !task.checked).length;
}

/** Unchecked first, then priority (3 high → 0 none), then time (none last). */
export function compareTasks(a: Task, b: Task): number {
  if (a.checked !== b.checked) return a.checked ? 1 : -1;
  const priorityA = a.priority ?? 0;
  const priorityB = b.priority ?? 0;
  if (priorityA !== priorityB) return priorityB - priorityA;
  if (a.time !== b.time) {
    if (a.time === null) return 1;
    if (b.time === null) return -1;
    return a.time < b.time ? -1 : 1;
  }
  return 0;
}

export function reorderTasksList(tasks: Task[]): Task[] {
  return [...tasks].sort(compareTasks);
}

export function todoListToString(tasks: Task[]): string {
  return tasks
    .map((task) => {
      let line = `- ${task.text}`;
      if (task.time) line += ` [${task.time}]`;
      return line;
    })
    .join("\n");
}
