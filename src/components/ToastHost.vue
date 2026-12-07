<script setup lang="ts">
import { toasts, dismissToast } from "../stores/ui";
</script>

<template>
  <div class="pointer-events-none fixed bottom-0 right-0 z-[70] flex flex-col gap-2 p-3">
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto flex min-w-64 items-center gap-3 rounded-md border border-border bg-white px-4 py-3 text-sm shadow-lg dark:border-border-dark dark:bg-panel-dark"
        role="alert"
      >
        <span v-if="toast.busy" class="shrink-0 text-accent" aria-hidden="true">
          <svg class="h-4 w-4 animate-spin" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-opacity="0.25" stroke-width="2" />
            <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </span>
        <span class="flex-1">
          {{ toast.text }}
          <button
            v-if="toast.subText"
            type="button"
            class="ml-1 font-semibold text-accent hover:underline"
            @click="toast.onSubText?.()"
          >
            {{ toast.subText }}
          </button>
        </span>
        <button
          type="button"
          class="text-gray-400 hover:text-black dark:hover:text-white"
          :aria-label="toast.busy ? $t('ui.syncToastActive') : 'Dismiss'"
          @click="dismissToast(toast.id)"
        >
          ✕
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
