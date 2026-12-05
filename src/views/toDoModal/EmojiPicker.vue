<script setup lang="ts">
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger
} from "reka-ui";
import { EMOJI_GROUPS } from "../../lib/emoji";

defineProps<{ emoji: string }>();
const emit = defineEmits<{ change: [emoji: string] }>();
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <PopoverRoot>
      <PopoverTrigger as-child>
        <button
          type="button"
          class="h-7 w-9 rounded border border-border bg-transparent text-base leading-none dark:border-border-dark"
          :title="$t('categories.emojiPicker')"
        >
          {{ emoji || "＋" }}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          :side-offset="6"
          align="start"
          :collision-padding="12"
          class="z-[70] w-60 rounded-lg border border-border bg-white p-1.5 shadow-xl outline-none dark:border-border-dark dark:bg-panel-dark"
        >
          <div class="max-h-64 overflow-y-auto pr-0.5">
            <div v-for="(group, groupIndex) in EMOJI_GROUPS" :key="group.key" class="mb-1 last:mb-0">
              <p class="m-0 px-1 pb-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-400">
                {{ $t(`emojiGroups.${group.key}`) }}
              </p>
              <div class="flex flex-wrap">
                <button
                  v-for="option in group.emojis"
                  :key="option"
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded text-sm hover:bg-black/5 dark:hover:bg-white/10"
                  :class="emoji === option ? 'bg-black/10 dark:bg-white/15' : ''"
                  :aria-label="option"
                  @click="emit('change', option)"
                >
                  {{ option }}
                </button>
              </div>
              <div v-if="groupIndex !== EMOJI_GROUPS.length - 1" class="my-1 h-px bg-border dark:bg-border-dark" />
            </div>
          </div>
          <button
            v-if="emoji"
            type="button"
            class="mt-1 w-full rounded px-1 py-1 text-xs text-gray-500 hover:bg-black/5 dark:hover:bg-white/10"
            @click="emit('change', '')"
          >
            {{ $t("categories.emojiNone") }}
          </button>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </div>
</template>
