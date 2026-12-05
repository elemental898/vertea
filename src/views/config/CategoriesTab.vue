<script setup lang="ts">
import { ref } from "vue";
import { PhTrash } from "@phosphor-icons/vue";
import { CATEGORY_COLORS, categories, createCategory, removeCategory, saveCategories, updateCategory } from "../../stores/categories";
import type { Category } from "../../types";

const draft = ref("");
const duplicate = ref(false);
const input = ref<HTMLInputElement | null>(null);

async function add() {
  const category = await createCategory(draft.value);
  duplicate.value = category === null && draft.value.trim().length > 0;
  if (category) draft.value = "";
  input.value?.focus();
}

function rename(category: Category, name: string) {
  updateCategory(category.id, { name });
}

function setEmoji(category: Category, emoji: string) {
  // One emoji, no space: the chip joins it with the name.
  updateCategory(category.id, { emoji: emoji.trim().slice(0, 2) });
}

function cycleColor(category: Category) {
  const index = CATEGORY_COLORS.indexOf(category.color);
  updateCategory(category.id, { color: CATEGORY_COLORS[(index + 1) % CATEGORY_COLORS.length] });
}

async function persist() {
  await saveCategories();
}

async function drop(id: string) {
  await removeCategory(id);
}
</script>

<template>
  <div>
    <div class="flex items-center gap-2 py-2">
      <input
        ref="input"
        v-model="draft"
        type="text"
        maxlength="32"
        :placeholder="$t('categories.namePlaceholder')"
        class="min-w-0 flex-1 rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark"
        :title="duplicate ? $t('categories.duplicateCategory') : ''"
        @keyup.enter="add"
      />
      <button type="button" class="rounded border border-border px-3 py-1 dark:border-border-dark" @click="add">
        {{ $t("categories.addCategory") }}
      </button>
    </div>

    <p v-if="!categories.length" class="py-3 text-gray-500">{{ $t("categories.empty") }}</p>

    <ul class="m-0 list-none p-0">
      <li v-for="category in categories" :key="category.id" class="flex items-center gap-2 py-1.5">
        <button
          type="button"
          class="h-4 w-4 shrink-0 rounded-full border border-black/10 dark:border-white/20"
          :style="{ background: category.color }"
          :title="$t('categories.category')"
          @click="cycleColor(category)"
        />
        <input
          :value="category.emoji"
          type="text"
          maxlength="2"
          :placeholder="$t('categories.emojiPlaceholder')"
          class="w-12 rounded border border-border bg-transparent px-1 py-0.5 text-center dark:border-border-dark"
          @input="setEmoji(category, ($event.target as HTMLInputElement).value)"
          @blur="persist"
        />
        <input
          :value="category.name"
          type="text"
          maxlength="32"
          class="min-w-0 flex-1 rounded border border-border bg-transparent px-2 py-0.5 dark:border-border-dark"
          @input="rename(category, ($event.target as HTMLInputElement).value)"
          @blur="persist"
        />
        <button
          type="button"
          class="rounded p-1 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
          :aria-label="`${$t('categories.remove')}: ${category.name}`"
          @click="drop(category.id)"
        >
          <PhTrash :size="14" />
        </button>
      </li>
    </ul>
  </div>
</template>
