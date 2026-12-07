<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { Task } from "../types";
import { config } from "../stores/config";
import { addTodo, autoOrderEnabled, loadList, saveList, sortListNow, todoLists } from "../stores/todoLists";
import { generateInstances, loadGeneratedByDate, removeGeneratedInstances } from "../stores/repeating";
import { newTask } from "../types";
import { isBeforeToday } from "../lib/date";
import { dragState, isPlaceholderTask } from "../lib/dragSort";
import { playCue } from "../lib/sfx";
import TodoItem from "./TodoItem.vue";
import ListHeader from "./ListHeader.vue";
import { refreshDayNotifications } from "../lib/notifications";
import { parseDuration } from "../lib/smartParse";

const props = defineProps<{ id: string; custom?: boolean; index?: number }>();
const emit = defineEmits<{ mounted: [id: string] }>();
const newText = ref("");
const loading = ref(true);
const input = ref<HTMLInputElement | null>(null);

const tasks = computed(() => todoLists[props.id] ?? []);
const columns = computed(() => (props.custom ? config.customColumns : config.columns));
const oldDate = computed(() => !props.custom && isBeforeToday(props.id));
const listDragged = computed(
  () => dragState.active && dragState.kind === "list" && dragState.sourceListId === props.id
);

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
  // Smart parsing splits a trailing duration off the title ("Meditate for 15
  // minutes" → title "Meditate", 15-minute timer). A bare title is untouched.
  const parsed = config.smartParsing ? parseDuration(newText.value.trim()) : { text: newText.value.trim(), duration: null };
  const task = newTask(props.id, parsed.text);
  task.duration = parsed.duration;
  addTodo(task);
  playCue("add", config.interfaceSounds);
  newText.value = "";
  // Sort before the single save: a save followed by a reorder writes twice and
  // the reorder lands after the input already offered the previous order.
  if (autoOrderEnabled()) sortListNow(props.id);
  await saveList(props.id);
  refreshDayNotifications(props.id);
}

function cancel() {
  newText.value = "";
}

/** Stable key per task; placeholders share one key so they never animate. */
function keyOf(task: Task): string {
  return isPlaceholderTask(task) ? "placeholder" : String(task.id ?? task.text);
}

</script>

<template>
  <section
    :id="`list${id}`"
    class="flex min-w-0 flex-col px-3 pb-1 pt-2 transition-colors duration-200"
    :class="[
      oldDate ? 'opacity-70' : '',
      listDragged ? 'drag-list-slot' : ''
    ]"
    :style="{ flex: `0 0 ${100 / columns}%` }"
    :data-droplist="id"
  >
    <!-- A carried list leaves an empty landing slot; the chip follows the pointer. -->
    <template v-if="listDragged">
      <div class="drag-list-slot-inner flex-1" />
    </template>
    <template v-else>
      <div v-if="loading" class="mx-auto mt-24 h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      <template v-else>
        <ListHeader :id="id" :custom="custom" :index="index" />
        <div class="flex min-h-0 flex-1 flex-col">
          <TransitionGroup name="drag-row" tag="ul" class="m-0 list-none p-0">
            <li v-for="(task, taskIndex) in tasks" :key="keyOf(task)" >
              <TodoItem :task="task" :index="taskIndex" :list-id="id" />
            </li>
          </TransitionGroup>
          <div class="flex min-h-0 flex-1 flex-col">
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
        </div>
      </template>
    </template>
  </section>
</template>
