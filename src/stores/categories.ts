import { computed, reactive } from "vue";
import type { Category } from "../types";
import { db } from "../lib/db";

/** Colours a new category cycles through, so nothing is ever created colourless. */
export const CATEGORY_COLORS = ["#06b6d4", "#77e785", "#f97316", "#a855f7", "#ed544b", "#eab308"];

export const categories = reactive<Category[]>([]);

export const categoryById = (id: string | null | undefined): Category | undefined =>
  id ? categories.find((category) => category.id === id) : undefined;

export const categoryOptions = computed(() => categories);

export async function loadCategories(): Promise<void> {
  categories.splice(0, categories.length, ...(await db.getCategories()));
}

export async function saveCategories(): Promise<void> {
  await db.saveCategories(JSON.parse(JSON.stringify(categories)));
  categories.splice(0, categories.length, ...(await db.getCategories()));
}

export function nextCategoryColor(): string {
  return CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length];
}

export async function createCategory(name: string, emoji = ""): Promise<Category | null> {
  const clean = name.trim();
  if (!clean) return null;
  if (categories.some((category) => category.name.toLowerCase() === clean.toLowerCase())) return null;
  const category: Category = {
    id: `c${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
    name: clean,
    color: nextCategoryColor(),
    emoji,
    position: categories.length
  };
  categories.push(category);
  await saveCategories();
  return category;
}

export function updateCategory(id: string, patch: Partial<Omit<Category, "id">>): void {
  const category = categories.find((item) => item.id === id);
  if (!category) return;
  Object.assign(category, patch);
}

export async function removeCategory(id: string): Promise<void> {
  const index = categories.findIndex((category) => category.id === id);
  if (index < 0) return;
  categories.splice(index, 1);
  await saveCategories();
}
