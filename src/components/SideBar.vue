<script setup lang="ts">
import { computed } from "vue";
import {
  PhArrowsClockwise,
  PhDotsThree,
  PhGearSix,
  PhGift,
  PhHouse,
  PhInfo,
  PhLightbulb,
  PhMagnifyingGlass,
  PhPrinter
} from "@phosphor-icons/vue";
import { config } from "../stores/config";
import { modalOpen } from "../stores/ui";
import { todayId } from "../lib/date";
import CalendarPopover from "./CalendarPopover.vue";

const props = defineProps<{ selected: string }>();
const emit = defineEmits<{ changeDate: [id: string] }>();

const showCalendar = computed(() => config.calendar);
const showCustomList = computed(() => config.customList);

function print() {
  window.print();
}
</script>

<template>
  <aside
    class="no-print flex h-full w-16 shrink-0 flex-col items-center gap-1.5 border-r border-border bg-[#fcfcfc] py-2 dark:border-border-dark dark:bg-[#161b22]"
  >
    <button type="button" class="mb-3" :title="$t('about.about')" @click="modalOpen.about = true">
      <img src="/img/logo-color.png" alt="Vertea" class="h-12 w-12 dark:hidden" />
      <img src="/img/logo-white.png" alt="Vertea" class="hidden h-12 w-12 dark:block" />
    </button>

    <button
      v-if="showCalendar"
      type="button"
      class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.today')"
      @click="emit('changeDate', todayId())"
    >
      <PhHouse />
    </button>

    <CalendarPopover v-if="showCalendar" :selected="props.selected" @change-date="emit('changeDate', $event)" />

    <button
      v-if="showCalendar"
      type="button"
      class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.recurringTasks')"
      @click="modalOpen.recurring = true"
    >
      <PhArrowsClockwise />
    </button>


    <button
      v-if="config.experimentalSearch"
      type="button"
      class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('ui.search')"
      @click="modalOpen.search = true"
    >
      <PhMagnifyingGlass />
    </button>
    <span class="flex-1" />

    <div class="group relative">
      <button
        type="button"
        class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      >
        <PhDotsThree />
      </button>
      <ul
        class="invisible absolute bottom-0 left-full z-20 w-48 rounded-lg border border-border bg-white py-1 text-sm text-[#3c3c3c] opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100 dark:border-border-dark dark:bg-panel-dark dark:text-[#c9d1d9]"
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
      class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('tips.tips')"
      @click="modalOpen.tips = true"
    >
      <PhLightbulb />
    </button>
    <button
      type="button"
      class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
      :title="$t('settings.settings')"
      @click="modalOpen.config = true"
    >
      <PhGearSix />
    </button>
  </aside>
</template>
