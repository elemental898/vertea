<script setup lang="ts">
import { onMounted, ref } from "vue";
import { config } from "../stores/config";

const show = ref(true);
const hide = () => (show.value = false);

defineExpose({ hide });

// Fallback: never keep the splash up if startup hangs.
onMounted(() => window.setTimeout(hide, 4000));
</script>

<template>
  <Transition name="fade">
    <div
      v-if="show"
      id="splashScreen"
      class="absolute inset-0 z-[60] flex items-center justify-center bg-surface dark:bg-surface-dark"
    >
      <img :src="config.darkTheme ? '/img/logo-white.png' : '/img/logo-color.png'" alt="Vertea" class="h-24" />
    </div>
  </Transition>
</template>

<style scoped>
.fade-leave-active {
  transition:
    opacity 0.25s ease,
    visibility 0.25s;
}
.fade-leave-to {
  opacity: 0;
}
</style>
