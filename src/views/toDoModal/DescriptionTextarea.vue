<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { PhMarkdownLogo } from "@phosphor-icons/vue";
import { createMarkdown } from "../../lib/markdown";

const props = defineProps<{ desc: string }>();
const emit = defineEmits<{ "updated-description": [desc: string] }>();
const editing = ref(false);
const value = ref("");
const textarea = ref<HTMLTextAreaElement | null>(null);
const md = createMarkdown();

watch(
  () => props.desc,
  (desc) => (value.value = desc),
  { immediate: true }
);

const rendered = computed(() => md.render(value.value));
const empty = computed(() => value.value.replace(/^\s*$(?:\r\n?|\n)/gm, "") === "");

async function edit() {
  editing.value = true;
  await nextTick();
  resize();
  textarea.value?.focus();
  textarea.value?.setSelectionRange(0, 0);
  textarea.value!.scrollTop = 0;
}

function resize() {
  if (!textarea.value) return;
  textarea.value.style.height = "18px";
  textarea.value.style.height = `${textarea.value.scrollHeight}px`;
}

function openMarkdownHelp() {
  window.open("https://commonmark.org/help/", "_blank", "noopener,noreferrer");
}

function done() {
  editing.value = false;
  emit("updated-description", value.value);
}
</script>

<template>
  <div class="relative mt-1">
    <div v-if="!editing && !empty" class="todo-description mt-2 rounded px-1 py-1 text-sm" @dblclick="edit" v-html="rendered" />
    <div v-else-if="!editing" class="mt-2 cursor-text px-1 py-1 text-sm text-gray-400" @dblclick="edit">
      {{ $t("todoDetails.notes") }}
    </div>
    <template v-else>
      <textarea
        ref="textarea"
        v-model="value"
        class="min-h-[150px] w-full resize-none rounded border-2 border-black bg-transparent px-2 py-1 text-sm leading-5 outline-none dark:border-white/60"
        :placeholder="$t('todoDetails.notes')"
        @input="resize"
        @blur="done"
      />
      <button
        type="button"
        class="absolute bottom-2 right-2 opacity-40 hover:opacity-100"
        :title="$t('todoDetails.markdown')"
        @mousedown.prevent="openMarkdownHelp"
      >
        <PhMarkdownLogo :size="18" />
      </button>
    </template>
  </div>
</template>
