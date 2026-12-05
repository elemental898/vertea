import type { Task } from "../types";

/** A task matches when nothing is filtered, or when it wears the chosen category. */
export function matchesCategory(task: Task, id: string | null): boolean {
  return id === null || task.category === id;
}
