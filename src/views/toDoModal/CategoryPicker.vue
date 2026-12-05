<script setup lang="ts">
import { nextTick, ref } from "vue";
import { PhPlus } from "@phosphor-icons/vue";
import { categories, categoryById, createCategory } from "../../stores/categories";

const props = defineProps<{ category: string | null }>();
const emit = defineEmits<{ change: [category: string | null] }>();

const adding = ref(false);
const draft = ref("");
const duplicate = ref(false);
const draftInput = ref<HTMLInputElement | null>(null);

function pick(value: string) {
  if (value !== "__new") {
    emit("change", value === "" ? null : value);
    return;
  }
  duplicate.value = false;
  draft.value = "";
  adding.value = true;
  void nextTick(() => draftInput.value?.focus());
}

async function commit() {
  const category = await createCategory(draft.value);
  if (!category) {
    // An empty or duplicate name stays in the input so the user can fix it.
    duplicate.value = draft.value.trim().length > 0;
    draftInput.value?.focus();
    return;
  }
  adding.value = false;
  duplicate.value = false;
  emit("change", category.id);
}

function cancel() {
  adding.value = false;
  duplicate.value = false;
}
</script>

<template>
  <span class="flex items-center gap-1 text-sm">
    <select
      :aria-label="$t('categories.category')"
      class="max-w-40 rounded border border-border bg-transparent px-2 py-1 text-sm dark:border-border-dark"
      :value="props.category ?? ''"
      @change="pick(($event.target as HTMLSelectElement).value)"
    >
      <option value="">{{ $t("categories.noCategory") }}</option>
      <option v-for="item in categories" :key="item.id" :value="item.id">
        {{ [item.emoji, item.name].filter(Boolean).join(" ") }}
      </option>
      <option value="__new">{{ $t("categories.newCategory") }}</option>
    </select>
    <input
      v-if="adding"
      ref="draftInput"
      v-model="draft"
      type="text"
      maxlength="32"
      :placeholder="$t('categories.newCategoryPlaceholder')"
      class="w-32 rounded border border-border bg-transparent px-2 py-1 text-sm dark:border-border-dark"
      :title="duplicate ? $t('categories.duplicateCategory') : ''"
      @keyup.enter="commit"
      @keyup.escape="cancel"
      @blur="commit"
    />
    <PhPlus v-else :size="14" class="hidden" />
  </span>
</template>
