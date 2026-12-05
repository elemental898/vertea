import type { Task } from "../types";

export const MAX_TAG_LENGTH = 24;

/**
 * 0 renders nothing. 1–3 reuse three swatches from the task colour palette in
 * `src/views/toDoModal/ColorPicker.vue` so priority reads as part of the same
 * language instead of introducing a second colour scheme.
 */
export const PRIORITY_COLORS: Record<number, string> = {
  1: "#06b6d4",
  2: "#f97316",
  3: "#ed544b"
};

export const PRIORITY_LEVELS = [0, 1, 2, 3] as const;

/** Canonical display form of a tag, or null when the input is not usable. */
export function normalizeTag(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#+/, "").replace(/\s+/g, "-");
  if (!cleaned || cleaned.length > MAX_TAG_LENGTH) return null;
  return cleaned;
}

export function addTag(tags: string[], raw: string): string[] {
  const tag = normalizeTag(raw);
  if (!tag) return tags;
  if (tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) return tags;
  return [...tags, tag];
}

export function removeTag(tags: string[], tag: string): string[] {
  const needle = tag.toLowerCase();
  return tags.filter((existing) => existing.toLowerCase() !== needle);
}

/** AND semantics: with several filters a task must carry all of them. */
export function matchesTags(task: Task, selected: string[]): boolean {
  if (selected.length === 0) return true;
  const owned = new Set((task.tags ?? []).map((tag) => tag.toLowerCase()));
  return selected.every((tag) => owned.has(tag.toLowerCase()));
}

/** Every tag in use, deduped case-insensitively, sorted for the filter bar. */
export function allTags(lists: Record<string, Task[]>): string[] {
  const seen = new Map<string, string>();
  for (const tasks of Object.values(lists)) {
    for (const task of tasks) {
      for (const tag of task.tags ?? []) {
        const key = tag.toLowerCase();
        if (!seen.has(key)) seen.set(key, tag);
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
