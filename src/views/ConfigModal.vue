<script setup lang="ts">
import { reactive, ref } from "vue";
import { PhArrowsLeftRight, PhBell, PhCloudArrowDown, PhCloudArrowUp, PhEye, PhFlask, PhGlobe, PhChartPie, PhPlay, PhShuffle, PhSliders, PhTag, PhXCircle } from "@phosphor-icons/vue";
import CategoriesTab from "./config/CategoriesTab.vue";
import SyncTab from "./config/SyncTab.vue";
import { pull, push, reconfigure, remoteDamaged, sync } from "../stores/sync";
import BaseModal from "../components/BaseModal.vue";
import ConfirmModal from "../components/ConfirmModal.vue";
import type { Config } from "../types";
import { config, saveConfig, updateConfig } from "../stores/config";
import { importing, modalOpen, pushToast } from "../stores/ui";
import { db, exportBackup, importBackup, isTauri } from "../lib/db";
import { playNotificationSound } from "../lib/notifications";
import { useI18n } from "vue-i18n";
import { disable as disableAutostart, enable as enableAutostart } from "@tauri-apps/plugin-autostart";
import { applyTrayIcon, syncTrayMenu } from "../lib/tray";

type Tab = "general" | "categories" | "behavior" | "display" | "notifications" | "data" | "sync" | "language" | "experimental";
const tab = ref<Tab>("general");
const clearOpen = ref(false);
const syncWizardOpen = ref(false);
const tabs: { id: Tab; label: string; icon: unknown }[] = [
  { id: "general", label: "settings.general", icon: PhSliders },
  { id: "categories", label: "categories.manage", icon: PhTag },
  { id: "behavior", label: "settings.behavior", icon: PhShuffle },
  { id: "display", label: "settings.display", icon: PhEye },
  { id: "notifications", label: "settings.notifications", icon: PhBell },
  { id: "data", label: "settings.data", icon: PhChartPie },
  { id: "sync", label: "settings.sync", icon: PhArrowsLeftRight },
  { id: "language", label: "settings.language", icon: PhGlobe },
  { id: "experimental", label: "settings.experimental", icon: PhFlask }
];

const soundOptions = ["none", "pop", "bell", "soft-bell", "soft", "tiny", "piano", "positive", "metal"];
const languages = reactive([
  ["en", "English"],
  ["es", "Español"],
  ["fr", "Français"],
  ["de", "Deutsch"],
  ["it", "Italiano"],
  ["pt", "Português"],
  ["ru", "русский"],
  ["hi", "हिंदी"],
  ["ja", "日本"],
  ["pl", "Polski"],
  ["ar", "عرب"],
  ["ko", "한국어"],
  ["zh_cn", "简体中文"],
  ["zh_tw", "繁體中文"],
  ["uk", "український"],
  ["tr", "Türk"],
  ["vi", "Tiếng Việt"],
  ["he", "עִברִית"]
]);

function set<K extends keyof Config>(key: K, value: Config[K]) {
  updateConfig(key, value);
  if (key === "syncEnabled" || key === "syncEveryMinutes" || key === "syncOnChange") reconfigure(config);
  if (key === "language") void syncTrayMenu(useI18n().t("ui.open"), useI18n().t("ui.quit"));
}

/** Overwrite a remote that failed validation with this device's data. */
async function repairRemote(): Promise<void> {
  if (await push()) await syncNow();
}

async function syncNow(): Promise<void> {
  // A winning pull reloads the page itself; otherwise this device pushes.
  const result = await pull();
  if (result === "unchanged" || result === "failed") await push();
}

async function toggleAutostart(value: boolean) {
  set("openOnStartup", value);
  if (!isTauri()) return;
  if (value) await enableAutostart();
  else await disableAutostart();
}

async function toggleDarkTray(value: boolean) {
  set("darkTrayIcon", value);
  await applyTrayIcon(value);
}

async function doExport() {
  try {
    importing.value = "settings.exporting";
    await exportBackup();
  } finally {
    importing.value = null;
  }
}

async function doImport() {
  try {
    importing.value = "settings.importing";
    const done = await importBackup();
    if (done) window.location.reload();
  } catch {
    pushToast("settings.invalidFile");
  } finally {
    importing.value = null;
  }
}

async function clearData() {
  await db.clearAllData();
  window.location.reload();
}

function play() {
  playNotificationSound(config.notificationSound);
}
</script>

<template>
  <BaseModal :open="modalOpen.config" :title="$t('settings.settings')" width="50rem" @update:open="modalOpen.config = $event">
    <div class="flex min-h-[26rem]">
      <nav class="w-48 shrink-0 border-r border-border py-2 dark:border-border-dark">
        <button
          v-for="item in tabs"
          :key="item.id"
          type="button"
          class="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
          :class="tab === item.id ? 'bg-black/5 font-medium dark:bg-white/10' : ''"
          @click="tab = item.id"
        >
          <component :is="item.icon" :size="16" />
          {{ $t(item.label) }}
        </button>
      </nav>

      <div class="min-w-0 flex-1 overflow-y-auto px-5 py-3 text-sm">
        <template v-if="tab === 'general'">
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.calendar") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.calendar" @change="set('calendar', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.customLists") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.customList" @change="set('customList', ($event.target as HTMLInputElement).checked)" />
          </label>
          <template v-if="isTauri()">
            <label class="flex items-center justify-between py-2">
              <span>{{ $t("settings.openOnStartup") }}</span>
              <input type="checkbox" class="h-4 w-4" :checked="config.openOnStartup" @change="toggleAutostart(($event.target as HTMLInputElement).checked)" />
            </label>
            <label class="flex items-center justify-between py-2">
              <span>{{ $t("settings.runInBackground") }}</span>
              <input type="checkbox" class="h-4 w-4" :checked="config.runInBackground" @change="set('runInBackground', ($event.target as HTMLInputElement).checked)" />
            </label>
          </template>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.reportErrors") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.reportErrors" @change="set('reportErrors', ($event.target as HTMLInputElement).checked)" />
          </label>
        </template>

        <template v-else-if="tab === 'categories'">
          <CategoriesTab />
        </template>

        <template v-else-if="tab === 'behavior'">
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.moveOldTasks") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.moveOldTasks" @change="set('moveOldTasks', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.weekStartOnMonday") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.weekStartOnMonday" @change="set('weekStartOnMonday', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.startCalendarYesterday") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.startCalendarYesterday" @change="set('startCalendarYesterday', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.autoReorderTasks") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.autoReorderTasks" @change="set('autoReorderTasks', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.moveCompletedTaskToBottom") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.moveCompletedTaskToBottom" @change="set('moveCompletedTaskToBottom', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.moveCompletedSubTaskToBottom") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.moveCompletedSubTaskToBottom" @change="set('moveCompletedSubTaskToBottom', ($event.target as HTMLInputElement).checked)" />
          </label>
        </template>

        <template v-else-if="tab === 'display'">
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.darkTheme") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.darkTheme" @change="set('darkTheme', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label v-if="isTauri()" class="flex items-center justify-between py-2">
            <span>{{ $t("settings.darkTrayIcon") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.darkTrayIcon" @change="toggleDarkTray(($event.target as HTMLInputElement).checked)" />
          </label>
          <div class="my-2 h-px bg-border dark:bg-border-dark" />
          <label class="block py-2">
            {{ $t("settings.columns") }}: {{ config.columns }}
            <input v-model.number="config.columns" type="range" min="1" max="12" class="mt-1 w-full" @change="set('columns', config.columns)" />
          </label>
          <label class="block py-2">
            {{ $t("settings.lists_columns") }}: {{ config.customColumns }}
            <input v-model.number="config.customColumns" type="range" min="1" max="12" class="mt-1 w-full" @change="set('customColumns', config.customColumns)" />
          </label>
          <label class="block py-2">
            {{ $t("settings.zoom") }}: {{ config.zoom }}%
            <input v-model.number="config.zoom" type="range" min="50" max="200" step="5" class="mt-1 w-full" @change="set('zoom', config.zoom)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.compactView") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.compactView" @change="set('compactView', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.fullscreenToDoModal") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.fullscreenToDoModal" @change="set('fullscreenToDoModal', ($event.target as HTMLInputElement).checked)" />
          </label>
        </template>

        <template v-else-if="tab === 'experimental'">
          <p class="m-0 py-2 text-xs text-gray-500">{{ $t("settings.experimentalHint") }}</p>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.interfaceSounds") }}</span>
            <input
              type="checkbox"
              class="h-4 w-4"
              :checked="config.interfaceSounds"
              @change="set('interfaceSounds', ($event.target as HTMLInputElement).checked)"
            />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.experimentalSearch") }}</span>
            <input
              type="checkbox"
              class="h-4 w-4"
              :checked="config.experimentalSearch"
              @change="set('experimentalSearch', ($event.target as HTMLInputElement).checked)"
            />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.smartParsing") }}</span>
            <input
              type="checkbox"
              class="h-4 w-4"
              :checked="config.smartParsing"
              @change="set('smartParsing', ($event.target as HTMLInputElement).checked)"
            />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.sortByPriority") }}</span>
            <input
              type="checkbox"
              class="h-4 w-4"
              :checked="config.sortByPriority"
              @change="set('sortByPriority', ($event.target as HTMLInputElement).checked)"
            />
          </label>
        </template>

        <template v-else-if="tab === 'sync'">
          <p class="m-0 py-2 text-xs text-gray-500">{{ $t("settings.syncHint") }}</p>
          <div class="flex items-center justify-between py-3">
            <span>{{ $t("sync.status") }}</span>
            <span class="text-xs text-gray-500">
              <template v-if="!sync.configured">{{ $t("sync.notConnected") }}</template>
              <template v-else-if="sync.state === 'syncing'">{{ $t("sync.syncing") }}</template>
              <template v-else-if="sync.lastSyncedAt">{{ new Date(sync.lastSyncedAt).toLocaleString() }}</template>
              <template v-else>{{ $t("sync.never") }}</template>
            </span>
          </div>
          <p v-if="sync.lastError" class="m-0 py-1 text-xs text-red-600">{{ sync.lastError }}</p>
          <div v-if="remoteDamaged()" class="my-2 rounded border border-amber-400 p-2 text-xs">
            <p class="m-0 pb-2">{{ $t("sync.remoteDamaged") }}</p>
            <p class="m-0 pb-2 text-gray-500">{{ $t("sync.replaceRemoteHint") }}</p>
            <button type="button" class="rounded border border-border px-2 py-1 dark:border-border-dark" :disabled="sync.state === 'syncing'" @click="repairRemote">
              {{ $t("sync.replaceRemote") }}
            </button>
          </div>
          <div class="flex items-center justify-between py-3">
            <span>{{ $t("sync.connect") }}</span>
            <button type="button" class="flex w-40 items-center justify-center gap-2 rounded border border-border px-2 py-1 dark:border-border-dark" @click="syncWizardOpen = true">
              <PhArrowsLeftRight :size="16" /> {{ sync.configured ? $t("sync.manage") : $t("sync.setUp") }}
            </button>
          </div>
          <template v-if="sync.configured">
            <div class="my-2 h-px bg-border dark:bg-border-dark" />
            <label class="flex items-center justify-between py-2">
              <span>{{ $t("sync.onChange") }}</span>
              <input type="checkbox" class="h-4 w-4" :checked="config.syncOnChange" @change="set('syncOnChange', ($event.target as HTMLInputElement).checked)" />
            </label>
            <label class="flex items-center justify-between py-2">
              <span>{{ $t("sync.onClose") }}</span>
              <input type="checkbox" class="h-4 w-4" :checked="config.syncOnClose" @change="set('syncOnClose', ($event.target as HTMLInputElement).checked)" />
            </label>
            <label class="flex items-center justify-between py-2">
              <span>{{ $t("sync.every") }}</span>
              <select class="rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" :value="config.syncEveryMinutes" @change="set('syncEveryMinutes', Number(($event.target as HTMLSelectElement).value))">
                <option v-for="minutes in [1, 5, 15, 30, 60]" :key="minutes" :value="minutes">{{ $t("sync.minutes", { count: minutes }) }}</option>
              </select>
            </label>
            <div class="flex items-center justify-between py-3">
              <span>{{ $t("sync.syncNow") }}</span>
              <button type="button" class="rounded border border-border px-3 py-1 text-sm dark:border-border-dark" :disabled="sync.state === 'syncing'" @click="syncNow">
                {{ sync.state === "syncing" ? $t("sync.syncing") : $t("sync.now") }}
              </button>
            </div>
          </template>
          <SyncTab :open="syncWizardOpen" @update:open="syncWizardOpen = $event" />
        </template>

        <template v-else-if="tab === 'notifications'">
          <label v-if="isTauri()" class="flex items-center justify-between py-2">
            <span>{{ $t("settings.notificationOnStartup") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.notificationOnStartup" @change="set('notificationOnStartup', ($event.target as HTMLInputElement).checked)" />
          </label>
          <label class="flex items-center justify-between py-2">
            <span>{{ $t("settings.notificationIndicator") }}</span>
            <input type="checkbox" class="h-4 w-4" :checked="config.notificationIndicator" @change="set('notificationIndicator', ($event.target as HTMLInputElement).checked)" />
          </label>
          <div class="my-2 h-px bg-border dark:bg-border-dark" />
          <label class="block py-2">
            {{ $t("settings.notificationSound") }}
            <div class="mt-1 flex gap-2">
              <select v-model="config.notificationSound" class="flex-1 rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" @change="set('notificationSound', config.notificationSound)">
                <option v-for="sound in soundOptions" :key="sound" :value="sound">{{ sound }}</option>
              </select>
              <button type="button" class="rounded border border-border px-3 dark:border-border-dark" @click="play">
                <PhPlay :size="16" />
              </button>
            </div>
          </label>
        </template>

        <template v-else-if="tab === 'data'">
          <div class="flex items-center justify-between py-3">
            <span>{{ $t("settings.exportData") }}</span>
            <button type="button" class="flex w-40 items-center justify-center gap-2 rounded border border-border px-2 py-1 dark:border-border-dark" @click="doExport">
              <PhCloudArrowDown :size="16" /> {{ $t("settings.export") }}
            </button>
          </div>
          <div class="flex items-center justify-between py-3">
            <span>{{ $t("settings.importData") }}</span>
            <button type="button" class="flex w-40 items-center justify-center gap-2 rounded border border-border px-2 py-1 dark:border-border-dark" @click="doImport">
              <PhCloudArrowUp :size="16" /> {{ $t("settings.import") }}
            </button>
          </div>
          <div class="flex items-center justify-between py-3">
            <span>{{ $t("settings.clearData") }}</span>
            <button type="button" class="flex w-40 items-center justify-center gap-2 rounded border border-red-300 bg-red-50 px-2 py-1 text-red-600 hover:border-red-400 hover:bg-red-100 dark:border-red-400/40 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20" @click="clearOpen = true">
              <PhXCircle :size="16" /> {{ $t("settings.clear") }}
            </button>
          </div>
        </template>

        <template v-else>
          <label class="block py-2">
            {{ $t("settings.language") }}
            <select v-model="config.language" class="mt-1 w-full rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" @change="set('language', config.language)">
              <option v-for="[code, label] in languages" :key="code" :value="code">{{ label }}</option>
            </select>
          </label>
        </template>
      </div>
    </div>
    <template #footer>
      <div class="flex justify-end">
        <button type="button" class="rounded border border-border px-4 py-1.5 dark:border-border-dark" @click="modalOpen.config = false">
          {{ $t("ui.cancel") }}
        </button>
      </div>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="clearOpen"
    :title="$t('settings.clearData')"
    :text="$t('settings.clearDataDetails')"
    :ok-text="$t('settings.clearData')"
    @update:open="clearOpen = $event"
    @ok="clearData"
  />
</template>
