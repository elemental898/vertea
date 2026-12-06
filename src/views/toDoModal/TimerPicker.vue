<script setup lang="ts">
import { ref, watch } from "vue";
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from "reka-ui";
import { PhTimer, PhTrash } from "@phosphor-icons/vue";
import { formatDuration } from "../../lib/smartParse";

/**
 * Planned length for a task, in minutes.
 *
 * Kept as a sibling of TimePicker (same dropdown pattern, same header slot) so
 * setting a reminder and setting a duration feel like the same gesture. The
 * field accepts minutes ("45"), hours ("2h30"), or a compact badge value
 * ("1h15m"); anything unparsable leaves the previous value.
 */
const props = defineProps<{ duration: number | null }>();
const emit = defineEmits<{ change: [minutes: number | null] }>();

const open = ref(false);
const draft = ref(props.duration ? String(props.duration) : "");

watch(
  () => props.duration,
  (value) => (draft.value = value ? String(value) : "")
);

/** `2h30` → 150, `45` → 45, `1h15m` → 75; junk → null. */
function parseDraft(): number | null {
  const raw = draft.value.trim().toLowerCase();
  if (!raw) return null;
  const combined = /^(\d+)\s*h\s*(\d{1,2})?\s*m?$/.exec(raw);
  if (combined) return Number(combined[1]) * 60 + (Number(combined[2] ?? 0) || 0);
  const minutes = Number(raw);
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null;
}

function apply(): void {
  emit("change", parseDraft());
  open.value = false;
}

function clear(): void {
  draft.value = "";
  emit("change", null);
  open.value = false;
}
</script>

<template>
  <DropdownMenuRoot v-model:open="open">
    <DropdownMenuTrigger as-child>
      <button type="button" class="rounded p-2 hover:bg-black/5 dark:hover:bg-white/10" :title="$t('ui.duration')">
        <PhTimer v-if="duration" :size="18" weight="fill" />
        <PhTimer v-else :size="18" />
        <span v-if="duration" class="ml-1 text-xs opacity-70">{{ formatDuration(duration) }}</span>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="z-[60] flex items-center gap-2 rounded-md border border-border bg-white px-3 py-2 shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark"
        :side-offset="4"
      >
        <input
          v-model="draft"
          inputmode="numeric"
          class="w-20 bg-transparent text-base outline-none"
          placeholder="45 / 1h30"
          @blur="apply"
          @keydown.enter="apply"
        />
        <button type="button" class="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10" @click="clear">
          <PhTrash :size="16" />
        </button>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
