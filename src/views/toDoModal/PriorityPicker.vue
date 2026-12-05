<script setup lang="ts">
import { PRIORITY_COLORS, PRIORITY_LEVELS } from "../../lib/priority";

defineProps<{ priority: number }>();
const emit = defineEmits<{ change: [priority: number] }>();
</script>

<template>
  <label class="mt-3 flex items-center gap-2 text-sm">
    <span class="text-xs font-medium text-gray-500">{{ $t("tags.priority") }}</span>
    <select
      class="rounded border border-border bg-transparent px-2 py-1 text-sm dark:border-border-dark"
      :value="priority"
      @change="emit('change', Number(($event.target as HTMLSelectElement).value))"
    >
      <option v-for="level in PRIORITY_LEVELS" :key="level" :value="level">
        {{ $t(`tags.priority${level}`) }}
      </option>
    </select>
    <span
      class="h-2 w-2 shrink-0 rounded-full"
      :style="priority > 0 ? { background: PRIORITY_COLORS[priority] } : { background: 'transparent' }"
    />
  </label>
</template>
