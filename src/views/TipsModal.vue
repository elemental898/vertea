<script setup lang="ts">
import { computed, ref } from "vue";
import { PhArrowLeft, PhArrowRight, PhInfo } from "@phosphor-icons/vue";
import BaseModal from "../components/BaseModal.vue";
import { modalOpen } from "../stores/ui";

const index = ref(0);
const tipKeys = ["tip1", "tip2", "tip3", "tip4", "tip5", "tip6", "tip7", "tip8", "tip9", "tip13", "tip14", "tip15", "tip16", "tip17", "tip18"];
const tips = computed(() => tipKeys.map((key) => `tips.${key}`));

function next() {
  index.value = (index.value + 1) % tips.value.length;
}
function back() {
  index.value = (index.value - 1 + tips.value.length) % tips.value.length;
}
</script>

<template>
  <BaseModal :open="modalOpen.tips" :title="$t('tips.tips')" width="37rem" @update:open="modalOpen.tips = $event">
    <div class="flex min-h-24 items-start gap-4 px-5 py-4 text-sm">
      <PhInfo :size="34" class="shrink-0 text-accent" />
      <p class="m-0 pt-2">{{ $t(tips[index]) }}</p>
    </div>
    <template #footer>
      <div class="flex gap-2">
        <button type="button" class="flex flex-1 items-center justify-center gap-1 rounded border border-border px-3 py-2 dark:border-border-dark" @click="back">
          <PhArrowLeft /> {{ $t("tips.back") }}
        </button>
        <button type="button" class="flex flex-1 items-center justify-center gap-1 rounded border border-border px-3 py-2 dark:border-border-dark" @click="next">
          {{ $t("tips.next") }} <PhArrowRight />
        </button>
      </div>
    </template>
  </BaseModal>
</template>
