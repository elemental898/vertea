<script setup lang="ts">
import { onMounted, ref } from "vue";
import BaseModal from "../components/BaseModal.vue";
import { modalOpen } from "../stores/ui";
import { db } from "../lib/db";

const version = ref("3.1.0");
onMounted(async () => {
  version.value = await db.appVersion();
});
</script>

<template>
  <BaseModal :open="modalOpen.about" :title="$t('about.about')" width="24rem" @update:open="modalOpen.about = $event">
    <div class="flex flex-col items-center gap-2 px-5 py-4 text-center text-xs">
      <img src="/img/logo-color.png" alt="Vertea" class="w-48 dark:hidden" />
      <img src="/img/logo-white.png" alt="Vertea" class="hidden w-48 dark:block" />
      <span>
        {{ $t("about.version") }} {{ version }} •
        <a class="underline opacity-70" href="https://github.com/elemental898/vertea/blob/main/changelog.md" target="_blank">
          {{ $t("ui.changeLog") }}
        </a>
      </span>
      <a class="underline opacity-70" href="https://github.com/elemental898/vertea" target="_blank">{{ $t("about.site") }}</a>
      <p class="max-w-[19rem] leading-relaxed opacity-70">{{ $t("about.desc") }}</p>
      <div class="my-2 h-px w-full bg-border dark:bg-border-dark" />
      <div class="flex flex-col items-center gap-1">
        <strong>Elemental</strong>
        <span class="opacity-60">@elemental898 · {{ $t("about.authorRole") }} · Poland</span>
      </div>
      <div class="my-2 h-px w-full bg-border dark:bg-border-dark" />
      <div class="flex gap-3 opacity-80">
        <a href="https://github.com/elemental898/vertea/graphs/contributors" target="_blank">{{ $t("about.contributors") }}</a>
        <a href="https://github.com/elemental898/vertea/blob/main/LICENSE" target="_blank">{{ $t("about.license") }}</a>
      </div>
      <span class="mt-2">{{ $t("about.madeWith") }} ♥ {{ $t("about.inPoland") }}</span>
      <span class="opacity-60">
        {{ $t("about.forkOf") }}
        <a class="underline" href="https://github.com/manuelernestog/weektodo" target="_blank">WeekToDo</a> by Manuel Ernesto
      </span>
    </div>
  </BaseModal>
</template>
