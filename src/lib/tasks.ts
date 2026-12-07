import type { Task } from "../types";

export function pendingTasksCount(list: Task[] | undefined): number {
  if (!list) return 0;
  return list.filter((task) => !task.checked).length;
}

/** Unchecked first, then priority (3 high → 0 none), then time (none last). */
export function compareTasks(a: Task, b: Task): number {
  // `checked` arrives as `null`/`undefined` from older JSON, not just `false`;
  // a strict comparison would treat those as a third state and float every
  // legacy task above a freshly created one.
  const checkedA = Boolean(a.checked);
  const checkedB = Boolean(b.checked);
  if (checkedA !== checkedB) return checkedA ? 1 : -1;
  const priorityA = a.priority ?? 0;
  const priorityB = b.priority ?? 0;
  if (priorityA !== priorityB) return priorityB - priorityA;
  // `undefined` and `null` both mean "no time"; only tasks that carry one order
  // by it, and they come before the rest.
  const timeA = a.time ?? null;
  const timeB = b.time ?? null;
  if (timeA !== timeB) {
    if (timeA === null) return 1;
    if (timeB === null) return -1;
    return timeA < timeB ? -1 : 1;
  }
  return 0;
}

/** Priority order only; no opinion about completed tasks. */
export function comparePriority(a: Task, b: Task): number {
  return compareTasks({ ...a, checked: false }, { ...b, checked: false });
}

/**
 * Sort a list for display.
 *
 * Sending completed work to the bottom is its own setting: with it off, a
 * finished task keeps its place and only priority decides.
 */
export function reorderTasksList(tasks: Task[], sinkCompleted = true): Task[] {
  return [...tasks].sort(sinkCompleted ? compareTasks : comparePriority);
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
