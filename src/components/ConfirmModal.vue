<script setup lang="ts">
import BaseModal from "./BaseModal.vue";

defineProps<{
  open: boolean;
  title: string;
  text: string;
  okText: string;
}>();
const emit = defineEmits<{ "update:open": [value: boolean]; ok: []; cancel: [] }>();

function onOk() {
  emit("ok");
  emit("update:open", false);
}
function onCancel() {
  emit("cancel");
  emit("update:open", false);
}
</script>

<template>
  <BaseModal :open="open" :title="title" width="26rem" @update:open="emit('update:open', $event)">
    <div class="px-5 py-4">
      <p class="m-0 text-sm opacity-80">{{ text }}</p>
    </div>
    <template #footer>
      <div class="flex gap-2">
        <button
          type="button"
          class="flex-1 rounded border border-border px-3 py-2 text-sm hover:bg-black/5 dark:border-border-dark dark:hover:bg-white/10"
          @click="onCancel"
        >
          {{ $t("ui.cancel") }}
        </button>
        <button
          type="button"
          class="flex-1 rounded bg-accent px-3 py-2 text-sm text-white hover:opacity-90"
          @click="onOk"
        >
          {{ okText }}
        </button>
      </div>
    </template>
  </BaseModal>
</template>
