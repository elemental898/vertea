<script setup lang="ts">
import { computed } from "vue";
import { CalendarDate } from "@internationalized/date";
import {
  DatePickerCalendar,
  DatePickerCell,
  DatePickerCellTrigger,
  DatePickerContent,
  DatePickerGrid,
  DatePickerGridBody,
  DatePickerGridHead,
  DatePickerGridRow,
  DatePickerHeadCell,
  DatePickerHeader,
  DatePickerHeading,
  DatePickerNext,
  DatePickerPrev,
  DatePickerRoot,
  DatePickerTrigger
} from "reka-ui";
import { PhCalendarBlank, PhCaretLeft, PhCaretRight } from "@phosphor-icons/vue";
import { config } from "../stores/config";
import { parseId, todayId } from "../lib/date";

const props = defineProps<{ selected: string }>();
const emit = defineEmits<{ changeDate: [id: string] }>();

const locale = computed(() => config.language.replace("_", "-"));
const weekStartsOn = computed(() => (config.weekStartOnMonday ? 1 : 0));
/** The open calendar shows the day the app is on, not whatever today happens to be. */
const value = computed(() => {
  const id = /^\d{8}$/.test(props.selected) ? props.selected : todayId();
  const date = parseId(id);
  return new CalendarDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
});

function onPick(date: unknown) {
  if (!date) return;
  const picked = date as { year: number; month: number; day: number };
  emit("changeDate", `${picked.year}${String(picked.month).padStart(2, "0")}${String(picked.day).padStart(2, "0")}`);
}

const cell =
  "flex h-8 w-8 items-center justify-center rounded-md text-sm outline-none transition-colors " +
  "hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/10 " +
  "data-[today]:font-semibold data-[today]:ring-1 data-[today]:ring-accent/40 " +
  "data-[selected]:bg-accent data-[selected]:text-white data-[selected]:hover:bg-accent " +
  "data-[outside-view]:opacity-35 data-[disabled]:opacity-30";
</script>

<template>
  <DatePickerRoot
    :model-value="value"
    :locale="locale"
    :week-starts-on="weekStartsOn"
    :default-placeholder="value"
    @update:model-value="onPick"
  >
    <DatePickerTrigger as-child>
      <button
        type="button"
        class="rounded p-3 text-2xl text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
        :title="$t('ui.calendar')"
      >
        <PhCalendarBlank />
      </button>
    </DatePickerTrigger>
    <DatePickerContent
      :side-offset="8"
      class="z-[70] rounded-xl border border-border bg-white p-3 text-[#212529] shadow-xl outline-none dark:border-border-dark dark:bg-panel-dark dark:text-[#c9d1d9]"
    >
      <DatePickerCalendar v-slot="{ weekDays, grid }">
        <DatePickerHeader class="mb-2 flex items-center justify-between px-1">
          <DatePickerPrev class="rounded p-1.5 text-gray-500 outline-none hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white">
            <PhCaretLeft :size="14" />
          </DatePickerPrev>
          <DatePickerHeading class="text-sm font-medium" />
          <DatePickerNext class="rounded p-1.5 text-gray-500 outline-none hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white">
            <PhCaretRight :size="14" />
          </DatePickerNext>
        </DatePickerHeader>
        <DatePickerGrid v-for="month in grid" :key="month.value.toString()" class="w-full">
          <DatePickerGridHead>
            <DatePickerGridRow class="flex">
              <DatePickerHeadCell
                v-for="day in weekDays"
                :key="day"
                class="w-8 pb-1 text-center text-[11px] font-medium uppercase text-gray-400"
              >
                {{ day }}
              </DatePickerHeadCell>
            </DatePickerGridRow>
          </DatePickerGridHead>
          <DatePickerGridBody>
            <DatePickerGridRow v-for="(week, weekIndex) in month.rows" :key="weekIndex" class="flex">
              <DatePickerCell v-for="day in week" :key="day.toString()" :date="day">
                <DatePickerCellTrigger :day="day" :month="month.value" :class="cell" />
              </DatePickerCell>
            </DatePickerGridRow>
          </DatePickerGridBody>
        </DatePickerGrid>
      </DatePickerCalendar>
    </DatePickerContent>
  </DatePickerRoot>
</template>
