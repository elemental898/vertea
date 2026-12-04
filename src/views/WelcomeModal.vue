<script setup lang="ts">
import { computed, ref } from "vue";
import { PhArrowLeft, PhArrowRight, PhCheckCircle, PhCircleHalf, PhShieldCheck, PhAppWindow } from "@phosphor-icons/vue";
import BaseModal from "../components/BaseModal.vue";
import { config, updateConfig } from "../stores/config";
import { modalOpen } from "../stores/ui";
import { isTauri } from "../lib/db";
import { supportedLocales } from "../i18n";
import { createInitialData } from "../lib/initialData";
import { useI18n } from "vue-i18n";
import { syncTrayMenu } from "../lib/tray";

const { t } = useI18n();
const step = ref(0);
const language = ref(config.language);
const dark = ref(config.darkTheme);
const openOnStartup = ref(config.openOnStartup);
const runInBackground = ref(config.runInBackground);
const reportErrors = ref(config.reportErrors);

const steps = computed(() => (isTauri() ? [0, 1, 2, 3, 4] : [0, 1, 3, 4]));
const current = computed(() => steps.value[step.value]);
const languageNames: Record<string, string> = {
  en: "English", es: "Español", fr: "Français", de: "Deutsch", it: "Italiano", pt: "Português", ru: "русский",
  hi: "हिंदी", ja: "日本", pl: "Polski", ar: "عرب", ko: "한국어", zh_cn: "简体中文", zh_tw: "繁體中文",
  uk: "український", tr: "Türk", vi: "Tiếng Việt", he: "עִברִית"
};

function next() {
  if (step.value < steps.value.length - 1) step.value++;
}
function back() {
  if (step.value > 0) step.value--;
}

async function finish() {
  updateConfig("firstTimeOpen", false);
  await createInitialData((key) => t(key));
  modalOpen.welcome = false;
}

function applyLanguage() {
  updateConfig("language", language.value);
  void syncTrayMenu(t("ui.open"), t("ui.quit"));
}
function applyTheme() {
  updateConfig("darkTheme", dark.value);
}
function applyDesktop() {
  updateConfig("openOnStartup", openOnStartup.value);
  updateConfig("runInBackground", runInBackground.value);
}
function applyPrivacy() {
  updateConfig("reportErrors", reportErrors.value);
}
</script>

<template>
  <BaseModal :open="modalOpen.welcome" width="35rem" :closable="false" @update:open="modalOpen.welcome = $event">
    <div class="px-6 py-4 text-sm">
      <div v-if="current === 0" class="flex flex-col gap-3">
        <div class="flex items-center gap-4">
          <img src="/img/logo-color.png" alt="Vertea" class="w-24 dark:hidden" />
          <img src="/img/logo-white.png" alt="Vertea" class="hidden w-24 dark:block" />
          <div>
            <h4 class="m-0 text-lg font-medium">{{ $t("welcome.welcome") }}</h4>
            <p class="m-0 opacity-70">{{ $t("welcome.welcomeText") }}</p>
          </div>
        </div>
        <select v-model="language" class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" @change="applyLanguage">
          <option v-for="code in supportedLocales" :key="code" :value="code">{{ languageNames[code] ?? code }}</option>
        </select>
      </div>

      <div v-else-if="current === 1" class="flex flex-col gap-3">
        <h4 class="m-0 flex items-center gap-2 text-lg font-medium"><PhCircleHalf /> {{ $t("welcome.theme") }}</h4>
        <p class="m-0 opacity-70">{{ $t("welcome.themeText") }}</p>
        <label class="flex items-center gap-2">
          <input v-model="dark" type="checkbox" class="h-4 w-4" @change="applyTheme" />
          {{ $t("settings.darkTheme") }}
        </label>
      </div>

      <div v-else-if="current === 2" class="flex flex-col gap-3">
        <h4 class="m-0 flex items-center gap-2 text-lg font-medium"><PhAppWindow /> {{ $t("settings.settings") }}</h4>
        <label class="flex items-center justify-between">
          <span>{{ $t("settings.openOnStartup") }}</span>
          <input v-model="openOnStartup" type="checkbox" class="h-4 w-4" @change="applyDesktop" />
        </label>
        <label class="flex items-center justify-between">
          <span>{{ $t("settings.runInBackground") }}</span>
          <input v-model="runInBackground" type="checkbox" class="h-4 w-4" @change="applyDesktop" />
        </label>
      </div>

      <div v-else-if="current === 3" class="flex flex-col gap-3">
        <h4 class="m-0 flex items-center gap-2 text-lg font-medium"><PhShieldCheck /> {{ $t("welcome.privacy") }}</h4>
        <p class="m-0 opacity-70">{{ $t("welcome.privacyText") }}</p>
        <span class="italic opacity-60">{{ $t("welcome.privacySub") }}</span>
        <label class="flex items-center justify-center gap-2">
          <input v-model="reportErrors" type="checkbox" class="h-4 w-4" @change="applyPrivacy" />
          {{ $t("settings.reportErrors") }}
        </label>
      </div>

      <div v-else class="flex flex-col gap-3">
        <h4 class="m-0 flex items-center gap-2 text-lg font-medium"><PhCheckCircle /> {{ $t("welcome.allReady") }}</h4>
        <p class="m-0 opacity-70">{{ $t("welcome.allReadyText") }}</p>
        <span class="italic opacity-60">{{ $t("welcome.allReadySub") }}</span>
      </div>
    </div>
    <template #footer>
      <div class="flex gap-2">
        <button type="button" class="flex flex-1 items-center justify-center gap-1 rounded border border-border px-3 py-2 dark:border-border-dark" :class="step === 0 ? 'invisible' : ''" @click="back">
          <PhArrowLeft /> {{ $t("welcome.back") }}
        </button>
        <button v-if="step < steps.length - 1" type="button" class="flex flex-1 items-center justify-center gap-1 rounded border border-border px-3 py-2 dark:border-border-dark" @click="next">
          {{ $t("welcome.next") }} <PhArrowRight />
        </button>
        <button v-else type="button" class="flex-1 rounded bg-accent px-3 py-2 text-white" @click="finish">
          {{ $t("welcome.ready") }}
        </button>
      </div>
    </template>
  </BaseModal>
</template>
