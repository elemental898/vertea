<script setup lang="ts">
import { computed } from "vue";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from "reka-ui";
import { PhFunnel, PhFunnelX, PhX } from "@phosphor-icons/vue";
import { allTags } from "../lib/tags";
import { activeTags } from "../stores/ui";
import { todoLists } from "../stores/todoLists";

const tags = computed(() => allTags(todoLists));
const filtering = computed(() => activeTags.value.length > 0);
/** Removes one active tag; the bar outlives its tags so this always has a target. */
function drop(tag: string) {
  activeTags.value = activeTags.value.filter((existing) => existing !== tag);
}
function isSelected(tag: string): boolean {
  const needle = tag.toLowerCase();
  return activeTags.value.some((existing) => existing.toLowerCase() === needle);
}

function toggle(tag: string) {
  const needle = tag.toLowerCase();
  if (activeTags.value.some((existing) => existing.toLowerCase() === needle)) {
    activeTags.value = activeTags.value.filter((existing) => existing.toLowerCase() !== needle);
  } else {
    activeTags.value = [...activeTags.value, tag];
  }
}

function clear() {
  activeTags.value = [];
}
</script>

<template>
  <div v-if="tags.length || filtering" class="flex flex-wrap items-center gap-2 px-3 py-1.5">
    <DropdownMenuRoot v-if="tags.length">
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          class="rounded p-1.5 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
          :aria-label="$t('tags.filter')"
        >
          <PhFunnel :size="16" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent
          class="z-[60] min-w-40 rounded-md border border-border bg-white py-1 text-sm text-[#3c3c3c] shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark dark:text-[#c9d1d9]"
          :side-offset="4"
        >
          <DropdownMenuCheckboxItem
            v-for="tag in tags"
            :key="tag"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
            :model-value="isSelected(tag)"
            @select.prevent="toggle(tag)"
          >
            {{ tag }}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
    <template v-if="filtering">
      <span
        v-for="tag in activeTags"
        :key="tag"
        class="inline-flex items-center gap-1 rounded bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10"
      >
        {{ tag }}
        <button
          type="button"
          class="rounded p-0.5 opacity-60 hover:opacity-100"
          :aria-label="`${$t('tags.removeTag')}: ${tag}`"
          @click="drop(tag)"
        >
          <PhX :size="10" />
        </button>
      </span>
      <button
        type="button"
        class="rounded p-1.5 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
        :aria-label="$t('tags.clearFilter')"
        @click="clear"
      >
        <PhFunnelX :size="16" />
      </button>
    </template>
  </div>
</template>
