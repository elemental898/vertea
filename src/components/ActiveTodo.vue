<script setup lang="ts">
import { computed, ref } from "vue";
import { PhAlarm, PhCheckCircle, PhCircle, PhDotsThree, PhX } from "@phosphor-icons/vue";
import { activeTodo, pushToast, selectedTodo, modalOpen, undoElement } from "../stores/ui";
import { config } from "../stores/config";
import { moveTodoToEnd, reorderWithConfig, removeTodo, insertTodo, saveList } from "../stores/todoLists";
import { refreshDayNotifications } from "../lib/notifications";
import { formatTime } from "../lib/date";
import { linkify } from "../lib/markdown";

const item = computed(() => activeTodo.value);
const position = computed(() => {
  const container = item.value?.container;
  if (!container) return {};
  const rect = container.getBoundingClientRect();
  const overlayHeight = 120;
  let top = rect.y;
  if (top + overlayHeight > window.innerHeight - 10) top = window.innerHeight - overlayHeight - 10;
  return { top: `${top}px`, left: `${rect.x}px`, width: `${rect.width}px` };
});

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
  activeTodo.value = null;
  await saveList(current.toDoListId);
  refreshDayNotifications(current.toDoListId);
  pushToast("", undefined, undefined);
  pushUndoToast();
}

function pushUndoToast() {
  pushToast(
    useI18n().t("todoDetails.taskRemoved"),
    `(${useI18n().t("ui.undo")})`,
    async () => {
      const undo = undoElement.value;
      if (!undo) return;
      insertTodo(undo.todo.listId, undo.index, undo.todo);
      await saveList(undo.todo.listId);
    }
  );
}

import { useI18n } from "vue-i18n";

function startDrag(event: DragEvent) {
  const current = item.value;
  if (!current || !event.dataTransfer) return;
  event.dataTransfer.dropEffect = "move";
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("item", JSON.stringify(current.toDo));
  event.dataTransfer.setData("index", String(current.index));
  event.dataTransfer.setDragImage(current.container, 0, 0);
  activeTodo.value = null;
  document.getElementById("app-container")?.classList.add("dragging-item");
}

function endDrag() {
  document.getElementById("app-container")?.classList.remove("dragging-item");
}

function hide() {
  activeTodo.value = null;
}

function onWheel() {
  hide();
}
const timeLabel = computed(() => (item.value ? formatTime(item.value.toDo.time, config.language) : ""));
</script>

<template>
  <div
    v-if="item"
    id="todo-item-active"
    class="fixed z-30 flex flex-col gap-1 rounded-md bg-white p-1 text-sm text-[#1e1e1e] shadow-[0_2px_13px_rgba(0,0,0,0.15)] dark:bg-panel-dark dark:text-[#f7f7f7] dark:shadow-[0_2px_5px_rgba(0,0,0,0.1)]"
    :style="position"
    draggable="true"
    @dragstart="startDrag"
    @dragend="endDrag"
    @mouseleave="hide"
    @wheel="onWheel"
  >
    <div class="flex items-start gap-1 px-1">
      <button type="button" class="mt-0.5 shrink-0" @click="toggleCheck">
        <PhCheckCircle
          v-if="item.toDo.color !== 'none'"
          :size="12"
          weight="fill"
          :color="item.toDo.color"
        />
        <PhCircle v-else :size="12" class="opacity-60" />
      </button>
      <span
        class="min-w-0 flex-1"
        :class="item.toDo.checked ? 'text-gray-400 line-through' : ''"
        @click="toggleCheck"
        @dblclick="item.edit"
        @auxclick.middle="showDetails"
        v-html="linkify(item.toDo.text)"
      />
      <span v-if="timeLabel" class="flex shrink-0 items-center gap-1 text-xs opacity-60">
        {{ timeLabel }}
        <span v-if="config.notificationIndicator && item.toDo.alarm" class="inline-block h-1.5 w-1.5 rounded-full bg-red-500" />
      </span>
      <button type="button" class="shrink-0 rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10" @click="showDetails">
        <PhDotsThree :size="16" />
      </button>
      <button type="button" class="shrink-0 rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10" @click="remove">
        <PhX :size="14" />
      </button>
    </div>

    <ul v-if="item.toDo.subTaskList.length" class="m-0 list-none px-2 pb-1">
      <li v-for="(sub, index) in item.toDo.subTaskList" :key="index" class="flex items-start gap-2 py-0.5" :class="sub.checked ? 'opacity-60 line-through' : ''">
        <input type="checkbox" :checked="sub.checked" class="mt-0.5" @change="toggleSubTask(index)" />
        <span class="min-w-0" v-html="linkify(sub.text)" />
      </li>
    </ul>
  </div>
</template>
