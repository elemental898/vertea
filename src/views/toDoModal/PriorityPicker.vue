<script setup lang="ts">
import { PRIORITY_COLORS, PRIORITY_LEVELS } from "../../lib/tags";

defineProps<{ priority: number }>();
const emit = defineEmits<{ change: [priority: number] }>();
</script>

<template>
  <fieldset class="mt-3 border-0 p-0">
    <legend class="mb-1.5 text-xs font-medium text-gray-500">{{ $t("tags.priority") }}</legend>
    <div class="flex flex-wrap gap-x-4 gap-y-1">
      <label
        v-for="level in PRIORITY_LEVELS"
        :key="level"
        class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
      >
        <input
          type="radio"
          name="priority"
          :checked="priority === level"
          @change="emit('change', level)"
        />
        <span
          v-if="level > 0"
          class="h-1.5 w-1.5 shrink-0 rounded-full"
          :style="{ background: PRIORITY_COLORS[level] }"
        />
        {{ $t(`tags.priority${level}`) }}
      </label>
    </div>
  </fieldset>
</template>
