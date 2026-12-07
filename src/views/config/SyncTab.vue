<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { PhCheck, PhCircleNotch, PhCloudArrowUp, PhX } from "@phosphor-icons/vue";
import BaseModal from "../../components/BaseModal.vue";
import { config, updateConfig } from "../../stores/config";
import { currentCredentials, pull, reconfigure, saveCredentials, sync, testConnection, unpair } from "../../stores/sync";
import { SYNC_PROVIDERS } from "../../lib/syncCore";
import type { SyncConfig, SyncProvider } from "../../types";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ "update:open": [value: boolean] }>();

/** Wizard stages: pick a provider → enter credentials → verify → done. */
type Step = "provider" | "credentials" | "verify";
const step = ref<Step>("provider");
const provider = ref<SyncProvider>("nextcloud");
const url = ref("");
const username = ref("");
const password = ref("");
const busy = ref(false);
const testError = ref<string | null>(null);
const testResult = ref<string | null>(null);

const active = computed(() => SYNC_PROVIDERS.find((entry) => entry.id === provider.value)!);

onMounted(async () => {
  const existing = currentCredentials();
  if (existing) {
    provider.value = existing.provider;
    url.value = existing.url;
    username.value = existing.username;
    password.value = existing.password;
  }
});

function pick(id: SyncProvider): void {
  provider.value = id;
  testError.value = null;
  testResult.value = null;
  step.value = "credentials";
}

async function runTest(): Promise<void> {
  busy.value = true;
  testError.value = null;
  testResult.value = null;
  try {
    const draft: SyncConfig = { provider: provider.value, url: url.value, username: username.value, password: password.value };
    const names = await testConnection(draft);
    testResult.value = names.join(", ");
    step.value = "verify";
  } catch (error) {
    testError.value = error instanceof Error ? error.message : String(error);
  } finally {
    busy.value = false;
  }
}

async function finish(): Promise<void> {
  busy.value = true;
  try {
    await saveCredentials({ provider: provider.value, url: url.value, username: username.value, password: password.value });
    // Enabled before the first pull because a winning pull reloads the page:
    // set afterwards and the reload would restore a still-disabled config.
    updateConfig("syncEnabled", true);
    // First pull: an empty remote gets this device's data pushed up; an
    // existing remote means the wizard ends with the freshest data applied.
    // A winning pull reloads the page; an empty remote gets pushed up below.
    const result = await pull();
    if (result === "failed") {
      // Leaving sync on after a failed setup armed an interval that failed on
      // every tick (a fresh failure toast each launch). Keep the credentials,
      // which the user typed and may want to retry, but stop syncing.
      updateConfig("syncEnabled", false);
      reconfigure(config);
      testError.value = sync.lastError ?? active.value.hint;
      return;
    }
    emit("update:open", false);
  } catch (error) {
    testError.value = error instanceof Error ? error.message : String(error);
  } finally {
    busy.value = false;
  }
}

async function disconnect(): Promise<void> {
  busy.value = true;
  try {
    await unpair();
    updateConfig("syncEnabled", false);
    step.value = "provider";
    emit("update:open", false);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <BaseModal :open="open" width="30rem" @update:open="emit('update:open', $event)">
    <template #header>
      <div class="flex items-center gap-2">
        <PhCloudArrowUp :size="18" />
        <h2 class="m-0 text-base font-medium">{{ $t("sync.title") }}</h2>
      </div>
    </template>

    <div class="px-4 py-2">
      <!-- Step 1: which service -->
      <template v-if="step === 'provider'">
        <p class="m-0 pb-2 text-xs text-gray-500">{{ $t("sync.intro") }}</p>
        <button
          v-for="entry in SYNC_PROVIDERS"
          :key="entry.id"
          type="button"
          class="mb-2 flex w-full items-center justify-between rounded border border-border px-3 py-2 text-left dark:border-border-dark"
          @click="pick(entry.id)"
        >
          <span>
            <span class="block text-sm">{{ $t(`sync.provider_${entry.id}`) }}</span>
            <span class="block text-xs text-gray-500">{{ $t(entry.hint) }}</span>
          </span>
        </button>
        <div v-if="sync.configured" class="mt-3 border-t border-border pt-3 dark:border-border-dark">
          <p class="m-0 pb-2 text-xs text-gray-500">
            {{ $t("sync.currentlyConnected") }}
            <span v-if="sync.lastSyncedAt">{{ $t("sync.lastSynced") }} {{ new Date(sync.lastSyncedAt).toLocaleString() }}</span>
          </p>
          <button type="button" class="rounded border border-red-400 px-3 py-1 text-sm text-red-600" @click="disconnect">
            {{ $t("sync.disconnect") }}
          </button>
        </div>
      </template>

      <!-- Step 2: credentials -->
      <template v-else-if="step === 'credentials'">
        <label v-if="provider !== 'dropbox'" class="block py-2">
          {{ $t("sync.serverUrl") }}
          <input v-model="url" type="text" class="mt-1 w-full rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" :placeholder="provider === 'nextcloud' ? 'https://example.com/cloud' : 'https://dav.example.com/vertea'" />
        </label>
        <label v-if="provider === 'dropbox'" class="block py-2">
          {{ $t("sync.dropboxFolder") }}
          <input v-model="url" type="text" class="mt-1 w-full rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" :placeholder="'Vertea'" />
        </label>
        <label v-if="active.needsUsername" class="block py-2">
          {{ $t("sync.username") }}
          <input v-model="username" type="text" class="mt-1 w-full rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" autocomplete="off" />
        </label>
        <label class="block py-2">
          {{ $t(provider === "dropbox" ? "sync.token" : "sync.password") }}
          <input v-model="password" type="password" class="mt-1 w-full rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark" autocomplete="new-password" />
        </label>
        <p class="m-0 py-1 text-xs text-gray-500">
          {{ provider === "dropbox" ? $t("sync.dropboxTokenHint") : provider === "nextcloud" ? $t("sync.nextcloudHint") : $t("sync.folderHint") }}
        </p>
        <p v-if="testError" class="m-0 py-1 text-xs text-red-600">{{ testError }}</p>
      </template>

      <!-- Step 3: confirm -->
      <template v-else-if="step === 'verify'">
        <p class="flex items-center gap-2 py-2 text-sm">
          <PhCheck class="text-green-600" :size="18" />
          {{ $t("sync.testOk", { server: testResult }) }}
        </p>
        <p class="m-0 py-1 text-xs text-gray-500">{{ $t("sync.finishHint") }}</p>
      </template>
    </div>

    <template #footer>
      <div class="flex items-center justify-between">
        <button type="button" class="flex items-center gap-1 rounded border border-border px-3 py-1.5 dark:border-border-dark" :disabled="busy" @click="step === 'provider' ? emit('update:open', false) : (step = 'provider')">
          <PhX :size="14" /> {{ $t("ui.back") }}
        </button>
        <button
          v-if="step !== 'provider'"
          type="button"
          class="flex items-center gap-2 rounded bg-black px-4 py-1.5 text-white disabled:opacity-50 dark:bg-white dark:text-black"
          :disabled="busy"
          @click="step === 'credentials' ? runTest() : finish()"
        >
          <PhCircleNotch v-if="busy" class="animate-spin" :size="14" />
          {{ step === "credentials" ? $t("sync.test") : $t("sync.turnOn") }}
        </button>
      </div>
    </template>
  </BaseModal>
</template>
