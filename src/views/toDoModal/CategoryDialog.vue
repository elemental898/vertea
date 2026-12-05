<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { PhCheck } from "@phosphor-icons/vue";
import BaseModal from "../../components/BaseModal.vue";
import { CATEGORY_COLORS, categories, createCategory, saveCategories, updateCategory } from "../../stores/categories";
import type { Category } from "../../types";

const props = defineProps<{ open: boolean; category: Category | null }>();
const emit = defineEmits<{ "update:open": [value: boolean]; created: [id: string] }>();

const name = ref("");
const emoji = ref("");
const color = ref(CATEGORY_COLORS[0]);
const duplicate = ref(false);

const editing = computed(() => props.category !== null);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    name.value = props.category?.name ?? "";
    emoji.value = props.category?.emoji ?? "";
    color.value = props.category?.color ?? CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length];
    duplicate.value = false;
  },
  { immediate: true }
);

function conflict(): boolean {
  const needle = name.value.trim().toLowerCase();
  return categories.some(
    (item) => item.id !== props.category?.id && item.name.toLowerCase() === needle
  );
}

async function save() {
  const clean = name.value.trim();
  if (!clean || conflict()) {
    duplicate.value = clean.length > 0;
    return;
  }
  if (props.category) {
    updateCategory(props.category.id, { name: clean, emoji: emoji.value.trim(), color: color.value });
  } else {
    const created = await createCategory(clean);
    if (!created) {
      duplicate.value = true;
      return;
    }
    updateCategory(created.id, { emoji: emoji.value.trim(), color: color.value });
    emit("created", created.id);
  }
  await saveCategories();
  emit("update:open", false);
}
</script>

<template>
  <BaseModal
    :open="open"
    :title="editing ? $t('categories.editCategory') : $t('categories.newCategoryTitle')"
    width="26rem"
    @update:open="emit('update:open', $event)"
  >
    <form class="space-y-4 px-4 py-4 text-sm" @submit.prevent="save">
      <label class="block">
        <span class="text-xs font-medium text-gray-500">{{ $t('categories.nameLabel') }}</span>
        <input
          v-model="name"
          type="text"
          maxlength="32"
          autofocus
          :placeholder="$t('categories.namePlaceholder')"
          class="mt-1 w-full rounded border border-border bg-transparent px-2 py-1 dark:border-border-dark"
          :class="duplicate ? 'border-red-500 dark:border-red-500' : ''"
        />
        <span v-if="duplicate" class="mt-1 block text-xs text-red-600">{{ $t('categories.duplicateCategory') }}</span>
      </label>

      <label class="block">
        <span class="text-xs font-medium text-gray-500">{{ $t('categories.emojiLabel') }}</span>
        <input
          v-model="emoji"
          type="text"
          maxlength="8"
          :placeholder="$t('categories.emojiPlaceholder')"
          class="mt-1 w-20 rounded border border-border bg-transparent px-2 py-1 text-center dark:border-border-dark"
        />
      </label>

      <div>
        <span class="text-xs font-medium text-gray-500">{{ $t('categories.colorLabel') }}</span>
        <div class="mt-1 flex flex-wrap items-center gap-2">
          <button
            v-for="swatch in CATEGORY_COLORS"
            :key="swatch"
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-full border border-black/10 dark:border-white/20"
            :style="{ background: swatch }"
            :aria-label="swatch"
            @click="color = swatch"
          >
            <PhCheck v-if="color === swatch" :size="14" class="text-white" />
          </button>
          <input v-model="color" type="color" class="h-7 w-9 rounded border border-border bg-transparent dark:border-border-dark" />
        </div>
      </div>

      <div class="flex items-center gap-2 pt-1">
        <span
          class="inline-flex items-center gap-1 rounded bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10"
          :style="{ color }"
        >{{ [emoji, name || $t('categories.namePlaceholder')].filter(Boolean).join(' ') }}</span>
      </div>
    </form>

    <template #footer>
      <div class="flex justify-end gap-2">
        <button type="button" class="rounded border border-border px-3 py-1 dark:border-border-dark" @click="emit('update:open', false)">
          {{ $t('ui.cancel') }}
        </button>
        <button type="button" class="rounded bg-accent px-3 py-1 text-white" @click="save">
          {{ editing ? $t('ui.save') : $t('categories.create') }}
        </button>
      </div>
    </template>
  </BaseModal>
</template>
