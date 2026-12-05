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
        class="z-[70] w-64 rounded-lg border border-border bg-white p-2 shadow-xl outline-none dark:border-border-dark dark:bg-panel-dark"
      >
        <div v-for="(group, groupIndex) in EMOJI_GROUPS" :key="group.key" class="mb-1 last:mb-0">
          <p class="m-0 px-1 pb-0.5 text-[11px] font-medium uppercase text-gray-400">
            {{ $t(`emojiGroups.${group.key}`) }}
          </p>
          <div class="flex flex-wrap">
            <button
              v-for="option in group.emojis"
              :key="option"
              type="button"
              class="flex h-7 w-7 items-center justify-center rounded text-base hover:bg-black/5 dark:hover:bg-white/10"
              :class="emoji === option ? 'bg-black/10 dark:bg-white/15' : ''"
              :aria-label="option"
              @click="emit('change', option)"
            >
              {{ option }}
            </button>
          </div>
          <div v-if="groupIndex !== EMOJI_GROUPS.length - 1" class="my-1 h-px bg-border dark:bg-border-dark" />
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
    <span v-if="emoji" class="text-base leading-none">{{ emoji }}</span>
  </div>
</template>
