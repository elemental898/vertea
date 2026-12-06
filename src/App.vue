<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { PhCaretDown, PhCaretLeft, PhCaretRight, PhCaretUp, PhPlus } from "@phosphor-icons/vue";
import SideBar from "./components/SideBar.vue";
import TodoList from "./components/TodoList.vue";
import { loadCategories } from "./stores/categories";
import SplashScreen from "./components/SplashScreen.vue";
import ToastHost from "./components/ToastHost.vue";
import ActiveTodo from "./components/ActiveTodo.vue";
import DragPreview from "./components/DragPreview.vue";
import ConfirmModal from "./components/ConfirmModal.vue";
import ImportingModal from "./components/ImportingModal.vue";
import ConfigModal from "./views/ConfigModal.vue";
import AboutModal from "./views/AboutModal.vue";
import TipsModal from "./views/TipsModal.vue";
import WelcomeModal from "./views/WelcomeModal.vue";
import ToDoModal from "./views/ToDoModal.vue";
import RecurringEventsModal from "./views/RecurringEventsModal.vue";
import DonateModal from "./views/DonateModal.vue";
import SearchPalette from "./components/SearchPalette.vue";
import { config, loadConfig, updateConfig } from "./stores/config";
import { editingCustomListId, listToClear, modalOpen, listToRemove, importing } from "./stores/ui";
import {
  addCustomList,
  customLists,
  loadCustomLists,
  loadList,
  moveUndoneItems,
  removeCustomList,
  saveCustomLists,
  saveList,
  selectedDates,
  todoLists
} from "./stores/todoLists";
import { loadAllRepeatingEvents } from "./stores/repeating";
import { addDays, msUntilTomorrow, todayId } from "./lib/date";
import { pendingNotificationText, playNotificationSound, refreshDayNotifications, rescheduleReminders } from "./lib/notifications";
import { initSync, pull, sync } from "./stores/sync";
import { focus, restoreTimer, runningTask } from "./stores/timer";
import { applyTrayIcon, syncTrayMenu } from "./lib/tray";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
const selectedDate = ref(todayId());
const calendarHeight = ref("calc(50% - 50px)");
const weekContainer = ref<HTMLElement | null>(null);
const customContainer = ref<HTMLElement | null>(null);
const mountedLists = ref(new Set<string>());
const initialLoadDone = ref(false);
const ready = ref(false);
const splash = ref<InstanceType<typeof SplashScreen> | null>(null);
let dayTimer: ReturnType<typeof setTimeout> | null = null;
let resizing = false;

function onGlobalKeydown(event: KeyboardEvent) {
  if (!config.experimentalSearch) return;
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
  if (modalOpen.todo || modalOpen.config || modalOpen.welcome) return;
  event.preventDefault();
  modalOpen.search = true;
}

const dates = computed(() => {
  const selected = /^\d{8}$/.test(selectedDate.value) ? selectedDate.value : todayId();
  const list = [addDays(selected, -1), selected];
  for (let i = 1; i < config.columns; i++) list.push(addDays(selected, i));
  if (config.startCalendarYesterday) list.unshift(addDays(selected, -2));
  else list.push(addDays(selected, config.columns));
  selectedDates.value = list;
  return list;
});

const showCalendar = computed(() => config.calendar);
const showCustomList = computed(() => config.customList);
const bothVisible = computed(() => showCalendar.value && showCustomList.value);
const position = computed(() => Number(config.mainDividerPosition ?? 1));
const calendarStyle = computed(() => {
  if (!bothVisible.value) return {};
  if (position.value === 0) return { height: "100%" };
  if (position.value === 2) return { height: "0px", overflow: "hidden" };
  return { height: calendarHeight.value };
});

onMounted(async () => {
  await loadConfig();
  calendarHeight.value = config.calendarHeight;
  await Promise.all([loadCustomLists(), loadCategories(), loadAllRepeatingEvents()]);
  ready.value = true;
  scheduleDayReset();
  window.addEventListener("resize", resetWeekScroll);
  window.addEventListener("keydown", onGlobalKeydown);
  await nextTick();
  resetWeekScroll();
  splash.value?.hide();
  if (config.firstTimeOpen) modalOpen.welcome = true;
  await applyTrayIcon(!!config.darkTrayIcon);
  await syncTrayMenu(t("ui.open"), t("ui.quit"));
  // Sync and reminders come up after the first paint: neither may delay the UI,
  // and a slow network must not look like a hang.
  void initSync(config).then(async () => {
    if (sync.enabled && sync.configured) {
      const outcome = await pull();
      // A pull that replaced local data means every store is stale; a reload is
      // the one refresh path that cannot miss a list or a setting.
      if (outcome === "pulled") window.location.reload();
    }
  });
  restoreTimer();
  rescheduleReminders();
});

onUnmounted(() => {
  window.removeEventListener("resize", resetWeekScroll);
  window.removeEventListener("keydown", onGlobalKeydown);
  if (dayTimer) clearTimeout(dayTimer);
});

async function onListMounted(id: string) {
  mountedLists.value.add(id);
  const expected = dates.value.length + customLists.length;
  if (!initialLoadDone.value && mountedLists.value.size >= expected) {
    initialLoadDone.value = true;
    await afterInitialLoad();
  }
}

async function afterInitialLoad() {
  // Every day and custom list is loaded by now, so a timer left running before
  // the reload can be re-attached to its task.
  restoreTimer();
  if (config.moveOldTasks) await moveOldTasks();
  refreshDayNotifications(todayId());
  updateConfig("lastDayOpened", todayId());
  if (config.notificationOnStartup && !config.firstTimeOpen) {
    const yesterday = todoLists[addDays(todayId(), -1)];
    const today = todoLists[todayId()];
    window.setTimeout(() => {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification("Vertea", { body: pendingNotificationText(yesterday, today, t), icon: "/favicon.ico" });
        playNotificationSound(config.notificationSound);
      }
    }, 2000);
  }
}

async function moveOldTasks() {
  const last = String(config.lastDayOpened ?? "").replaceAll("-", "");
  let daysBefore = last.length === 8 ? Math.round((Date.parse(`${todayId().slice(0, 4)}-${todayId().slice(4, 6)}-${todayId().slice(6, 8)}`) - Date.parse(`${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6, 8)}`)) / 86400000) : 7;
  if (!Number.isFinite(daysBefore) || daysBefore <= 0) daysBefore = 7;
  daysBefore = Math.min(daysBefore, 60);
  const today = todayId();
  for (let i = 1; i <= daysBefore; i++) {
    const listId = addDays(today, -i);
    if (!todoLists[listId]) await loadList(listId);
    if (!todoLists[today]) await loadList(today);
    if (moveUndoneItems(listId, today) > 0) {
      await saveList(listId);
      await saveList(today);
    }
  }
}

function scheduleDayReset() {
  dayTimer = setTimeout(() => {
    refreshDayNotifications(todayId());
    scheduleDayReset();
  }, msUntilTomorrow());
}

function moveWeek(days: number) {
  selectedDate.value = addDays(selectedDate.value, days);
}

function scrollWeek(direction: -1 | 1) {
  const width = (weekContainer.value?.clientWidth ?? 0) / Math.max(config.columns, 1);
  weekContainer.value?.scrollBy({ left: direction * width, behavior: "smooth" });
}
function scrollCustom(direction: -1 | 1) {
  const width = (customContainer.value?.clientWidth ?? 0) / Math.max(config.customColumns, 1);
  customContainer.value?.scrollBy({ left: direction * width, behavior: "smooth" });
}
function resetWeekScroll() {
  if (weekContainer.value) weekContainer.value.scrollLeft = (weekContainer.value.clientWidth ?? 0) / Math.max(config.columns, 1);
}

function startResize(event: MouseEvent) {
  if (!bothVisible.value || position.value !== 1) return;
  resizing = true;
  const onMove = (move: MouseEvent) => {
    if (!resizing) return;
    calendarHeight.value = `${Math.max(80, move.clientY - 60)}px`;
  };
  const onUp = () => {
    resizing = false;
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onUp);
    updateConfig("calendarHeight", calendarHeight.value);
  };
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
  event.preventDefault();
}

function setDivider(positionValue: number) {
  updateConfig("mainDividerPosition", positionValue);
  if (positionValue === 1 && !calendarHeight.value) calendarHeight.value = "calc(50% - 50px)";
}

function changeDate(id: string) {
  if (!/^\d{8}$/.test(id)) return;
  selectedDate.value = id;
}

async function clearList() {
  if (!listToClear.value) return;
  todoLists[listToClear.value] = [];
  await saveList(listToClear.value);
  refreshDayNotifications(listToClear.value);
  listToClear.value = null;
}

async function removeList() {
  if (!listToRemove.value) return;
  await removeCustomList(listToRemove.value.id);
  listToRemove.value = null;
}

async function newCustomList() {
  const id = `${todayId()}T${String(Date.now()).slice(-7)}`;
  await addCustomList(id, "");
  editingCustomListId.value = id;
  await saveCustomLists();
}

</script>

<template>
  <div id="app-container" class="flex h-full flex-col bg-white dark:bg-surface-dark">
    <SplashScreen ref="splash" />
    <div v-if="ready" class="flex min-h-0 flex-1">
      <SideBar :selected="selectedDate" @change-date="changeDate" />

      <main class="flex min-w-0 flex-1 flex-col pb-2">
        <!-- week calendar -->
        <section
          v-show="showCalendar"
          class="flex min-h-0 flex-col overflow-hidden"
          :style="calendarStyle"
        >
          <div class="flex min-h-0 flex-1 items-stretch">
            <button type="button" class="my-auto px-1 text-2xl text-gray-500 hover:rounded hover:bg-black/5 dark:hover:bg-white/10" @click="scrollWeek(-1)">
              <PhCaretLeft />
            </button>
            <div ref="weekContainer" class="flex min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
              <TodoList
                v-for="date in dates"
                :key="date"
                :id="date"
                @mounted="onListMounted"
              />
            </div>
            <button type="button" class="my-auto px-1 text-2xl text-gray-500 hover:rounded hover:bg-black/5 dark:hover:bg-white/10" @click="scrollWeek(1)">
              <PhCaretRight />
            </button>
          </div>
        </section>

        <!-- divider -->
        <div
          v-if="bothVisible"
          class="group relative z-10 mx-10 flex h-3 cursor-row-resize flex-col justify-center"
          @mousedown="startResize"
          @dblclick="updateConfig('calendarHeight', 'calc(50% - 50px)')"
        >
          <div class="h-px w-full bg-black/10 transition-colors duration-200 group-hover:bg-black/25 dark:bg-white/10 dark:group-hover:bg-white/25" />
          <div class="absolute right-16 top-1/2 flex -translate-y-1/2 gap-0.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <button type="button" class="rounded p-0.5 text-gray-400 hover:bg-black/5 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white" @mousedown.stop @click="setDivider(1)">
              <PhCaretUp :size="10" />
            </button>
            <button type="button" class="rounded p-0.5 text-gray-400 hover:bg-black/5 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white" @mousedown.stop @click="setDivider(2)">
              <PhCaretUp :size="10" />
            </button>
            <button type="button" class="rounded p-0.5 text-gray-400 hover:bg-black/5 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white" @mousedown.stop @click="setDivider(0)">
              <PhCaretDown :size="10" />
            </button>
          </div>
        </div>

        <!-- custom lists -->
        <section
          v-show="showCustomList"
          class="flex min-h-0 flex-1 flex-col overflow-hidden"
          :class="bothVisible ? 'pt-1' : ''"
        >
          <div class="flex min-h-0 flex-1 items-stretch">
            <button
              type="button"
              class="my-auto px-1 text-2xl text-gray-500 hover:rounded hover:bg-black/5 dark:hover:bg-white/10"
              :class="customLists.length > config.customColumns ? '' : 'invisible'"
              @click="scrollCustom(-1)"
            >
              <PhCaretLeft />
            </button>
            <div ref="customContainer" class="group/custom flex min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
              <TransitionGroup name="custom-list" tag="div" class="flex min-w-0 flex-1">
                <TodoList
                  v-for="(list, index) in customLists"
                  :key="list.id"
                  :id="list.id"
                  :index="index"
                  custom
                  @mounted="onListMounted"
                />
              </TransitionGroup>
              <button
                type="button"
                class="my-2 ml-1 flex w-10 shrink-0 items-center justify-center rounded-lg text-gray-400 opacity-0 transition-all duration-200 hover:bg-black/5 hover:text-gray-700 focus-visible:opacity-100 group-hover/custom:opacity-100 dark:hover:bg-white/10 dark:hover:text-white"
                :title="$t('ui.newCustomList')"
                @click="newCustomList"
              >
                <PhPlus :size="18" />
              </button>
            </div>
            <button
              type="button"
              class="my-auto px-1 text-2xl text-gray-500 hover:rounded hover:bg-black/5 dark:hover:bg-white/10"
              :class="customLists.length > config.customColumns ? '' : 'invisible'"
              @click="scrollCustom(1)"
            >
              <PhCaretRight />
            </button>
          </div>
        </section>

        <div v-if="!showCalendar && !showCustomList" class="m-auto">
          <img src="/img/logo-color.png" alt="Vertea" class="w-56 dark:hidden" />
          <img src="/img/logo-white.png" alt="Vertea" class="hidden w-56 dark:block" />
        </div>
      </main>
    </div>

    <!-- Focus mode: everything but the running task goes quiet. The overlay sits
         under the modal layer, so dialogs still read clearly. -->
    <div
      v-if="runningTask && focus.taskId !== null"
      data-focus-overlay
      class="pointer-events-none fixed inset-0 z-20 bg-white/45 backdrop-saturate-50 dark:bg-black/45"
    />
    <ActiveTodo />
    <DragPreview />
    <ToastHost />
    <ConfigModal />
    <AboutModal />
    <TipsModal />
    <WelcomeModal />
    <ToDoModal />
    <RecurringEventsModal />
    <SearchPalette v-if="config.experimentalSearch" />
    <DonateModal />
    <ImportingModal :open="importing !== null" :text="importing ? $t(importing) : ''" @update:open="importing = null" />

    <ConfirmModal
      :open="listToClear !== null"
      :title="$t('ui.clearList')"
      :text="$t('ui.clearListConfirm')"
      :ok-text="$t('ui.clear')"
      @update:open="listToClear = $event ? listToClear : null"
      @ok="clearList"
    />
    <ConfirmModal
      :open="listToRemove !== null"
      :title="$t('ui.rmList')"
      :text="`${$t('ui.rmListConfirm')} ${listToRemove?.name ?? ''}?`"
      :ok-text="$t('ui.remove')"
      @update:open="listToRemove = $event ? listToRemove : null"
      @ok="removeList"
    />
  </div>
</template>
