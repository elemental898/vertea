<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { PhCheckCircle, PhCircle, PhDotsThree, PhX } from "@phosphor-icons/vue";
import { activeTodo, pushToast, selectedTodo, modalOpen, undoElement } from "../stores/ui";
import { config } from "../stores/config";
import { moveTodoToEnd, reorderWithConfig, removeTodo, insertTodo, saveList } from "../stores/todoLists";
import { refreshDayNotifications } from "../lib/notifications";
import { formatTime } from "../lib/date";
import { linkify } from "../lib/markdown";
import { categoryById } from "../stores/categories";
import { playCue } from "../lib/sfx";

const { t } = useI18n();
const item = computed(() => activeTodo.value);
const category = computed(() => categoryById(item.value?.toDo.category));
const panel = ref<HTMLElement | null>(null);

/**
 * Place the panel beside the row, never over it.
 *
 * The row's own controls (the duration badge, the stop button) live in the same
 * band the panel occupies, so covering the row made them unreachable. Below is
 * the default; when there is no room below it goes above, and if neither fits
 * it is pinned inside the viewport rather than pushed off the screen.
 */
const position = computed(() => {
  const container = item.value?.container;
  if (!container) return {};
  const rect = container.getBoundingClientRect();
  const height = panel.value?.offsetHeight || 120;
  const gap = 2;
  let top = rect.y + rect.height + gap;
  if (top + height > window.innerHeight - 8) top = rect.y - height - gap;
  if (top < 8) top = Math.max(8, Math.min(window.innerHeight - height - 8, rect.y + rect.height + gap));
  // Keep the width of the row but not its off-screen overhang.
  const width = Math.min(rect.width, window.innerWidth - 16);
  const left = Math.max(8, Math.min(rect.x, window.innerWidth - width - 8));
  return { top: `${Math.round(top)}px`, left: `${Math.round(left)}px`, width: `${Math.round(width)}px` };
});

/** A panel that only exists while the pointer stays on it or its row. */
const dragging = ref(false);
const timeLabel = computed(() => (item.value ? formatTime(item.value.toDo.time, config.language) : ""));

function onEnter(): void {
  dragging.value = true;
}

function onLeave(event: MouseEvent): void {
  dragging.value = false;
  hide(event);
}

async function toggleCheck() {
  const current = item.value;
  if (!current) return;
  current.toDo.checked = !current.toDo.checked;
  if (current.toDo.checked && config.moveCompletedTaskToBottom) moveTodoToEnd(current.toDoListId, current.index);
  activeTodo.value = null;
  await reorderWithConfig(current.toDoListId);
  refreshDayNotifications(current.toDoListId);
}

async function toggleSubTask(index: number) {
  const current = item.value;
  if (!current) return;
  const sub = current.toDo.subTaskList[index];
  sub.checked = !sub.checked;
  if (sub.checked && config.moveCompletedSubTaskToBottom) {
    current.toDo.subTaskList.push(current.toDo.subTaskList.splice(index, 1)[0]);
  }
  await saveList(current.toDoListId);
}

function showDetails() {
  const current = item.value;
  if (!current) return;
  selectedTodo.value = { toDo: current.toDo, index: current.index };
  modalOpen.todo = true;
  activeTodo.value = null;
}

async function remove() {
  const current = item.value;
  if (!current) return;
  undoElement.value = { type: "task", todo: current.toDo, index: current.index };
  removeTodo(current.toDoListId, current.index);
  playCue("delete", config.interfaceSounds);
  activeTodo.value = null;
  await saveList(current.toDoListId);
  refreshDayNotifications(current.toDoListId);
  pushToast(t("todoDetails.taskRemoved"), {
    subText: `(${t("ui.undo")})`,
    onSubText: async () => {
      const undo = undoElement.value;
      if (!undo) return;
      insertTodo(undo.todo.listId, undo.index, undo.todo);
      await saveList(undo.todo.listId);
    }
  });
}

function hide(event?: MouseEvent): void {
  // Moving within the panel, or onto the trigger row, must not close it.
  const next = (event?.relatedTarget as Node | null) ?? null;
  if (next && (panel.value?.contains(next) || item.value?.container?.contains(next))) return;
  activeTodo.value = null;
}
</script>

<template>
  <div
    v-if="item"
    id="todo-item-active"
    ref="panel"
    class="pointer-events-none fixed z-40 flex flex-col rounded-md bg-white text-sm text-[#1e1e1e] shadow-[0_2px_13px_rgba(0,0,0,0.15)] dark:bg-panel-dark dark:text-[#f7f7f7] dark:shadow-[0_2px_5px_rgba(0,0,0,0.1)]"
    :style="position"
    @mouseenter="onEnter"
    @mouseleave="onLeave"
    @wheel="hide"
  >
    <div class="pointer-events-auto flex min-h-[26px] items-start gap-1 px-2 py-0.5 leading-5">
      <button type="button" class="pointer-events-auto mt-1 shrink-0" @click="toggleCheck">
        <PhCheckCircle v-if="category" :size="12" weight="fill" :color="category.color" />
        <PhCircle v-else :size="12" class="opacity-60" />
      </button>
      <span
        class="pointer-events-auto min-w-0 flex-1 cursor-default"
        :class="item.toDo.checked ? 'text-gray-400 line-through' : ''"
        @click="toggleCheck"
        @dblclick="item.edit"
        v-html="linkify(item.toDo.text)"
      />
      <span v-if="timeLabel" class="flex shrink-0 items-center gap-1 text-xs opacity-60">
        {{ timeLabel }}
        <span v-if="config.notificationIndicator && item.toDo.alarm" class="inline-block h-1.5 w-1.5 rounded-full bg-red-500" />
      </span>
      <button type="button" class="pointer-events-auto shrink-0 rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10" @click="showDetails">
        <PhDotsThree :size="16" />
      </button>
      <button type="button" class="pointer-events-auto shrink-0 rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10" @click="remove">
        <PhX :size="14" />
      </button>
    </div>

    <ul v-if="item.toDo.subTaskList.length" class="pointer-events-auto m-0 list-none px-2 pb-1">
      <li
        v-for="(sub, index) in item.toDo.subTaskList"
        :key="index"
        class="flex items-start gap-2 py-0.5"
        :class="sub.checked ? 'opacity-60 line-through' : ''"
      >
        <input type="checkbox" :checked="sub.checked" class="mt-0.5" @change="toggleSubTask(index)" />
        <span class="min-w-0" v-html="linkify(sub.text)" />
      </li>
    </ul>
  </div>
</template>
