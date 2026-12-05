<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import {
  PhArrowsClockwise,
  PhArrowsLeftRight,
  PhCalendarBlank,
  PhClipboardText,
  PhDotsThreeVertical,
  PhGearSix,
  PhGift,
  PhHouse,
  PhInfo,
  PhPrinter
} from "@phosphor-icons/vue";
import { config } from "../stores/config";
import { addCustomList, customLists, saveCustomLists } from "../stores/todoLists";
import { editingCustomListId, modalOpen } from "../stores/ui";
import { dateToInputValue, inputValueToId, todayId } from "../lib/date";

const emit = defineEmits<{ changeDate: [id: string] }>();
const datePicker = ref<HTMLInputElement | null>(null);
const picked = ref(dateToInputValue(todayId()));

const showCalendar = computed(() => config.calendar);
const showCustomList = computed(() => config.customList);

async function openDatePicker() {
  await nextTick();
  datePicker.value?.showPicker?.();
  datePicker.value?.focus();
}

function onDatePicked() {
  if (picked.value) emit("changeDate", inputValueToId(picked.value));
  picked.value = dateToInputValue(todayId());
}

async function newCustomList() {
  const id = `${todayId()}T${String(Date.now()).slice(-7)}`;
  await addCustomList(id, "");
  editingCustomListId.value = id;
  await saveCustomLists();
}

function print() {
  window.print();
}
</script>

<template>
  <aside class="no-print flex h-full w-[3.6rem] shrink-0 flex-col items-center gap-2 border-r border-border bg-[#fcfcfc] py-2 dark:border-border-dark dark:bg-[#161b22]">
    <button type="button" class="mb-3.5" :title="$t('about.about')" @click="modalOpen.about = true">
      <img src="/img/logo-color.png" alt="Vertea" class="h-[42px] w-[42px] dark:hidden" />
      <img src="/img/logo-white.png" alt="Vertea" class="hidden h-[42px] w-[42px] dark:block" />
    </button>

    <button
      v-if="showCalendar"
      type="button"
      class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.today')"
      @click="emit('changeDate', todayId())"
    >
      <PhHouse />
    </button>

    <div v-if="showCalendar" class="relative">
      <button
        type="button"
        class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
        :title="$t('ui.calendar')"
        @click="openDatePicker"
      >
        <PhCalendarBlank />
      </button>
      <input
        ref="datePicker"
        v-model="picked"
        type="date"
        class="absolute left-0 top-full z-10 w-0 opacity-0"
        tabindex="-1"
        @change="onDatePicked"
      />
    </div>

    <button
      v-if="showCalendar"
      type="button"
      class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.recurringTasks')"
      @click="modalOpen.recurring = true"
    >
      <PhArrowsClockwise />
    </button>

    <button
      v-if="showCustomList"
      type="button"
      class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.newCustomList')"
      @click="newCustomList"
    >
      <PhClipboardText />
    </button>
    <button
      v-if="showCustomList"
      type="button"
      class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.reorderCustomLists')"
      @click="modalOpen.reorder = true"
    >
      <PhArrowsLeftRight />
    </button>

    <span class="flex-1" />

    <div class="group relative">
      <button
        type="button"
        class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      >
        <PhDotsThreeVertical />
      </button>
      <ul
        class="invisible absolute bottom-0 left-full z-20 w-48 rounded-md border border-border bg-white py-1 text-sm opacity-0 shadow-lg transition group-hover:visible group-hover:opacity-100 dark:border-border-dark dark:bg-panel-dark"
      >
        <li>
          <button type="button" class="flex w-full items-center gap-2 px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10" @click="print">
            <PhPrinter /> {{ $t("ui.print") }}
          </button>
        </li>
        <li>
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10"
            @click="modalOpen.donate = true"
          >
            <PhGift /> {{ $t("donate.supportUs") }}
          </button>
        </li>
        <li>
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10"
            @click="modalOpen.about = true"
          >
            <PhInfo /> {{ $t("about.about") }}
          </button>
        </li>
      </ul>
    </div>

    <button
      type="button"
      class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('tips.tips')"
      @click="modalOpen.tips = true"
    >
      <PhInfo />
    </button>
    <button
      type="button"
      class="rounded p-2.5 text-xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('settings.settings')"
      @click="modalOpen.config = true"
    >
      <PhGearSix />
    </button>
  </aside>
</template>
