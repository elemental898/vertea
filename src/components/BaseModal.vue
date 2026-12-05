<script setup lang="ts">
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle
} from "reka-ui";
import { PhX } from "@phosphor-icons/vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    fullscreen?: boolean;
    width?: string;
    closable?: boolean;
  }>(),
  { closable: true }
);
const emit = defineEmits<{ "update:open": [value: boolean] }>();
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-black/35" />
      <DialogContent
        class="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[min(92vw,var(--modal-width,40rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-white shadow-xl outline-none dark:border-border-dark dark:bg-panel-dark"
        :class="fullscreen ? 'h-[85vh] w-[90vw] max-w-none' : ''"
        :style="{ '--modal-width': width ?? '40rem' }"
        @escape-key-down="props.closable === false && $event.preventDefault()"
        @pointer-down-outside="props.closable === false && $event.preventDefault()"
      >
        <header
          v-if="title || $slots.header || props.closable !== false"
          class="flex items-center justify-between gap-3 border-b border-border px-4 py-3 dark:border-border-dark"
        >
          <slot name="header">
            <DialogTitle class="m-0 text-base font-medium">{{ title }}</DialogTitle>
          </slot>
          <DialogClose
            v-if="props.closable !== false"
            class="rounded p-1 text-xl leading-none text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
            aria-label="Close"
          >
            <PhX :size="18" />
          </DialogClose>
        </header>
        <div class="min-h-0 flex-1 overflow-auto">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="border-t border-border px-4 py-3 dark:border-border-dark">
          <slot name="footer" />
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
