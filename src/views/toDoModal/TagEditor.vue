<script setup lang="ts">
import { ref } from "vue";
import { PhX } from "@phosphor-icons/vue";
import { MAX_TAG_LENGTH, addTag, removeTag } from "../../lib/tags";

const props = defineProps<{ tags: string[] }>();
const emit = defineEmits<{ change: [tags: string[]] }>();
const draft = ref("");

function onEnter() {
  const raw = draft.value;
  draft.value = "";
  const next = addTag(props.tags, raw);
  // `addTag` returns its input when the tag is a duplicate; emitting that would
  // look like a change and detach a recurring instance from its series.
  if (next === props.tags) return;
  emit("change", next);
}

function onRemove(tag: string) {
  emit("change", removeTag(props.tags, tag));
}
</script>

<template>
  <div class="mt-3">
    <div class="flex flex-wrap items-center gap-1.5">
      <span
        v-for="tag in tags"
        :key="tag"
        data-tag-edit-chip
        class="inline-flex items-center gap-1 rounded bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10"
      >
        {{ tag }}
        <button
          type="button"
          class="rounded p-0.5 opacity-60 hover:opacity-100"
          :aria-label="$t('tags.removeTag')"
          @click="onRemove(tag)"
        >
          <PhX :size="10" />
        </button>
      </span>
      <input
        v-model="draft"
        type="text"
        class="min-w-[6rem] flex-1 border-none bg-transparent py-0.5 text-sm outline-none"
        :placeholder="$t('tags.addTag')"
        :maxlength="MAX_TAG_LENGTH + 1"
        @keyup.enter="onEnter"
      />
    </div>
  </div>
</template>
