<script setup lang="ts">
import { PRIORITY_LEVELS } from "../../lib/priority";

defineProps<{ priority: number }>();
const emit = defineEmits<{ change: [priority: number] }>();
</script>

<template>
  <select
    class="rounded border border-border bg-transparent px-2 py-1 text-sm dark:border-border-dark"
    :value="priority"
    :aria-label="$t('tags.priority')"
    @change="emit('change', Number(($event.target as HTMLSelectElement).value))"
  >
    <option v-for="level in PRIORITY_LEVELS" :key="level" :value="level">
      {{ $t(`tags.priority${level}`) }}
    </option>
  </select>
</template>
