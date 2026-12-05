<script setup lang="ts">
import { ref } from "vue";
import { PhDotsSixVertical } from "@phosphor-icons/vue";
import BaseModal from "../components/BaseModal.vue";
import { modalOpen } from "../stores/ui";
import { customLists, saveCustomLists } from "../stores/todoLists";

const dragIndex = ref<number | null>(null);
const hoverIndex = ref<number | null>(null);

function drop(target: number) {
  if (dragIndex.value === null || dragIndex.value === target) return;
  const [list] = customLists.splice(dragIndex.value, 1);
  customLists.splice(target, 0, list);
  dragIndex.value = null;
  hoverIndex.value = null;
  void saveCustomLists();
}
</script>

<template>
  <BaseModal :open="modalOpen.reorder" :title="$t('ui.reorderCustomLists')" width="23rem" @update:open="modalOpen.reorder = $event">
    <ul class="m-0 list-none px-4 py-2">
      <li
        v-for="(list, index) in customLists"
        :key="list.id"
        class="flex items-center justify-between border-b border-border py-2 text-sm dark:border-border-dark"
        :class="hoverIndex === index ? 'bg-black/5 dark:bg-white/5' : ''"
        draggable="true"
        @dragstart="dragIndex = index"
        @dragover.prevent="hoverIndex = index"
        @dragleave="hoverIndex = null"
        @drop="drop(index)"
      >
        <span class="truncate">{{ list.name || list.id }}</span>
        <PhDotsSixVertical :size="18" class="cursor-grab text-gray-400" />
      </li>
    </ul>
  </BaseModal>
</template>
