<script setup lang="ts">
import { PhCoffee, PhShareNetwork, PhStar } from "@phosphor-icons/vue";
import BaseModal from "../components/BaseModal.vue";
import { modalOpen } from "../stores/ui";

function open(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}
const shareText = encodeURIComponent("Vertea — a free, open-source weekly planner focused on privacy: https://github.com/elemental898/vertea");
</script>

<template>
  <BaseModal :open="modalOpen.donate" :title="$t('donate.supportUs')" width="25rem" @update:open="modalOpen.donate = $event">
    <div class="flex flex-col gap-2 px-4 py-3 text-sm">
      <p class="m-0 text-justify leading-6 opacity-80">{{ $t("donate.supportMessage1") }}</p>
      <button type="button" class="flex items-center gap-3 rounded px-2 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5" @click="open('https://ko-fi.com/elemental898')">
        <PhCoffee :size="20" class="text-[#ff5e5b]" /> {{ $t("donate.koFi") }}
      </button>
      <button type="button" class="flex items-center gap-3 rounded px-2 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5" @click="open('https://github.com/elemental898/vertea')">
        <PhStar :size="20" class="text-yellow-500" /> Star Vertea on GitHub
      </button>
      <button type="button" class="flex items-center gap-3 rounded px-2 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5" @click="open(`https://twitter.com/intent/tweet?text=${shareText}`)">
        <PhShareNetwork :size="20" class="text-sky-500" /> {{ $t("donate.shareWithFriends") }} (Twitter)
      </button>
      <button type="button" class="flex items-center gap-3 rounded px-2 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5" @click="open('https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fgithub.com%2Felemental898%2Fvertea')">
        <PhShareNetwork :size="20" class="text-blue-600" /> {{ $t("donate.shareWithFriends") }} (Facebook)
      </button>
      <button type="button" class="flex items-center gap-3 rounded px-2 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5" @click="open('https://alternativeto.net/software/vertea/about/')">
        <PhStar :size="20" class="text-yellow-500" /> {{ $t("donate.rate") }}
      </button>
    </div>
  </BaseModal>
</template>
