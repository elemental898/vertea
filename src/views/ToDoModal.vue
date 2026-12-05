<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "reka-ui";
import { PhBell, PhBellSlash, PhClipboard, PhCopy, PhDotsThreeVertical, PhPlusSquare, PhTrash, PhX } from "@phosphor-icons/vue";
import BaseModal from "../components/BaseModal.vue";
import ConfirmModal from "../components/ConfirmModal.vue";
import TimePicker from "./toDoModal/TimePicker.vue";
import ColorPicker from "./toDoModal/ColorPicker.vue";
import RepeatingEventEditor from "./toDoModal/RepeatingEventEditor.vue";
import DescriptionTextarea from "./toDoModal/DescriptionTextarea.vue";
import TagEditor from "./toDoModal/TagEditor.vue";
import PriorityPicker from "./toDoModal/PriorityPicker.vue";
import type { SubTask, Task } from "../types";
import { nextTaskId } from "../types";
import { config } from "../stores/config";
import { modalOpen, pushToast, selectedTodo, undoElement } from "../stores/ui";
import {
  addTodo,
  customLists,
  insertTodo,
  loadList,
  moveTodoToEnd,
  removeTodo,
  reorderWithConfig,
  saveList,
  selectedDates,
  todoLists
} from "../stores/todoLists";
import { deleteRepeatingEvent, generateInstances, rebuildDateCache, removeGeneratedInstances } from "../stores/repeating";
import { dateToInputValue, formatTime, inputValueToId, isDayList } from "../lib/date";
import { reorderTasksList } from "../lib/tasks";
import { refreshDayNotifications } from "../lib/notifications";
import { linkify } from "../lib/markdown";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const todo = ref<Task | null>(null);
const index = ref(0);
const editingTitle = ref(false);
const titleInput = ref<HTMLInputElement | null>(null);
const newSubTask = ref("");
const removeRepeatingOpen = ref(false);
const subTaskEdit = ref<number | null>(null);

watch(
  selectedTodo,
  (selection) => {
    if (!selection) return;
    const task = selection.toDo;
    task.desc ??= "";
    task.subTaskList ??= [];
    task.color ??= "none";
    task.tags ??= [];
    task.priority ??= 0;
    task.time ??= null;
    task.alarm ??= false;
    task.repeatingEvent ??= null;
    todo.value = task;
    index.value = selection.index;
  },
  { immediate: true }
);

const list = computed(() => (todo.value ? (todoLists[todo.value.listId] ?? []) : []));
const showingCalendar = computed(() => (todo.value ? isDayList(todo.value.listId) : true));
const dateValue = computed({
  get: () => (todo.value && isDayList(todo.value.listId) ? dateToInputValue(todo.value.listId) : ""),
  set: (value: string) => {
    if (value) void moveTo(inputValueToId(value));
  }
});
const pickedCustom = computed({
  get: () => (todo.value && !isDayList(todo.value.listId) ? todo.value.listId : ""),
  set: (value: string) => void moveTo(value)
});
const titleText = computed(() => (todo.value ? linkify(todo.value.text) : ""));

async function updateTodo(resetRepeating = true) {
  if (!todo.value) return;
  if (resetRepeating) todo.value.repeatingEvent = null;
  await saveList(todo.value.listId);
  refreshDayNotifications(todo.value.listId);
}

async function updateWithReorder(resetRepeating = true) {
  if (!todo.value) return;
  if (resetRepeating) todo.value.repeatingEvent = null;
  await reorderWithConfig(todo.value.listId);
  refreshDayNotifications(todo.value.listId);
}

async function checkTodo() {
  if (!todo.value) return;
  if (todo.value.checked && config.moveCompletedTaskToBottom) {
    moveTodoToEnd(todo.value.listId, index.value);
    index.value = list.value.length - 1;
  }
  await updateWithReorder();
}

async function moveTo(newListId: string) {
  if (!todo.value || !newListId || newListId === todo.value.listId) return;
  const oldListId = todo.value.listId;
  const oldList = todoLists[oldListId] ?? [];
  oldList.splice(oldList.indexOf(todo.value), 1);
  await saveList(oldListId);
  todo.value.listId = newListId;
  todo.value.repeatingEvent = null;
  if (!todoLists[newListId]) await loadList(newListId);
  todoLists[newListId].push(todo.value);
  index.value = todoLists[newListId].length - 1;
  await reorderWithConfig(newListId);
}

async function startTitleEdit() {
  editingTitle.value = true;
  await nextTick();
  titleInput.value?.focus();
  titleInput.value?.select();
}

async function doneTitleEdit() {
  editingTitle.value = false;
  await updateTodo();
}

async function addSubTask() {
  if (!todo.value) return;
  const text = newSubTask.value.trim();
  if (text) todo.value.subTaskList.push({ text, checked: false });
  newSubTask.value = "";
  await updateTodo();
}

async function removeSubTask(subIndex: number) {
  todo.value?.subTaskList.splice(subIndex, 1);
  await updateTodo();
}

async function changeSubTask(subIndex: number) {
  if (!todo.value) return;
  const sub = todo.value.subTaskList[subIndex];
  if (sub.checked && config.moveCompletedSubTaskToBottom) {
    todo.value.subTaskList.push(todo.value.subTaskList.splice(subIndex, 1)[0]);
  }
  await updateTodo();
}

/** Pointer reordering for subtasks: live splice, no native drag events. */
function startSubDrag(event: PointerEvent, from: number) {
  if (event.button !== 0 || subTaskEdit.value !== null) return;
  const list = todo.value?.subTaskList;
  const handle = event.currentTarget as HTMLElement | null;
  const row = handle?.closest("li");
  if (!list || !row) return;
  const startX = event.clientX;
  const startY = event.clientY;
  let active = false;
  let current = from;

  const move = (pointer: PointerEvent) => {
    if (!active) {
      if (Math.hypot(pointer.clientX - startX, pointer.clientY - startY) < 6) return;
      active = true;
      row.classList.add("drag-source");
      document.body.classList.add("drag-sorting");
      window.addEventListener("pointerup", up, true);
      window.addEventListener("keydown", onKey, true);
    }
    pointer.preventDefault();
    const rows = Array.from(row.parentElement?.querySelectorAll<HTMLElement>("li[data-subrow]") ?? []);
    let target = list.length - 1;
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i].getBoundingClientRect();
      if (pointer.clientY < rect.top + rect.height / 2) {
        target = i;
        break;
      }
    }
    if (target === current || target < 0 || target >= list.length) return;
    const [moved] = list.splice(current, 1);
    list.splice(target, 0, moved);
    current = target;
  };

  const up = () => {
    cleanup();
    if (active) void updateTodo();
  };

  const onKey = (key: KeyboardEvent) => {
    if (key.key !== "Escape") return;
    key.preventDefault();
    cleanup();
    void updateTodo();
  };

  const cleanup = () => {
    row.classList.remove("drag-source");
    document.body.classList.remove("drag-sorting");
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("keydown", onKey, true);
  };

  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
}

function changeTime(time: string | null) {
  if (!todo.value) return;
  todo.value.time = time;
  if (!time) todo.value.alarm = false;
  void updateWithReorder();
}

function changeAlarm() {
  if (!todo.value?.time) return;
  todo.value.alarm = !todo.value.alarm;
  void updateTodo();
}

function changeColor(color: string) {
  if (!todo.value) return;
  todo.value.color = color;
  void updateTodo();
}

function changeTags(tags: string[]) {
  if (!todo.value) return;
  todo.value.tags = tags;
  void updateTodo();
}

function changePriority(priority: number) {
  if (!todo.value) return;
  todo.value.priority = priority;
  void updateTodo();
}

function changeRepeating(id: string | null) {
  if (!todo.value) return;
  todo.value.repeatingEvent = id;
  void updateTodo(false);
}

async function remove() {
  if (!todo.value) return;
  undoElement.value = { type: "task", todo: todo.value, index: index.value };
  removeTodo(todo.value.listId, index.value);
  await saveList(undoElement.value.todo.listId);
  modalOpen.todo = false;
  pushToast(t("todoDetails.taskRemoved"), `(${t("ui.undo")})`, undoRemove);
}

async function undoRemove() {
  const undo = undoElement.value;
  if (!undo) return;
  insertTodo(undo.todo.listId, undo.index, undo.todo);
  await saveList(undo.todo.listId);
}

async function duplicate() {
  if (!todo.value) return;
  const copy: Task = JSON.parse(JSON.stringify(todo.value));
  copy.id = nextTaskId();
  copy.subTaskList = copy.subTaskList.map((sub: SubTask) => ({ text: sub.text, checked: sub.checked }));
  copy.repeatingEvent = null;
  addTodo(copy);
  await reorderWithConfig(copy.listId);
}

async function copy() {
  if (!todo.value) return;
  let text = todo.value.text;
  if (todo.value.desc) text += `\n\n${t("todoDetails.notes")}:\n\n${todo.value.desc}`;
  if (todo.value.subTaskList.length) {
    text += `\n\n${t("todoDetails.subtasks")}:\n\n`;
    for (const sub of todo.value.subTaskList) text += `- ${sub.text}\n`;
  }
  await navigator.clipboard.writeText(text);
  pushToast(t("donate.copy"));
}

async function removeAllRepeating() {
  if (!todo.value?.repeatingEvent) return;
  await deleteRepeatingEvent(todo.value.repeatingEvent);
  for (const date of selectedDates.value) await removeGeneratedInstances(date);
  rebuildDateCache();
  removeRepeatingOpen.value = false;
  modalOpen.todo = false;
}

function close() {
  modalOpen.todo = false;
}

const subtitle = computed(() => {
  if (!todo.value) return "";
  return isDayList(todo.value.listId) ? dateToInputValue(todo.value.listId) : (customLists.find((l: { id: string; name: string }) => l.id === todo.value?.listId)?.name ?? "");
});
</script>

<template>
  <BaseModal
    v-if="todo"
    :open="modalOpen.todo"
    :fullscreen="config.fullscreenToDoModal"
    width="40rem"
    @update:open="modalOpen.todo = $event"
  >
    <template #header>
      <div class="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <input
          v-if="showingCalendar"
          v-model="dateValue"
          type="date"
          class="rounded border border-transparent bg-transparent px-1 py-1 hover:border-border dark:hover:border-border-dark"
        />
        <select
          v-else
          v-model="pickedCustom"
          class="min-w-0 rounded border border-transparent bg-transparent px-1 py-1 hover:border-border dark:hover:border-border-dark"
        >
          <option v-for="custom in customLists" :key="custom.id" :value="custom.id">{{ custom.name || custom.id }}</option>
        </select>
        <select
          v-if="config.calendar && config.customList"
          :value="showingCalendar ? 'calendar' : 'custom'"
          class="rounded border border-border bg-transparent px-1 py-1 text-xs dark:border-border-dark"
          @change="(event) => moveTo((event.target as HTMLSelectElement).value === 'calendar' ? dateValue : pickedCustom || customLists[0]?.id)"
        >
          <option value="calendar">{{ $t("settings.calendar") }}</option>
          <option value="custom">{{ $t("settings.customLists") }}</option>
        </select>
      </div>
      <div class="flex items-center gap-1">
        <TimePicker :time="todo.time" @time-selected="changeTime" />
        <button
          type="button"
          class="rounded p-2 hover:bg-black/5 disabled:opacity-40 dark:hover:bg-white/10"
          :disabled="!todo.time"
          :title="$t('todoDetails.alarm')"
          @click="changeAlarm"
        >
          <PhBell v-if="todo.alarm" :size="18" weight="fill" />
          <PhBellSlash v-else :size="18" />
        </button>
        <RepeatingEventEditor
          v-if="showingCalendar"
          :repeating-event="todo.repeatingEvent"
          :todo="todo"
          @repeating-event-selected="changeRepeating"
        />
        <ColorPicker :color="todo.color" @color-selected="changeColor" />
        <DropdownMenuRoot>
          <DropdownMenuTrigger as-child>
            <button type="button" class="rounded p-2 hover:bg-black/5 dark:hover:bg-white/10">
              <PhDotsThreeVertical :size="18" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent
              class="z-[60] min-w-40 rounded-md border border-border bg-white py-1 text-sm shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark"
              :side-offset="4"
            >
              <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="copy">
                <PhClipboard /> {{ $t("donate.copy") }}
              </DropdownMenuItem>
              <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="duplicate">
                <PhCopy /> {{ $t("todoDetails.duplicate") }}
              </DropdownMenuItem>
              <DropdownMenuSeparator class="my-1 h-px bg-border dark:bg-border-dark" />
              <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-red-600 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="remove">
                <PhTrash /> {{ $t("ui.remove") }}
              </DropdownMenuItem>
              <DropdownMenuItem
                v-if="todo.repeatingEvent"
                class="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-red-600 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
                @select="removeRepeatingOpen = true"
              >
                <PhTrash /> {{ $t("ui.removeAll") }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
        <button type="button" class="rounded p-2 text-xl hover:bg-black/5 dark:hover:bg-white/10" @click="close">
          <PhX />
        </button>
      </div>
    </template>

    <div class="px-4 py-3">
      <div class="flex items-start gap-3">
        <input v-model="todo.checked" type="checkbox" class="mt-1.5 h-5 w-5" @change="checkTodo" />
        <div class="min-w-0 flex-1">
          <label
            v-if="!editingTitle"
            data-todo-title
            class="block min-h-6 cursor-text text-lg font-medium"
            :class="todo.checked ? 'line-through opacity-60' : ''"
            @dblclick="startTitleEdit"
            v-html="todo.text ? titleText : $t('todoDetails.taskTitle')"
          />
          <input
            v-else
            ref="titleInput"
            data-todo-title-input
            v-model="todo.text"
            class="w-full rounded border-2 border-black bg-transparent px-1 text-lg font-medium outline-none dark:border-white/60"
            :placeholder="$t('todoDetails.taskTitle')"
            @blur="doneTitleEdit"
            @keyup.enter="doneTitleEdit"
          />
          <DescriptionTextarea :desc="todo.desc" @updated-description="(desc: string) => { todo!.desc = desc; updateTodo(); }" />
        </div>
      </div>

      <div class="my-3 h-px bg-border dark:bg-border-dark" />

      <ul class="m-0 list-none p-0">
        <li
          v-for="(sub, subIndex) in todo.subTaskList"
          :key="subIndex"
          class="border-b border-border dark:border-border-dark"
          data-subrow
          @pointerdown="startSubDrag($event, subIndex)"
        >
          <div v-if="subTaskEdit !== subIndex" class="group flex items-center gap-3 py-2" :class="sub.checked ? 'opacity-60 line-through' : ''">
            <input type="checkbox" :checked="sub.checked" class="h-4 w-4" @change="changeSubTask(subIndex)" />
            <span class="min-w-0 flex-1 cursor-text" @dblclick="subTaskEdit = subIndex" v-html="linkify(sub.text)" />
            <button type="button" class="hidden text-gray-500 hover:text-black group-hover:block dark:hover:text-white" @click="removeSubTask(subIndex)">
              <PhTrash :size="16" />
            </button>
          </div>
          <input
            v-else
            v-model="sub.text"
            class="my-2 w-full rounded border-2 border-black bg-transparent px-1 outline-none dark:border-white/60"
            @blur="subTaskEdit = null; updateTodo()"
            @keyup.enter="subTaskEdit = null; updateTodo()"
          />
        </li>
        <li class="flex items-center gap-3 py-2">
          <PhPlusSquare :size="18" class="text-gray-400" />
          <input
            v-model="newSubTask"
            type="text"
            class="min-w-0 flex-1 border-none bg-transparent outline-none"
            :placeholder="$t('todoDetails.addSubTask')"
            @keyup.enter="addSubTask"
            @blur="addSubTask"
          />
        </li>
      </ul>

      <TagEditor :tags="todo.tags" @change="changeTags" />
      <PriorityPicker :priority="todo.priority" @change="changePriority" />
    </div>
  </BaseModal>

  <ConfirmModal
    :open="removeRepeatingOpen"
    :title="$t('ui.removeRepeatingTask')"
    :text="$t('ui.repeatingTaskRemoveConfirm')"
    :ok-text="$t('ui.remove')"
    @update:open="removeRepeatingOpen = $event"
    @ok="removeAllRepeating"
  />
</template>
