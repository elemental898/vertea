<script setup lang="ts">
import { ref } from "vue";
import { categories } from "../../stores/categories";
import CategoryDialog from "./CategoryDialog.vue";

const props = defineProps<{ category: string | null }>();
const emit = defineEmits<{ change: [category: string | null] }>();

const dialogOpen = ref(false);

function pick(value: string) {
  if (value === "__new") {
    dialogOpen.value = true;
    return;
  }
  emit("change", value === "" ? null : value);
}

/** A category built in the dialog is chosen straight away. */
function created(id: string) {
  emit("change", id);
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
    <CategoryDialog v-model:open="dialogOpen" :category="null" @created="created" />
  </span>
</template>
