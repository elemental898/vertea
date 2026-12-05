<script setup lang="ts">
import { computed, ref } from "vue";
import { PhTrash } from "@phosphor-icons/vue";
import BaseModal from "../components/BaseModal.vue";
import ConfirmModal from "../components/ConfirmModal.vue";
import { modalOpen, pushToast, selectedTodo } from "../stores/ui";
import { config } from "../stores/config";
import { deleteRepeatingEvent, rebuildDateCache, removeGeneratedInstances, repeatingEvents } from "../stores/repeating";
import { selectedDates } from "../stores/todoLists";
import { describeFrequency } from "../lib/recurrence";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
const filter = ref("all");
const removeId = ref<string | null>(null);
const locale = computed(() => config.language.replace("_", "-"));

const tasks = computed(() =>
  Object.values(repeatingEvents).filter((event) => filter.value === "all" || filter.value === event.type)
);

function edit(id: string) {
  const event = repeatingEvents[id];
  if (!event) return;
  selectedTodo.value = { toDo: event.data, index: 0, seriesId: id };
  modalOpen.recurring = false;
  modalOpen.todo = true;
}

async function confirmRemove() {
  if (!removeId.value) return;
  await deleteRepeatingEvent(removeId.value);
  for (const date of selectedDates.value) await removeGeneratedInstances(date);
  rebuildDateCache();
  removeId.value = null;
  pushToast(t("todoDetails.recurrentTaskRemoved"));
}
</script>

<template>
  <BaseModal :open="modalOpen.recurring" width="50rem" @update:open="modalOpen.recurring = $event">
    <template #header>
      <div class="flex items-center gap-3">
        <span class="text-base font-medium">{{ $t("ui.recurringTasks") }}</span>
        <select v-model="filter" class="rounded border border-border bg-transparent px-2 py-1 text-sm dark:border-border-dark">
          <option value="all">{{ $t("ui.showAll") }}</option>
          <option value="3">{{ $t("todoDetails.daily") }}</option>
          <option value="2">{{ $t("todoDetails.weekly") }}</option>
          <option value="4">{{ $t("todoDetails.weekdays") }}</option>
          <option value="5">{{ $t("todoDetails.customWeekdays") }}</option>
          <option value="1">{{ $t("todoDetails.monthly") }}</option>
          <option value="6">{{ $t("todoDetails.daysOfMonth") }}</option>
          <option value="0">{{ $t("todoDetails.yearly") }}</option>
        </select>
      </div>
    </template>
    <div class="max-h-[24rem] overflow-auto px-4 py-2">
      <table class="w-full text-left text-sm">
        <thead>
          <tr class="border-b border-border dark:border-border-dark">
            <th class="py-2 font-medium">{{ $t("ui.task") }}</th>
            <th class="py-2 font-medium">{{ $t("ui.Frecuency") }}</th>
            <th class="py-2" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="task in tasks" :key="task.id" class="border-b border-border hover:bg-black/5 dark:border-border-dark dark:hover:bg-white/5">
            <td class="py-2 pr-2">
              <button type="button" class="text-left hover:underline" :aria-label="`${$t('ui.edit')} ${task.data.text}`" @click="edit(task.id)">
                {{ task.data.text }}
              </button>
            </td>
            <td class="py-2 pr-2 opacity-70">{{ describeFrequency(task, t, locale) }}</td>
            <td class="py-2 text-right">
              <button type="button" class="rounded p-1 text-gray-500 hover:text-red-600" @click="removeId = task.id">
                <PhTrash :size="16" />
              </button>
            </td>
          </tr>
          <tr v-if="tasks.length === 0">
            <td colspan="3" class="py-6 text-center opacity-50">—</td>
          </tr>
        </tbody>
      </table>
    </div>
  </BaseModal>

  <ConfirmModal
    :open="removeId !== null"
    :title="$t('ui.removeRepeatingTask')"
    :text="$t('ui.repeatingTaskRemoveConfirm')"
    :ok-text="$t('ui.remove')"
    @update:open="removeId = $event ? removeId : null"
    @ok="confirmRemove"
  />
</template>
