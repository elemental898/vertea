<script setup lang="ts">
import BaseModal from "./BaseModal.vue";

defineProps<{ open: boolean; text: string }>();
</script>

<template>
  <BaseModal :open="open" width="18rem" :closable="false" @update:open="$emit('update:open', $event)">
    <div class="flex items-center justify-center gap-4 px-5 py-6 text-sm">
      <span class="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      <span>{{ text }}</span>
    </div>
  </BaseModal>
</template>
