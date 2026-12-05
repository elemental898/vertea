<!--
  The card that follows the cursor while a task or custom list is held.
  Rendered once at app root; transforms itself in a rAF so it stays
  composited and never reflows layout.
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { PhCircle, PhDotsSixVertical } from "@phosphor-icons/vue";
import { dragState } from "../lib/dragSort";

const el = ref<HTMLElement | null>(null);
let raf = 0;
let tilt = 0;
let lastX = 0;

const visible = computed(() => dragState.active && dragState.kind !== null);
const offsetX = computed(() => (dragState.kind === "list" ? 0 : 18));
// Above the cursor, so the card never covers the gap it is marking.
const offsetY = -34;

function tick(): void {
  const node = el.value;
  if (node && visible.value) {
    // Tilt toward the direction of travel, for a held-in-hand feel.
    tilt += ((dragState.x - lastX) * 0.35 - tilt) * 0.18;
    tilt = Math.max(-5, Math.min(5, tilt));
    lastX = dragState.x;
    node.style.transform = `translate3d(${dragState.x + offsetX.value}px, ${dragState.y + offsetY}px, 0) rotate(${tilt.toFixed(2)}deg)`;
  }
  raf = requestAnimationFrame(tick);
}

onMounted(() => {
  raf = requestAnimationFrame(tick);
});
onUnmounted(() => cancelAnimationFrame(raf));
</script>

<template>
  <div
    v-if="visible"
    ref="el"
    class="drag-preview"
    :style="{ width: dragState.kind === 'task' ? `${dragState.width}px` : undefined }"
  >
    <div v-if="dragState.kind === 'task'" class="flex min-h-[26px] items-start px-2 py-0.5 text-sm leading-5">
      <span class="flex min-w-0 flex-1 items-start gap-1">
        <PhCircle :size="12" class="mt-1 shrink-0 opacity-60" />
        <span class="min-w-0">{{ dragState.taskText }}</span>
      </span>
    </div>
    <div v-else class="flex items-center gap-2 px-2 py-1 text-sm">
      <PhDotsSixVertical :size="16" class="shrink-0 opacity-50" />
      <span class="truncate text-[21px] font-medium">{{ dragState.listName }}</span>
    </div>
  </div>
</template>
