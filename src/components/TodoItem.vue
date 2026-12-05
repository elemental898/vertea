<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { PhCheckCircle, PhCircle } from "@phosphor-icons/vue";
import type { Task } from "../types";
import { activeTodo } from "../stores/ui";
import { config } from "../stores/config";
import { moveTodoToEnd, reorderWithConfig } from "../stores/todoLists";
import { refreshDayNotifications } from "../lib/notifications";
import { formatTime } from "../lib/date";
import { linkify } from "../lib/markdown";

const props = defineProps<{ task: Task; index: number; listId: string }>();
const editing = ref(false);
const dragging = ref(false);
const text = ref(props.task.text);
const input = ref<HTMLInputElement | null>(null);
const container = ref<HTMLElement | null>(null);
let clickTimer: ReturnType<typeof setTimeout> | null = null;

function edit() {
  text.value = props.task.text;
  editing.value = true;
  activeTodo.value = null;
  void nextTick(() => {
    input.value?.focus();
    input.value?.select();
  });
}

async function doneEdit() {
  editing.value = false;
  props.task.text = text.value;
  props.task.repeatingEvent = null;
  await reorderWithConfig(props.listId);
}

function cancelEdit() {
  text.value = props.task.text;
  editing.value = false;
}

async function toggleCheck() {
  props.task.checked = !props.task.checked;
  if (props.task.checked && config.moveCompletedTaskToBottom) moveTodoToEnd(props.listId, props.index);
  await reorderWithConfig(props.listId);
  refreshDayNotifications(props.listId);
}

function onTextClick(event: MouseEvent) {
  if ((event.target as HTMLElement).closest("a")) return;
  if (clickTimer) {
    clearTimeout(clickTimer);
    clickTimer = null;
    edit();
    return;
  }
  clickTimer = setTimeout(() => {
    clickTimer = null;
    void toggleCheck();
  }, 220);
}

function hideActive(event: MouseEvent) {
  const next = event.relatedTarget as Node | null;
  if (next && document.getElementById("todo-item-active")?.contains(next)) return;
  if (activeTodo.value?.container === container.value) activeTodo.value = null;
}

function startDrag(event: DragEvent) {
  if (!event.dataTransfer) return;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("item", JSON.stringify(props.task));
  event.dataTransfer.setData("index", String(props.index));
  activeTodo.value = null;
  dragging.value = true;
  document.getElementById("app-container")?.classList.add("dragging-item");
  if (!container.value) return;
  const rect = container.value.getBoundingClientRect();
  const ghost = container.value.cloneNode(true) as HTMLElement;
  const dark = config.darkTheme;
  ghost.style.cssText = `position:fixed;top:-1000px;left:-1000px;width:${rect.width}px;margin:0;padding:0;opacity:1;background:${dark ? "#13171d" : "#ffffff"};color:${dark ? "#c9d1d9" : "#212529"};border:1px solid ${dark ? "#30363d" : "#eaecef"};`;
  document.body.appendChild(ghost);
  event.dataTransfer.setDragImage(ghost, 16, 12);
  requestAnimationFrame(() => ghost.remove());
}

function endDrag() {
  dragging.value = false;
  document.getElementById("app-container")?.classList.remove("dragging-item");
}

function showActive() {
  if (editing.value || !container.value) return;
  activeTodo.value = {
    toDo: props.task,
    index: props.index,
    toDoListId: props.listId,
    edit,
    container: container.value
  };
}

const timeLabel = computed(() => formatTime(props.task.time, config.language));
</script>

<template>
  <div
    ref="container"
    class="border-b border-border transition-colors hover:bg-black/[0.03] dark:border-border-dark dark:hover:bg-white/[0.04]"
    :class="dragging ? 'opacity-0' : ''"
    draggable="true"
    @mouseenter="showActive"
    @mouseleave="hideActive"
    @dragstart="startDrag"
    @dragend="endDrag"
  >
    <div v-if="!editing" class="flex min-h-[26px] items-start px-2 py-0.5 text-sm leading-5">
      <span class="flex min-w-0 flex-1 items-start gap-1">
        <PhCheckCircle
          v-if="task.color !== 'none'"
          :size="12"
          weight="fill"
          :color="task.color"
          class="mt-1 shrink-0"
          :class="task.checked ? 'opacity-70' : ''"
        />
        <PhCircle v-else :size="12" class="mt-1 shrink-0 opacity-60" />
        <span
          class="min-w-0 cursor-default"
          :class="task.checked ? 'text-gray-400 line-through dark:text-gray-500' : ''"
          @click="onTextClick"
          v-html="linkify(task.text)"
        />
      </span>
      <span v-if="timeLabel" class="ml-2 flex shrink-0 items-center gap-1 text-xs opacity-60">
        {{ timeLabel }}
        <span v-if="config.notificationIndicator && task.alarm" class="inline-block h-1.5 w-1.5 rounded-full bg-red-500" />
      </span>
    </div>
    <input
      v-else
      ref="input"
      v-model="text"
      class="w-full border-none bg-transparent px-2 py-0.5 text-sm outline-none"
      @blur="doneEdit"
      @keyup.enter="doneEdit"
      @keyup.esc="cancelEdit"
    />
  </div>
</template>
