import { reactive, ref } from "vue";
import type { ActiveTodo, SelectedTodo, Toast, UndoElement } from "../types";

export const activeTodo = ref<ActiveTodo | null>(null);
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

export interface ToastOptions {
  subText?: string;
  onSubText?: () => void;
  busy?: boolean;
  persistent?: boolean;
}

export function pushToast(text: string, options: ToastOptions = {}): number {
  const id = ++toastId;
  toasts.push({ id, text, ...options });
  armDismiss(id);
  return id;
}

/** Change a toast that is already on screen, keeping its position in the stack. */
export function updateToast(id: number, text: string, options: ToastOptions = {}): void {
  const toast = toasts.find((entry) => entry.id === id);
  if (!toast) return;
  Object.assign(toast, { text, subText: undefined, onSubText: undefined, busy: false, persistent: false }, options);
  armDismiss(id);
}

/**
 * Timers are keyed by toast so a later change cancels the earlier one. Without
 * that, a busy toast upgraded to a persistent failure still carried its
 * original 5 s timer and vanished anyway.
 */
const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>();

function armDismiss(id: number): void {
  const pending = dismissTimers.get(id);
  if (pending !== undefined) {
    clearTimeout(pending);
    dismissTimers.delete(id);
  }
  const toast = toasts.find((entry) => entry.id === id);
  if (!toast || toast.persistent) return;
  dismissTimers.set(
    id,
    setTimeout(() => {
      dismissTimers.delete(id);
      dismissToast(id);
    }, 5000)
  );
}

export function dismissToast(id: number): void {
  const pending = dismissTimers.get(id);
  if (pending !== undefined) {
    clearTimeout(pending);
    dismissTimers.delete(id);
  }
  const index = toasts.findIndex((toast) => toast.id === id);
  if (index >= 0) toasts.splice(index, 1);
}
export const listToRemove = ref<{ id: string; index: number; name: string } | null>(null);
