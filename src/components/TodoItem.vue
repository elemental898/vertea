<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { PhCheckCircle, PhCircle, PhDotsThree, PhPause, PhPlay, PhPlus, PhStop, PhX } from "@phosphor-icons/vue";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { PRIORITY_COLORS } from "../lib/priority";
import type { Task } from "../types";
import { pushToast, selectedTodo, modalOpen, undoElement } from "../stores/ui";
import { config } from "../stores/config";
import { insertTodo, moveTodoToEnd, removeTodo, reorderWithConfig, saveList } from "../stores/todoLists";
import { beginTaskDrag, dragState, isPlaceholderTask } from "../lib/dragSort";
import { refreshDayNotifications } from "../lib/notifications";
import { formatTime } from "../lib/date";
import { formatDuration, parseMinutes } from "../lib/smartParse";
import { clockOf, extendTimer, focus, isFinished, progressOf, startTimer, pauseTimer, resumeTimer, stopTimer, timerOf } from "../stores/timer";
import { overdueOf } from "../lib/notifications";
import { playCue } from "../lib/sfx";
import { linkify } from "../lib/markdown";
import { categoryById } from "../stores/categories";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const props = defineProps<{ task: Task; index: number; listId: string }>();
const editing = ref(false);
const text = ref(props.task.text);
const input = ref<HTMLInputElement | null>(null);
const container = ref<HTMLElement | null>(null);
const titleEl = ref<HTMLElement | null>(null);
/** Row hover reveals the whole title: null means clipped to one line. */
const titleHeight = ref<number | null>(null);
const titleHovered = ref(false);
const category = computed(() => categoryById(props.task.category));
let clickTimer: ReturnType<typeof setTimeout> | null = null;
let suppressClick = false;

const placeholder = computed(() => isPlaceholderTask(props.task));

function edit() {
  text.value = props.task.text;
  editing.value = true;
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
  playCue(props.task.checked ? "complete" : "uncomplete", config.interfaceSounds);
  if (props.task.checked && config.moveCompletedTaskToBottom) moveTodoToEnd(props.listId, props.index);
  await reorderWithConfig(props.listId);
  refreshDayNotifications(props.listId);
}

function onTextClick(event: MouseEvent) {
  if ((event.target as HTMLElement).closest("a")) return;
  if (suppressClick) {
    suppressClick = false;
    return;
  }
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

/** Arm a hold-to-lift drag; the engine fires only after the hold threshold. */
function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || editing.value || placeholder.value) return;
  if ((event.target as HTMLElement).closest("a")) return;
  if (event.pointerType === "mouse" && event.ctrlKey) return;
  if (dragState.kind) return; // a held item keeps other rows inert
  const node = container.value;
  if (!node) return;
  const rect = node.getBoundingClientRect();
  beginTaskDrag({
    listId: props.listId,
    index: props.index,
    width: rect.width,
    height: rect.height,
    x: event.clientX,
    y: event.clientY,
    onDragStart: () => {
      suppressClick = true;
      if (clickTimer !== null) {
        clearTimeout(clickTimer);
        clickTimer = null;
      }
    }
  });
}


/** Open the details dialog for this row. */
function showDetails(): void {
  selectedTodo.value = { toDo: props.task, index: props.index };
  modalOpen.todo = true;
}

async function remove(): Promise<void> {
  undoElement.value = { type: "task", todo: props.task, index: props.index };
  removeTodo(props.listId, props.index);
  playCue("delete", config.interfaceSounds);
  await saveList(props.listId);
  refreshDayNotifications(props.listId);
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

/** Subtask progress, so a task's checklist is legible without opening it. */
const subtaskProgress = computed(() => {
  const subs = props.task.subTaskList;
  if (!subs?.length) return null;
  return { done: subs.filter((s) => s.checked).length, total: subs.length };
});

const timeLabel = computed(() => formatTime(props.task.time, config.language));
const badge = computed(() => formatDuration(props.task.duration));
const timer = computed(() => timerOf(props.task));
/** This row owns the running timer, so it shows the clock and controls. */
const ownsTimer = computed(() => focus.taskId !== null && focus.taskId === props.task.id);
/** Read `focus.tick` so the clock and progress re-render every second. */
const clock = computed(() => (focus.tick, clockOf(props.task)));
const progress = computed(() => (focus.tick, progressOf(props.task)));
const finished = computed(() => (focus.tick, isFinished(props.task)));
const overdue = computed(() => (focus.tick, overdueOf(props.listId, props.task)));

async function toggleTimer(event: Event) {
  event.stopPropagation();
  if (ownsTimer.value) {
    if (timer.value?.running) await pauseTimer();
    else await resumeTimer();
    return;
  }
  await startTimer(props.listId, props.task.id!);
}

async function haltTimer(event: Event) {
  event.stopPropagation();
  await stopTimer();
}

/** The "more time" popover on a used-up timer. */
const moreOpen = ref(false);
const extra = ref("");
const extraInput = ref<HTMLInputElement | null>(null);

watch(moreOpen, (open) => {
  if (!open) {
    extra.value = "";
    return;
  }
  void nextTick(() => extraInput.value?.focus());
});

async function addTime(minutes: number | null) {
  if (!minutes) return;
  moreOpen.value = false;
  await extendTimer(minutes);
}

function addCustom() {
  void addTime(parseMinutes(extra.value));
}

/**
 * A long title must stay one line in the list, but hovering the row should
 * reveal the rest instead of leaving it ellipsised forever. The measured
 * height becomes a max-height so the reveal animates in both directions; a
 * running timer keeps its row open, since that is the task being worked on.
 */
async function expandTitle() {
  if (ownsTimer.value || dragState.kind) return;
  titleHovered.value = true;
  await nextTick();
  const el = titleEl.value;
  if (el) titleHeight.value = el.scrollHeight;
}

function collapseTitle() {
  titleHovered.value = false;
  titleHeight.value = null;
}

/** The bar colour is the task's priority; an unprioritised task uses accent. */
const barColor = computed(() =>
  props.task.priority > 0 ? PRIORITY_COLORS[props.task.priority] : "var(--color-accent)"
);
</script>

<template>
  <div
    ref="container"
    class="border-b border-border transition-colors hover:bg-black/[0.03] dark:border-border-dark dark:hover:bg-white/[0.04]"
    :class="[
      placeholder ? 'drag-placeholder' : '',
      ownsTimer
        ? 'relative z-30 bg-white opacity-100 shadow-[0_0_0_1px_var(--color-border)] dark:bg-surface-dark dark:shadow-[0_0_0_1px_var(--color-border-dark)]'
        : ''
    ]"
    :data-dragrow="placeholder ? undefined : ''"
    :data-placeholder="placeholder ? '' : undefined"
    @pointerdown="onPointerDown"
    @pointerenter="expandTitle"
    @pointerleave="collapseTitle"
  >
    <template v-if="placeholder">
      <div class="min-h-[26px] px-2 py-0.5" />
    </template>
    <template v-else>
      <!-- One text column: the controls float at its right, so a wrapped title
           flows under them and uses the whole row width instead of staying in
           the narrow slot they leave on the first line. -->
      <div v-if="!editing" class="group/row min-h-[26px] px-2 py-0.5 text-sm leading-5">
        <span
          ref="titleEl"
          class="flow-root transition-[max-height] duration-200 ease-out"
          :class="[
            ownsTimer ? '' : 'max-h-5 overflow-hidden',
            ownsTimer || titleHovered ? 'whitespace-normal' : 'truncate'
          ]"
          :style="!ownsTimer && titleHeight !== null ? { maxHeight: `${titleHeight}px` } : undefined"
        >
          <span data-row-meta class="float-right flex items-start gap-x-1 pt-0.5">
            <span
              v-if="task.priority > 0"
              :data-priority="task.priority"
              class="mt-1.5 ml-1 h-1.5 w-1.5 shrink-0 rounded-full"
              :style="{ background: PRIORITY_COLORS[task.priority] }"
              :title="$t(`tags.priority${task.priority}`)"
            />
            <span
              v-if="category"
              data-category-chip
              class="pointer-events-none ml-1 shrink-0 rounded bg-black/5 px-1 text-[10px] leading-4 whitespace-nowrap opacity-70 dark:bg-white/10"
              :style="{ color: category.color }"
            >{{ [category.emoji, category.name].filter(Boolean).join(" ") }}</span>
            <span v-if="timeLabel" class="ml-1 flex shrink-0 items-center gap-1 text-xs" :class="overdue ? 'text-red-600' : 'opacity-60'">
              {{ timeLabel }}
              <span v-if="config.notificationIndicator && task.alarm" class="inline-block h-1.5 w-1.5 rounded-full bg-red-500" />
            </span>
            <span v-if="overdue" data-overdue class="ml-1 shrink-0 text-[10px] leading-4 text-red-600 whitespace-nowrap">
              {{ $t("ui.overdueBy", { span: overdue.label }) }}
            </span>
            <!-- A task with subtasks must not hide them behind the dialog: the
                 count stays in the row and opens the checklist. -->
            <button
              v-if="subtaskProgress"
              type="button"
              data-subtask-chip
              class="ml-1 flex shrink-0 items-center gap-1 rounded px-1 text-[10px] leading-4 whitespace-nowrap hover:bg-black/5 dark:hover:bg-white/10"
              :class="subtaskProgress.done === subtaskProgress.total ? 'text-gray-400 dark:text-gray-500' : 'opacity-70'"
              :title="$t('todoDetails.subtasksDone', { done: subtaskProgress.done, total: subtaskProgress.total })"
              @pointerdown.stop
              @click.stop="showDetails"
            >{{ subtaskProgress.done }}/{{ subtaskProgress.total }}</button>
            <!-- Duration badge becomes the play control on hover; once running it
                 is the clock, and the row below carries the progress bar. -->
            <button
              v-if="(ownsTimer && !finished) || (!ownsTimer && badge && !task.checked)"
              type="button"
              data-timer-toggle
              class="ml-1 flex shrink-0 items-center gap-1 rounded px-1 text-xs leading-4 hover:bg-black/5 dark:hover:bg-white/10"
              :class="ownsTimer ? 'opacity-100' : 'opacity-60 group-hover/row:opacity-100'"
              :title="ownsTimer ? (timer?.running ? $t('ui.pause') : $t('ui.resume')) : $t('ui.startTimer')"
              @pointerdown.stop
              @click="toggleTimer"
            >
              <PhPause v-if="ownsTimer && timer?.running" :size="12" weight="fill" />
              <PhPlay v-else-if="ownsTimer" :size="12" weight="fill" />
              <PhPlay v-else class="opacity-0 transition-opacity group-hover/row:opacity-100" :size="12" weight="fill" />
              <span data-timer-clock>{{ ownsTimer ? clock : badge }}</span>
            </button>
            <!-- Used up: the play control becomes a plus that offers more time,
                 so the planned length can be topped up without leaving the row. -->
            <PopoverRoot v-if="ownsTimer && finished" v-model:open="moreOpen">
              <PopoverTrigger as-child>
                <button
                  type="button"
                  data-timer-extend
                  class="ml-1 flex shrink-0 items-center gap-1 rounded px-1 text-xs leading-4 text-red-600 hover:bg-black/5 dark:hover:bg-white/10"
                  :title="$t('ui.addTime')"
                  @pointerdown.stop
                >
                  <PhPlus :size="12" weight="bold" />
                  <span data-timer-clock>{{ clock }}</span>
                </button>
              </PopoverTrigger>
              <PopoverPortal>
                <PopoverContent
                  side="bottom"
                  align="end"
                  :side-offset="4"
                  class="z-[60] w-56 rounded-md border border-border bg-white p-2 shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark"
                >
                  <p class="px-1 pb-1.5 text-xs font-medium opacity-70">{{ $t("timer.needMore") }}</p>
                  <div class="flex flex-wrap gap-1">
                    <button
                      v-for="minutes in [5, 10, 15, 30]"
                      :key="minutes"
                      type="button"
                      class="rounded border border-border px-2 py-1 text-xs hover:bg-black/5 dark:border-border-dark dark:hover:bg-white/10"
                      @click="addTime(minutes)"
                    >+{{ formatDuration(minutes) }}</button>
                  </div>
                  <input
                    ref="extraInput"
                    v-model="extra"
                    inputmode="numeric"
                    class="mt-2 w-full rounded border border-border bg-transparent px-2 py-1 text-xs outline-none dark:border-border-dark"
                    :placeholder="$t('timer.morePlaceholder')"
                    @keydown.enter.prevent="addCustom"
                  />
                </PopoverContent>
              </PopoverPortal>
            </PopoverRoot>
            <button
              v-if="ownsTimer"
              type="button"
              data-timer-stop
              class="ml-1 shrink-0 rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
              :title="$t('ui.stop')"
              @pointerdown.stop
              @click="haltTimer"
            >
              <PhStop :size="12" weight="fill" />
            </button>
            <!-- Row actions sit in the row itself: a separate hover card repeated
                 the task text and covered the badge it was meant to complement. -->
            <button
              type="button"
              data-task-menu
              class="ml-1 shrink-0 rounded p-0.5 opacity-40 transition-opacity hover:bg-black/5 group-hover/row:opacity-100 focus-visible:opacity-100 dark:hover:bg-white/10"
              :title="$t('ui.taskMenu')"
              @click.stop="showDetails"
            >
              <PhDotsThree :size="16" />
            </button>
            <button
              type="button"
              data-task-remove
              class="ml-0.5 shrink-0 rounded p-0.5 opacity-40 transition-opacity hover:bg-black/5 group-hover/row:opacity-100 focus-visible:opacity-100 dark:hover:bg-white/10"
              :title="$t('ui.remove')"
              @click.stop="remove"
            >
              <PhX :size="14" />
            </button>
          </span>
          <PhCheckCircle
            v-if="category"
            data-category-dot="on"
            :size="12"
            weight="fill"
            :color="category.color"
            class="mr-1 mt-1 inline-block align-top"
            :class="task.checked ? 'opacity-70' : ''"
          />
          <PhCircle v-else data-category-dot="none" :size="12" class="mr-1 mt-1 inline-block align-top opacity-60" />
          <span class="cursor-default" :class="task.checked ? 'text-gray-400 line-through dark:text-gray-500' : ''" @click="onTextClick" v-html="linkify(task.text)" />
        </span>
      </div>
      <!-- Running: one bar across the whole row width, in the task's priority
           colour, filling toward the planned length. -->
      <div
        v-if="ownsTimer && !placeholder"
        data-timer-progress
        class="mx-2 mb-1 h-[3px] overflow-hidden rounded-full bg-black/10 dark:bg-white/15"
      >
        <div
          class="h-full rounded-full transition-[width] duration-1000 ease-linear"
          :class="finished ? 'animate-pulse' : ''"
          :style="{ width: `${Math.max(0.5, progress * 100)}%`, background: barColor }"
        />
      </div>
      <input
        v-if="editing"
        ref="input"
        v-model="text"
        class="w-full border-none bg-transparent px-2 py-0.5 text-sm outline-none"
        @blur="doneEdit"
        @keyup.enter="doneEdit"
        @keyup.esc="cancelEdit"
      />
    </template>
  </div>
</template>
