import type { Task } from "../types";
import { comparePriority, compareTasks, reorderTasksList } from "./tasks";

/**
 * Automatic priority ordering.
 *
 * A deliberate, stable sort rather than the ad-hoc "Reorder" command:
 * - unchecked before checked (a finished task never outranks open work);
 * - then priority 3 → 0;
 * - then tasks with a time before tasks without, earliest first;
 * - then the existing relative order (`indexOf` tie-break) so two equal tasks
 *   never swap around on every save.
 *
 * Ties keep insertion order because Array#sort is stable in every engine Vertea
 * ships against, and the tie-break is explicit anyway so the guarantee does not
 * rest on the engine.
 */
export function sortByPriority(tasks: Task[], sinkCompleted = true): Task[] {
  const compare = sinkCompleted ? compareTasks : comparePriority;
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => compare(a.task, b.task) || a.index - b.index)
    .map((entry) => entry.task);
}

/**
 * Re-sort a list only while it is not being manually dragged: manual order is
 * the user's explicit intent and must win over the automatic rule. Tasks in a
 * list the user has hand-ordered still sort once on load if `auto` is on.
 */
export function applyPrioritySort(tasks: Task[], enabled: boolean, sinkCompleted = true): Task[] {
  return enabled ? sortByPriority(tasks, sinkCompleted) : tasks;
}

/** Kept for parity with the manual command, which ignores config. */
export { reorderTasksList };
