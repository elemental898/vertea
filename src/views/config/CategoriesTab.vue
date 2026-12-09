<script setup lang="ts">
import { ref } from "vue";
import { PhPencilSimple, PhTrash } from "@phosphor-icons/vue";
import ConfirmModal from "../../components/ConfirmModal.vue";
import { categories, removeCategory } from "../../stores/categories";
import CategoryDialog from "../toDoModal/CategoryDialog.vue";
import type { Category } from "../../types";

const dialogOpen = ref(false);
const editing = ref<Category | null>(null);
const removing = ref<Category | null>(null);

function open(category: Category | null) {
  editing.value = category;
  dialogOpen.value = true;
}

async function drop() {
  const category = removing.value;
  if (!category) return;
  removing.value = null;
  await removeCategory(category.id);
}
</script>

<template>
  <div>
    <div class="flex items-center py-2">
      <p v-if="!categories.length" class="m-0 text-gray-500">{{ $t("categories.empty") }}</p>
      <button type="button" class="ml-auto rounded border border-border px-3 py-1 dark:border-border-dark" @click="open(null)">
        {{ $t("categories.addCategory") }}
      </button>
    </div>

    <ul class="m-0 list-none p-0">
      <li v-for="category in categories" :key="category.id" class="flex items-center gap-2 border-b border-border py-1.5 dark:border-border-dark">
        <span class="h-4 w-4 shrink-0 rounded-full border border-black/10 dark:border-white/20" :style="{ background: category.color }" />
        <span class="min-w-0 flex-1 truncate">{{ [category.emoji, category.name].filter(Boolean).join(" ") }}</span>
        <button
          type="button"
          class="rounded p-1 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
          :aria-label="`${$t('categories.edit')}: ${category.name}`"
          @click="open(category)"
        >
          <PhPencilSimple :size="14" />
        </button>
        <button
          type="button"
          class="rounded p-1 text-gray-500 hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
          :aria-label="`${$t('categories.remove')}: ${category.name}`"
          @click="removing = category"
        >
          <PhTrash :size="14" />
        </button>
      </li>
    </ul>

    <CategoryDialog v-model:open="dialogOpen" :category="editing" />

    <ConfirmModal
      :open="removing !== null"
      :title="$t('categories.remove')"
      :text="$t('categories.removeConfirm', [removing?.name ?? ''])"
      :ok-text="$t('ui.remove')"
      @update:open="removing = $event ? removing : null"
      @ok="drop"
    />
  </div>
</template>
