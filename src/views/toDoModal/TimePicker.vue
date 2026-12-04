<script setup lang="ts">
import { ref, watch } from "vue";
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from "reka-ui";
import { PhAlarm, PhTrash } from "@phosphor-icons/vue";

const props = defineProps<{ time: string | null }>();
const emit = defineEmits<{ "time-selected": [time: string | null] }>();
const selected = ref(props.time ?? "");
const open = ref(false);

watch(
  () => props.time,
  (value) => (selected.value = value ?? "")
);

function select() {
  emit("time-selected", selected.value || null);
}
function clear() {
  selected.value = "";
  emit("time-selected", null);
  open.value = false;
}
</script>

<template>
  <DropdownMenuRoot v-model:open="open">
    <DropdownMenuTrigger as-child>
      <button type="button" class="rounded p-2 hover:bg-black/5 dark:hover:bg-white/10" :title="$t('todoDetails.time')">
        <PhAlarm :size="18" :weight="time ? 'fill' : 'regular'" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="z-[60] flex items-center gap-2 rounded-md border border-border bg-white px-3 py-2 shadow-lg outline-none dark:border-border-dark dark:bg-panel-dark"
        :side-offset="4"
      >
        <input v-model="selected" type="time" class="bg-transparent text-base outline-none" @blur="select" @change="select" />
        <button type="button" class="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10" @click="clear">
          <PhTrash :size="16" />
        </button>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
