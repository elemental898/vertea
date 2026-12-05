<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "reka-ui";
import { PhCalendarPlus, PhCheckFat, PhCopy, PhDotsSixVertical, PhDotsThreeVertical, PhPlus, PhSortAscending, PhTrash, PhXCircle } from "@phosphor-icons/vue";
import { config } from "../stores/config";
import { checkAllItems, customLists, moveUndoneItems, removeCustomList, renameCustomList, saveList, todoLists } from "../stores/todoLists";
import { beginListDrag } from "../lib/dragSort";
import { editingCustomListId, listToClear, listToRemove, pushToast } from "../stores/ui";
import { addDays, longDate, todayId, weekdayName } from "../lib/date";
import { refreshDayNotifications } from "../lib/notifications";
import { reorderTasksList, todoListToString } from "../lib/tasks";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const props = defineProps<{ id: string; custom?: boolean; index?: number }>();
const editing = ref(false);
const name = ref("");
const nameInput = ref<HTMLInputElement | null>(null);

const listName = computed(() => customLists.find((list) => list.id === props.id)?.name ?? "");
const isToday = computed(() => props.id === todayId());
const locale = computed(() => config.language.replace("_", "-"));
const tasks = computed(() => todoLists[props.id] ?? []);
const allChecked = computed(() => tasks.value.length > 0 && tasks.value.every((task) => task.checked));

onMounted(() => {
  if (props.custom && editingCustomListId.value === props.id) {
    editingCustomListId.value = null;
    void startRename();
  }
});

async function startRename() {
  if (!props.custom) return;
  name.value = listName.value;
  editing.value = true;
  await nextTick();
  nameInput.value?.focus();
  nameInput.value?.select();
}

async function finishRename() {
  if (!props.custom) {
    editing.value = false;
    return;
  }
  const wasUntitled = !listName.value;
  const next = name.value.trim();
  editing.value = false;
  // A list with no name is discarded rather than left behind as an empty column.
  if (!next) {
    if (wasUntitled) await removeCustomList(props.id);
    else name.value = listName.value;
    return;
  }
  if (next !== listName.value) await renameCustomList(props.id, next);
}

function cancelRename() {
  editing.value = false;
}

function newTask() {
  document.getElementById(`list${props.id}`)?.querySelector<HTMLInputElement>(".new-todo-input")?.focus();
}

async function completeAll() {
  checkAllItems(props.id);
  await saveList(props.id);
}

async function sortItems() {
  todoLists[props.id] = reorderTasksList(tasks.value);
  await saveList(props.id);
}

async function postpone() {
  const tomorrow = addDays(props.id, 1);
  moveUndoneItems(props.id, tomorrow);
  await saveList(props.id);
  await saveList(tomorrow);
  refreshDayNotifications(props.id);
}

function startDrag(event: PointerEvent) {
  if (!props.custom || props.index === undefined) return;
  if (event.button !== 0) return;
  event.preventDefault();
  beginListDrag({ index: props.index, name: listName.value, x: event.clientX, y: event.clientY });
}

async function copyTasks() {
  await navigator.clipboard.writeText(todoListToString(tasks.value));
  pushToast(t("donate.copy"));
}

function clearList() {
  listToClear.value = props.id;
}

function removeList() {
  if (props.custom && props.index !== undefined) listToRemove.value = { id: props.id, index: props.index, name: listName.value };
}
</script>

<template>
  <div class="group relative mb-5 mt-2 flex items-center px-2 text-center text-sm">
    <div class="min-w-0 flex-1">
      <template v-if="!custom">
        <h4 class="m-0 min-h-[25px] truncate text-[21px] font-medium capitalize" :class="isToday ? 'underline' : ''">
          {{ weekdayName(id, locale) }}
        </h4>
        <span class="text-xs text-gray-500">{{ longDate(id, locale) }}</span>
      </template>
      <template v-else>
        <div class="relative flex min-h-[25px] items-center">
          <span
            class="absolute left-0 z-10 cursor-grab touch-none text-gray-400 opacity-0 transition-opacity group-hover:opacity-60 active:cursor-grabbing"
            @pointerdown="startDrag"
          >
            <PhDotsSixVertical :size="16" />
          </span>
          <h4
            v-show="!editing"
            class="m-0 min-w-0 flex-1 cursor-text truncate text-center text-[21px] font-medium"
            @dblclick="startRename"
          >
            {{ listName }}
          </h4>
        </div>
        <!-- The rename field spans the whole header row, grip and actions included. -->
        <input
          v-show="editing"
          ref="nameInput"
          v-model="name"
          class="absolute inset-x-0 top-1/2 z-20 -translate-y-1/2 rounded border border-black bg-white px-2 text-center text-xl outline-none dark:border-white/60 dark:bg-surface-dark"
          @blur="finishRename"
          @keyup.enter="finishRename"
          @keyup.esc="cancelRename"
        />
      </template>
    </div>
    <DropdownMenuRoot>
      <DropdownMenuTrigger as-child>
        <button type="button" :aria-label="$t('todoDetails.actions')" class="rounded p-1 text-gray-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-black focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 dark:hover:bg-white/10 dark:hover:text-white">
          <PhDotsThreeVertical :size="18" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent
          class="z-[60] min-w-44 rounded-md border border-border bg-white py-1 text-sm text-[#3c3c3c] shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark dark:text-[#c9d1d9]"
          :side-offset="4"
        >
          <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="newTask">
            <PhPlus /> {{ $t("ui.newTask") }}
          </DropdownMenuItem>
          <DropdownMenuItem
            v-if="!allChecked"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
            @select="completeAll"
          >
            <PhCheckFat /> {{ $t("ui.completeAll") }}
          </DropdownMenuItem>
          <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="sortItems">
            <PhSortAscending /> {{ $t("ui.reorder") }}
          </DropdownMenuItem>
          <DropdownMenuItem
            v-if="!custom && !allChecked"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
            @select="postpone"
          >
            <PhCalendarPlus /> {{ $t("ui.postpone") }}
          </DropdownMenuItem>
          <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="copyTasks">
            <PhCopy /> {{ $t("ui.copyTasks") }}
          </DropdownMenuItem>
          <DropdownMenuSeparator class="my-1 h-px bg-border dark:bg-border-dark" />
          <DropdownMenuItem class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10" @select="clearList">
            <PhTrash /> {{ $t("ui.clearList") }}
          </DropdownMenuItem>
          <DropdownMenuItem
            v-if="custom"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-red-600 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
            @select="removeList"
          >
            <PhXCircle /> {{ $t("ui.removeList") }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
  </div>
</template>
