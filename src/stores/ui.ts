import { reactive, ref } from "vue";
import type { ActiveTodo, SelectedTodo, Toast, UndoElement } from "../types";

export const activeTodo = ref<ActiveTodo | null>(null);
export const activeCategory = ref<string | null>(null);
export const selectedTodo = ref<SelectedTodo | null>(null);
export const listToClear = ref<string | null>(null);
export const undoElement = ref<UndoElement | null>(null);
export const toasts = reactive<Toast[]>([]);
export const modalOpen = reactive({
  todo: false,
  config: false,
  about: false,
  tips: false,
  welcome: false,
  recurring: false,
  search: false,
  donate: false
});
export const importing = ref<null | string>(null);
export const editingCustomListId = ref<string | null>(null);
let toastId = 0;

export function pushToast(text: string, subText?: string, onSubText?: () => void): number {
  const id = ++toastId;
  toasts.push({ id, text, subText, onSubText });
  setTimeout(() => dismissToast(id), 5000);
  return id;
}

export function dismissToast(id: number): void {
  const index = toasts.findIndex((toast) => toast.id === id);
  if (index >= 0) toasts.splice(index, 1);
}
export const listToRemove = ref<{ id: string; index: number; name: string } | null>(null);
