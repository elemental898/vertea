<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from "reka-ui";
import { PhArrowsClockwise, PhRepeat } from "@phosphor-icons/vue";
import type { Task } from "../../types";
import { config } from "../../stores/config";
import { deleteRepeatingEvent, generateInstances, markGenerated, repeatingEvents, saveRepeatingEvent } from "../../stores/repeating";
import { selectedDates } from "../../stores/todoLists";
import { buildRule, createRepeatingEvent, emptyWeekdays, parseRule, type RuleDraft } from "../../lib/recurrence";

const props = defineProps<{ repeatingEvent: string | null; todo: Task }>();
const emit = defineEmits<{ "repeating-event-selected": [id: string | null] }>();

const draft = reactive<RuleDraft>({
  repeatingType: "",
  interval: 1,
  occurrencesType: "",
  occurrences: 1,
  untilDate: null,
  daysOfMonth: "",
  weekdays: emptyWeekdays()
});

watch(
  () => props.repeatingEvent,
  (id) => {
    Object.assign(draft, id && repeatingEvents[id] ? parseRule(repeatingEvents[id].repeatingRule) : {
      repeatingType: "",
      interval: 1,
      occurrencesType: "",
      occurrences: 1,
      untilDate: null,
      daysOfMonth: "",
      weekdays: emptyWeekdays()
    });
  },
  { immediate: true }
);

const weekKeys = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const locale = () => config.language.replace("_", "-");
const weekdayLabel = (index: number) =>
  new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(new Date(2024, 0, 1 + index));

async function done() {
  const rule = buildRule(draft, props.todo.listId);
  const id = props.repeatingEvent ?? Date.now().toString();
  if (rule) {
    await markGenerated(props.todo.listId, id);
    const event = createRepeatingEvent(rule, id, props.todo, draft);
    await saveRepeatingEvent(event);
    for (const date of selectedDates.value) await generateInstances(date);
    emit("repeating-event-selected", id);
  } else {
    await deleteRepeatingEvent(id);
    emit("repeating-event-selected", null);
  }
}

async function split() {
  if (props.repeatingEvent) await deleteRepeatingEvent(props.repeatingEvent);
  emit("repeating-event-selected", null);
}
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <button type="button" class="rounded p-2 hover:bg-black/5 dark:hover:bg-white/10" :title="$t('ui.recurringTasks')">
        <PhRepeat v-if="repeatingEvent" :size="18" weight="bold" />
        <PhArrowsClockwise v-else :size="18" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="z-[60] flex w-56 flex-col gap-2 rounded-md border border-border bg-white p-3 text-sm shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark"
        :side-offset="4"
      >
        <select v-model="draft.repeatingType" class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" :disabled="!!repeatingEvent">
          <option value="">{{ $t("todoDetails.noRepeat") }}</option>
          <option value="3">{{ $t("todoDetails.daily") }}</option>
          <option value="2">{{ $t("todoDetails.weekly") }}</option>
          <option value="4">{{ $t("todoDetails.weekdays") }}</option>
          <option value="5">{{ $t("todoDetails.customWeekdays") }}</option>
          <option value="1">{{ $t("todoDetails.monthly") }}</option>
          <option value="6">{{ $t("todoDetails.daysOfMonth") }}</option>
          <option value="0">{{ $t("todoDetails.yearly") }}</option>
        </select>

        <div v-if="draft.repeatingType" class="flex flex-col gap-2">
          <div v-if="draft.repeatingType === '5' || (repeatingEvent && draft.repeatingType === '2')" class="flex justify-center gap-1">
            <label v-for="(key, index) in weekKeys" :key="key" class="cursor-pointer">
              <input v-model="draft.weekdays[key]" type="checkbox" class="peer sr-only" :disabled="!!repeatingEvent" />
              <span class="flex h-5 w-5 items-center justify-center rounded bg-[#eaecef] text-[10px] uppercase peer-checked:bg-[#5c5c5c] peer-checked:text-white peer-disabled:opacity-60 dark:bg-[#15161e]">
                {{ weekdayLabel(index).slice(0, 1) }}
              </span>
            </label>
          </div>

          <input v-if="draft.repeatingType === '6'" v-model="draft.daysOfMonth" class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" placeholder="1,2,15" />

          <label class="flex items-center justify-between gap-2 opacity-60">
            {{ $t("todoDetails.interval") }}
            <input v-model.number="draft.interval" type="number" min="1" class="w-14 rounded border-b border-gray-300 bg-transparent px-1 outline-none" />
          </label>

          <select v-model="draft.occurrencesType" class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark">
            <option value="">{{ $t("todoDetails.indefinitely") }}</option>
            <option value="ocurrences">{{ $t("todoDetails.occurrences") }}</option>
            <option value="untilDate">{{ $t("todoDetails.untilDate") }}</option>
          </select>
          <input v-if="draft.occurrencesType === 'ocurrences'" v-model.number="draft.occurrences" type="number" min="1" class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" />
          <input v-if="draft.occurrencesType === 'untilDate'" v-model="draft.untilDate" type="date" class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" />
        </div>

        <button v-if="!repeatingEvent" type="button" class="rounded bg-accent px-2 py-1 text-white" @click="done">
          {{ $t("todoDetails.done") }}
        </button>
        <button v-else type="button" class="rounded border border-border px-2 py-1 dark:border-border-dark" @click="split">
          {{ $t("todoDetails.split") }}
        </button>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
