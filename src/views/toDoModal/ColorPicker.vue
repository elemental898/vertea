<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from "reka-ui";
import { PhCircle, PhCircleHalf } from "@phosphor-icons/vue";

defineProps<{ color: string }>();
const emit = defineEmits<{ "color-selected": [color: string] }>();

const colors = [
  "none",
  "#77e785",
  "#06b6d4",
  "#5e6ef2",
  "#8b5cf6",
  "#ed56a1",
  "#ed544b",
  "#f97316",
  "#f9d54a",
  "#ba7956",
  "#6b7280",
  "#030712"
];
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <button type="button" class="rounded p-2 hover:bg-black/5 dark:hover:bg-white/10" :title="$t('todoDetails.color')">
        <PhCircle :size="18" weight="fill" :color="color === 'none' ? 'currentColor' : color" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="z-[60] grid grid-cols-4 gap-1 rounded-md border border-border bg-white p-2 shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark"
        :side-offset="4"
      >
        <button
          v-for="option in colors"
          :key="option"
          type="button"
          class="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          @click="emit('color-selected', option)"
        >
          <PhCircle v-if="option === 'none'" :size="18" />
          <PhCircleHalf v-else :size="18" weight="fill" :color="option" />
        </button>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
