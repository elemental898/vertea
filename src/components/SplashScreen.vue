<script setup lang="ts">
import { onMounted, ref } from "vue";
import { config } from "../stores/config";

const show = ref(true);

defineExpose({ hide: () => (show.value = false) });

onMounted(() => {
  window.setTimeout(() => (show.value = false), 1500);
});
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
    opacity 0.6s ease,
    visibility 0.6s;
}
.fade-leave-to {
  opacity: 0;
}
</style>
