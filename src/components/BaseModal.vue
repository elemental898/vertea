<script setup lang="ts">
import { computed, onUnmounted, watch } from "vue";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle
} from "reka-ui";
import { PhX } from "@phosphor-icons/vue";
import { nextModalId, openModals } from "../lib/modalStack";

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

// The newest dialog sits above the rest, and each dialog recedes under the one
// opened on top of it, so nested panels stay visually distinct instead of
// blending into each other.
const modalId = nextModalId();
const depth = computed(() => Math.max(0, openModals.value.indexOf(modalId)));
const isTop = computed(() => openModals.value[openModals.value.length - 1] === modalId);

watch(
  () => props.open,
  (open) => {
    if (open) {
      if (!openModals.value.includes(modalId)) openModals.value.push(modalId);
    } else {
      openModals.value = openModals.value.filter((id) => id !== modalId);
    }
  },
  { immediate: true }
);
onUnmounted(() => {
  openModals.value = openModals.value.filter((id) => id !== modalId);
});
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0" :class="depth > 0 ? 'bg-black/50 backdrop-blur-[2px]' : 'bg-black/35'" :style="{ zIndex: 40 + depth * 10 }" />
      <DialogContent
        class="fixed left-1/2 top-1/2 flex max-h-[85vh] w-[min(92vw,var(--modal-width,40rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-white shadow-xl outline-none transition-[opacity,scale] duration-150 dark:border-border-dark dark:bg-panel-dark"
        :class="[fullscreen ? 'h-[85vh] w-[90vw] max-w-none' : '', isTop ? '' : 'pointer-events-none']"
        :style="{ '--modal-width': width ?? '40rem', zIndex: 50 + depth * 10, opacity: isTop ? '1' : '0.55', scale: isTop ? '1' : '0.97' }"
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
