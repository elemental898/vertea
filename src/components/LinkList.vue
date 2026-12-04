<script setup lang="ts">
export interface LinkItem {
  name: string;
  icon?: string;
  img?: string;
  color?: string;
  linktype: "external" | "email" | "tagId" | "action";
  link: string;
  action?: () => void;
}

defineProps<{ items: LinkItem[] }>();

function open(item: LinkItem) {
  if (item.linktype === "action") return item.action?.();
  if (item.linktype === "tagId") return document.getElementById(item.link)?.click();
  if (item.linktype === "email") return window.open(item.link);
  window.open(item.link, "_blank", "noopener,noreferrer");
}
</script>

<template>
  <ul class="m-0 list-none p-0">
    <li v-for="item in items" :key="item.name">
      <button
        type="button"
        class="flex w-full items-center gap-3 rounded px-3 py-2 text-left text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/5"
        @click="open(item)"
      >
        <img v-if="item.img" :src="item.img" height="20" alt="" />
        <span v-else-if="item.icon" :style="{ color: item.color, fontSize: '18px' }">{{ item.icon }}</span>
        <span>{{ item.name }}</span>
      </button>
    </li>
  </ul>
</template>
