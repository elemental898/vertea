<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import BaseModal from "./BaseModal.vue";
import { db } from "../lib/db";
import { isDayList, shortDate, weekdayName } from "../lib/date";
import type { SearchHit } from "../types";
import { config } from "../stores/config";
import { modalOpen, selectedTodo } from "../stores/ui";
import { customLists, loadList, todoLists } from "../stores/todoLists";

const query = ref("");
const hits = ref<SearchHit[]>([]);
const active = ref(0);
const searching = ref(false);
const inputEl = ref<HTMLInputElement | null>(null);

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let requestId = 0;

const locale = computed(() => config.language || "en");
const showHint = computed(() => query.value.trim().length > 0 && query.value.trim().length < 2);
const showEmpty = computed(
  () => !searching.value && query.value.trim().length >= 2 && hits.value.length === 0
);

function listLabel(listId: string): string {
  if (isDayList(listId)) {
    return `${weekdayName(listId, locale.value)} · ${shortDate(listId, locale.value)}`;
  }
  return customLists.find((list) => list.id === listId)?.name || listId;
}

async function runSearch(text: string) {
  const trimmed = text.trim();
  const id = ++requestId;
  if (trimmed.length < 2) {
    hits.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  try {
    const result = await db.searchTasks(trimmed);
    if (id !== requestId) return;
    hits.value = result;
    active.value = 0;
  } finally {
    if (id === requestId) searching.value = false;
  }
}

function scheduleSearch(text: string) {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runSearch(text);
  }, 120);
}

watch(
  () => modalOpen.search,
  async (open) => {
    if (!open) {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = null;
      requestId++; // a close must also invalidate an in-flight request
      query.value = "";
      hits.value = [];
      active.value = 0;
      searching.value = false;
      return;
    }
    await nextTick();
    inputEl.value?.focus();
    inputEl.value?.select();
  }
);

watch(query, (value) => scheduleSearch(value));

function onKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (!hits.value.length) return;
    active.value = (active.value + 1) % hits.value.length;
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    if (!hits.value.length) return;
    active.value = (active.value - 1 + hits.value.length) % hits.value.length;
  } else if (event.key === "Enter") {
    event.preventDefault();
    const hit = hits.value[active.value];
    if (hit) void openHit(hit);
  }
}

async function openHit(hit: SearchHit) {
  if (!todoLists[hit.listId]) await loadList(hit.listId);
  let task = todoLists[hit.listId]?.[hit.index];
  if (!task || task.text !== hit.text) {
    await runSearch(query.value);
    const refreshed = hits.value.find(
      (candidate) => candidate.listId === hit.listId && candidate.text === hit.text
    );
    if (!refreshed) return;
    if (!todoLists[refreshed.listId]) await loadList(refreshed.listId);
    task = todoLists[refreshed.listId]?.[refreshed.index];
    if (!task || task.text !== refreshed.text) return;
    hit = refreshed;
  }
  selectedTodo.value = { toDo: task, index: hit.index };
  modalOpen.todo = true;
  modalOpen.search = false;
}
</script>

<template>
  <BaseModal
    :open="modalOpen.search"
    :title="$t('ui.search')"
    width="34rem"
    @update:open="modalOpen.search = $event"
  >
    <div class="flex flex-col gap-2 px-4 py-3" @keydown="onKeydown">
      <input
        ref="inputEl"
        v-model="query"
        type="search"
        class="w-full rounded border border-border bg-transparent px-3 py-2 text-sm outline-none focus:border-black dark:border-border-dark dark:focus:border-white/60"
        :placeholder="$t('ui.searchPlaceholder')"
        autocomplete="off"
        spellcheck="false"
      />
      <p v-if="showHint" class="px-1 text-xs opacity-60">{{ $t("ui.searchHint") }}</p>
      <p v-else-if="showEmpty" class="px-1 text-xs opacity-60">{{ $t("ui.noResults") }}</p>
      <ul v-else-if="hits.length" class="m-0 max-h-80 list-none overflow-auto p-0">
        <li
          v-for="(hit, index) in hits"
          :key="`${hit.listId}:${hit.index}:${hit.text}`"
          data-search-hit
          class="cursor-pointer rounded px-3 py-2 text-sm"
          :class="
            index === active
              ? 'bg-black/5 dark:bg-white/10'
              : 'hover:bg-black/5 dark:hover:bg-white/10'
          "
          @mouseenter="active = index"
          @click="openHit(hit)"
        >
          <div class="flex min-w-0 items-start justify-between gap-3">
            <span class="min-w-0 truncate" :class="hit.checked ? 'line-through opacity-60' : ''">
              {{ hit.text }}
            </span>
            <span class="shrink-0 text-xs opacity-50">{{ listLabel(hit.listId) }}</span>
          </div>
        </li>
      </ul>
    </div>
  </BaseModal>
</template>
