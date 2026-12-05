<script setup lang="ts">
import { computed } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from "reka-ui";
import { PhFunnel, PhFunnelX, PhX } from "@phosphor-icons/vue";
import { categories } from "../stores/categories";
import { activeCategory } from "../stores/ui";

const selected = computed(() => categories.find((category) => category.id === activeCategory.value));
const filtering = computed(() => activeCategory.value !== null);

function pick(value: string) {
  // Reka emits the sentinel for "no category"; the store keeps that as null.
  activeCategory.value = value === "" ? null : value;
}

function clear() {
  activeCategory.value = null;
}
</script>

<template>
  <div v-if="categories.length || filtering" class="flex flex-wrap items-center gap-2 px-3 py-1.5">
    <DropdownMenuRoot v-if="categories.length">
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          class="rounded p-1.5 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
          :aria-label="$t('categories.filter')"
        >
          <PhFunnel :size="16" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent
          class="z-[60] min-w-40 rounded-md border border-border bg-white py-1 text-sm text-[#3c3c3c] shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark dark:text-[#c9d1d9]"
          :side-offset="4"
        >
          <DropdownMenuRadioGroup :model-value="activeCategory ?? ''" @update:model-value="pick(String($event))">
            <DropdownMenuRadioItem
              value=""
              class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
            >
              {{ $t("categories.noCategory") }}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem
              v-for="category in categories"
              :key="category.id"
              :value="category.id"
              class="flex cursor-pointer items-center gap-2 px-3 py-1.5 outline-none data-[highlighted]:bg-black/5 dark:data-[highlighted]:bg-white/10"
            >
              {{ [category.emoji, category.name].filter(Boolean).join(" ") }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>

    <template v-if="filtering">
      <span class="inline-flex items-center gap-1 rounded bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10">
        {{ selected ? [selected.emoji, selected.name].filter(Boolean).join(" ") : $t("categories.unknown") }}
        <button
          type="button"
          class="rounded p-0.5 opacity-60 hover:opacity-100"
          :aria-label="`${$t('categories.remove')}: ${selected?.name ?? ''}`"
          @click="clear"
        >
          <PhX :size="10" />
        </button>
      </span>
      <button
        type="button"
        class="rounded p-1.5 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
        :aria-label="$t('categories.clearFilter')"
        @click="clear"
      >
        <PhFunnelX :size="16" />
      </button>
    </template>
  </div>
</template>
