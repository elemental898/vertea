<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { Task } from "../types";
import { config } from "../stores/config";
import {
  addTodo,
  insertTodo,
  loadList,
  removeTodo,
  reorderWithConfig,
  saveList,
  todoLists
} from "../stores/todoLists";
import { generateInstances, loadGeneratedByDate, removeGeneratedInstances } from "../stores/repeating";
import { newTask } from "../types";
import { isBeforeToday } from "../lib/date";
import TodoItem from "./TodoItem.vue";
import ListHeader from "./ListHeader.vue";
import { refreshDayNotifications } from "../lib/notifications";

const props = defineProps<{ id: string; custom?: boolean; index?: number }>();
const emit = defineEmits<{ mounted: [id: string] }>();
const newText = ref("");
const loading = ref(true);
const dragHover = ref(false);
const dragOverIndex = ref<number | null>(null);
const input = ref<HTMLInputElement | null>(null);

const tasks = computed(() => todoLists[props.id] ?? []);
const columns = computed(() => (props.custom ? config.customColumns : config.columns));
const oldDate = computed(() => !props.custom && isBeforeToday(props.id));

onMounted(async () => {
  loading.value = true;
  await loadList(props.id);
  await loadGeneratedByDate(props.id);
  await generateInstances(props.id);
  await removeGeneratedInstances(props.id);
  loading.value = false;
  emit("mounted", props.id);
});

async function add() {
  if (!newText.value.trim()) return;
  const task = newTask(props.id, newText.value.trim());
  addTodo(task);
  newText.value = "";
  await saveList(props.id);
  refreshDayNotifications(props.id);
}

function cancel() {
  newText.value = "";
}

async function dropItem(event: DragEvent, targetIndex: number | null) {
  const raw = event.dataTransfer?.getData("item");
  const index = Number(event.dataTransfer?.getData("index"));
  if (!raw || Number.isNaN(index)) return;
  const task = JSON.parse(raw) as Task;
  const source = task.listId;
  removeTodo(source, index);
  await saveList(source);
  if (source !== props.id) task.repeatingEvent = null;
  task.listId = props.id;
  if (targetIndex === null) addTodo(task);
  else insertTodo(props.id, targetIndex, task);
  await reorderWithConfig(props.id);
  dragHover.value = false;
  refreshDayNotifications(props.id);
}
</script>

<template>
  <section
    :id="`list${id}`"
    class="flex min-w-0 flex-col px-3 pb-1 pt-2"
    :class="oldDate ? 'opacity-70' : ''"
    :style="{ flex: `0 0 ${100 / columns}%` }"
  >
    <div v-if="loading" class="mx-auto mt-24 h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
    <template v-else>
      <ListHeader :id="id" :custom="custom" :index="index" />
      <ul class="m-0 list-none p-0">
        <li v-for="(task, taskIndex) in tasks" :key="taskIndex">
          <div
            class="border-t border-transparent transition-colors"
            :class="dragOverIndex === taskIndex ? 'bg-black/[0.06] dark:bg-white/[0.10]' : ''"
            @drop="dragOverIndex = null; dropItem($event, taskIndex)"
            @dragover.prevent
            @dragenter.prevent="dragOverIndex = taskIndex"
            @dragleave="dragOverIndex = null"
          >
            <TodoItem :task="task" :index="taskIndex" :list-id="id" />
          </div>
        </li>
      </ul>
      <div
        class="flex min-h-0 flex-1 flex-col"
        :class="dragHover ? 'bg-black/[0.05] dark:bg-white/[0.08]' : ''"
        @drop="dragHover = false; dragOverIndex = null; dropItem($event, null)"
        @dragenter.self="dragHover = true"
        @dragleave.self="dragHover = false"
        @dragover.prevent
      >
        <div class="border-b border-border dark:border-border-dark">
          <input
            ref="input"
            v-model="newText"
            class="new-todo-input w-full border-none bg-transparent px-2 py-1 text-sm outline-none"
            type="text"
            @blur="add"
            @keyup.enter="add"
            @keyup.esc="cancel"
          />
        </div>
        <div class="fake-lines min-h-0 flex-1" />
      </div>
    </template>
  </section>
</template>
