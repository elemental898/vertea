/**
 * Pointer-based drag engine for live reordering of tasks and custom lists.
 *
 * `beginTaskDrag`/`beginListDrag` arm a session on pointerdown. After a short
 * hold (or a small move) the entry lifts out of its list, so the rows below it
 * move up into the freed space. As the pointer moves, an empty "free field"
 * gap is spliced between rows at the landing spot and re-spliced as you go, so
 * Vue's TransitionGroup glides siblings aside. Custom lists reorder live the
 * same way. Hit-testing is geometric over cached list rects, refreshed on
 * scroll, so day and custom lists highlight and accept drops alike. Esc
 * cancels; release commits.
 */
import { reactive } from "vue";
import type { Task } from "../types";
import { newTask } from "../types";
import { activeTodo } from "../stores/ui";
import { customLists, insertTodo, removeTodo, reorderWithConfig, saveCustomLists, saveList, todoLists } from "../stores/todoLists";
import { refreshDayNotifications } from "./notifications";

export type DragKind = "task" | "list";

export interface DragState {
  kind: DragKind | null;
  active: boolean; // hold threshold passed, item lifted
  sourceListId: string; // task drag: list the task came from; list drag: dragged list id
  sourceIndex: number; // index the task/list occupied at grab time
  overListId: string | null; // hovered list id, for pulse highlight
  x: number;
  y: number;
  width: number; // preview width for task drags
  height: number;
  taskText: string;
  listName: string;
}

export const dragState = reactive<DragState>({
  kind: null,
  active: false,
  sourceListId: "",
  sourceIndex: -1,
  overListId: null,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  taskText: "",
  listName: ""
});

/** Tasks with negative ids are drag placeholders, not real entries. */
export function isPlaceholderTask(task: Task): boolean {
  return typeof task.id === "number" && task.id < 0;
}

const HOLD_MS = 150;
const MOVE_PX = 8;
const GAP_DELAY_PX = 10; // gap opens once you actually move away from the grab point
const EDGE = 44;
const EDGE_SPEED = 11;

let placeholderSeq = 0;
let lift: Task | null = null; // placeholder entry currently spliced into a list
let liftListId = "";
let grabX = 0;
let grabY = 0;
let raf = 0;
let needsPlacement = false;
let listRects: { id: string; el: HTMLElement; left: number; top: number; right: number; bottom: number; scroller: HTMLElement | null }[] = [];
let scrollBindings: { scroller: HTMLElement; handler: () => void }[] = [];

/** Nearest ancestor that actually scrolls, for edge auto-scroll. */
function findScroller(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1) return node;
  }
  return null;
}

function unbindScrollers(): void {
  for (const { scroller, handler } of scrollBindings) scroller.removeEventListener("scroll", handler);
  scrollBindings = [];
}

/** Re-read list bounds. Called on activation and on any scroll during a drag. */
function collectRects(): void {
  unbindScrollers();
  listRects = [];
  for (const el of document.querySelectorAll<HTMLElement>("[data-droplist]")) {
    const id = el.dataset.droplist;
    if (!id) continue;
    const rect = el.getBoundingClientRect();
    const scroller = findScroller(el);
    listRects.push({ id, el, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, scroller });
    if (scroller) {
      const handler = () => collectRects();
      scroller.addEventListener("scroll", handler, { passive: true });
      scrollBindings.push({ scroller, handler });
    }
  }
}

function frame(): void {
  if (!dragState.kind) return;
  let hover: string | null = null;
  for (const entry of listRects) {
    const scroller = entry.scroller;
    if (scroller) {
      // Auto-scroll at the edges; rects refresh via the scroll listener.
      if (dragState.y > entry.top && dragState.y - entry.top < EDGE) scroller.scrollTop -= EDGE_SPEED;
      else if (dragState.y < entry.bottom && entry.bottom - dragState.y < EDGE) scroller.scrollTop += EDGE_SPEED;
      if (dragState.x > entry.left && dragState.x - entry.left < EDGE) scroller.scrollLeft -= EDGE_SPEED;
      else if (dragState.x < entry.right && entry.right - dragState.x < EDGE) scroller.scrollLeft += EDGE_SPEED;
    }
    if (!hover && dragState.x >= entry.left && dragState.x <= entry.right && dragState.y >= entry.top && dragState.y <= entry.bottom) {
      hover = entry.id;
    }
  }
  if (dragState.overListId !== hover) dragState.overListId = hover;
  if (needsPlacement) {
    needsPlacement = false;
    if (dragState.kind === "task" && hover) placePlaceholder(hover);
    if (dragState.kind === "list") {
      if (!slotsReady) {
        captureListSlots();
        slotsReady = listSlots.length > 0;
      }
      if (slotsReady) moveListLive();
    }
  }
  raf = requestAnimationFrame(frame);
}

/**
 * Real-task index the gap maps to in the given list, from row geometry.
 * The placeholder itself renders no row, so rows align 1:1 with real tasks.
 * Hovering below the last row lets the gap ride up to the cursor's ruled
 * line, so dropping into empty space keeps the free fields you aimed at.
 */
function targetIndex(listId: string): number {
  const list = todoLists[listId];
  if (!list) return 0;
  const listEl = document.querySelector<HTMLElement>(`[data-droplist="${CSS.escape(listId)}"]`);
  if (!listEl) return list.length;
  const rows = Array.from(listEl.querySelectorAll<HTMLElement>("[data-dragrow]:not([data-placeholder])"));
  for (let i = 0; i < rows.length; i++) {
    const rect = rows[i].getBoundingClientRect();
    if (dragState.y < rect.top + rect.height / 2) return i;
  }
  return rows.length;
}

/** Splice (or re-splice) the gap so it sits where the item would land. */
function placePlaceholder(listId: string): void {
  if (Math.hypot(dragState.x - grabX, dragState.y - grabY) < GAP_DELAY_PX && listId === dragState.sourceListId) return;
  const list = todoLists[listId];
  if (!list) return;
  const target = targetIndex(listId);
  if (!lift) {
    const placeholder = newTask(listId, "");
    placeholder.id = --placeholderSeq;
    lift = placeholder;
    liftListId = listId;
    insertTodo(listId, target, placeholder);
    return;
  }
  const current = list.indexOf(lift);
  if (current < 0) {
    // Placeholder is in another list; move it across.
    todoLists[liftListId].splice(todoLists[liftListId].indexOf(lift), 1);
    insertTodo(listId, target, lift);
    liftListId = listId;
    return;
  }
  // The placeholder occupies an array slot but no row; adjust for it.
  const destination = current < target ? target - 1 : target;
  if (destination === current) return;
  list.splice(current, 1);
  list.splice(destination, 0, lift);
}

/** X centres of the custom lists other than the dragged one, fixed at lift. */
let listSlots: number[] = [];

let slotsReady = false;

function captureListSlots(): void {
  listSlots = [];
  for (const candidate of customLists) {
    if (candidate.id === dragState.sourceListId) continue;
    const el = document.getElementById(`list${candidate.id}`);
    const rect = el?.getBoundingClientRect();
    if (rect && rect.width > 0) listSlots.push(rect.left + rect.width / 2);
  }
}

/**
 * Live-reorder custom lists by pointer position. Slots are X centres of the
 * other lists captured once at lift, so TransitionGroup's in-flight transforms
 * cannot feed back into the decision and oscillate. The dragged list lands
 * before the first other-list centre right of the cursor, or after the last —
 * and once the lift has shifted rows, a slot that changes only when the
 * cursor crosses a centre keeps the motion stable.
 */
function moveListLive(): void {
  const from = customLists.findIndex((list) => list.id === dragState.sourceListId);
  if (from < 0 || listSlots.length === 0) return;
  const dragged = customLists[from];
  const others = customLists.filter((list) => list.id !== dragState.sourceListId);
  let slot = listSlots.length;
  for (let i = 0; i < listSlots.length; i++) {
    if (dragState.x < listSlots[i]) {
      slot = i;
      break;
    }
  }
  const next = others.slice();
  next.splice(slot, 0, dragged);
  if (next.every((list, i) => list === customLists[i])) return;
  customLists.splice(0, customLists.length, ...next);
  dragState.sourceIndex = slot;
}

interface Hooks {
  /** Called once the hold threshold passes; return false to abort the drag. */
  activate: () => boolean;
  /** Commit the move at release. */
  commit: () => Promise<void>;
  /** Restore the pre-drag state; called on Esc or release before activation. */
  cancel: () => Promise<void>;
}

function beginDrag(hooks: Hooks): void {
  const startX = dragState.x;
  const startY = dragState.y;
  grabX = startX;
  grabY = startY;
  const armedAt = performance.now();
  let activated = false;

  const finish = (commit: boolean) => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("keydown", onKey, true);
    cancelAnimationFrame(raf);
    unbindScrollers();
    document.body.classList.remove("drag-sorting");
    const release = () => {
      dragState.kind = null;
      dragState.active = false;
      dragState.overListId = null;
    };
    // A press that never lifted is just a click: touch nothing, stay inert.
    if (!activated) {
      release();
      return;
    }
    const done = commit ? hooks.commit() : hooks.cancel();
    void done.finally(release);
  };

  const move = (event: PointerEvent) => {
    if (!activated) {
      if (performance.now() - armedAt < HOLD_MS && Math.hypot(event.clientX - startX, event.clientY - startY) < MOVE_PX) return;
      activated = hooks.activate();
      if (!activated) {
        finish(false);
        return;
      }
      dragState.active = true;
      activeTodo.value = null; // the hover card must never sit inside the drag
      document.body.classList.add("drag-sorting");
      collectRects();
    }
    dragState.x = event.clientX;
    dragState.y = event.clientY;
    needsPlacement = true;
    event.preventDefault();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  };

  const up = () => {
    finish(activated);
  };

  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("keydown", onKey, true);
  raf = requestAnimationFrame(frame);
}

export function beginTaskDrag(options: {
  listId: string;
  index: number;
  width: number;
  height: number;
  x: number;
  y: number;
  onDragStart?: () => void;
}): void {
  const task = todoLists[options.listId]?.[options.index];
  if (!task || isPlaceholderTask(task) || dragState.kind) return;
  dragState.kind = "task";
  dragState.active = false;
  dragState.sourceListId = options.listId;
  dragState.sourceIndex = options.index;
  dragState.overListId = options.listId;
  dragState.x = options.x;
  dragState.y = options.y;
  dragState.width = options.width;
  dragState.height = options.height;
  dragState.taskText = task.text;

  const original = JSON.parse(JSON.stringify(task)) as Task;

  beginDrag({
    activate: () => {
      const source = todoLists[options.listId];
      const at = source ? source.indexOf(task) : -1;
      if (at < 0) return false;
      activeTodo.value = null;
      // Collapse the source list: everything below moves up right away.
      source.splice(at, 1);
      lift = null;
      liftListId = "";
      options.onDragStart?.();
      return true;
    },
    commit: async () => {
      const target = dragState.overListId ?? options.listId;
      const at = lift ? Math.max(0, targetIndex(target)) : Math.min(dragState.sourceIndex, todoLists[target]?.length ?? 0);
      if (lift) {
        const holder = todoLists[liftListId];
        const index = holder ? holder.indexOf(lift) : -1;
        if (index >= 0) holder.splice(index, 1);
      }
      if (target !== original.listId) {
        original.repeatingEvent = null;
        original.listId = target;
      }
      insertTodo(target, Math.min(at, todoLists[target]?.length ?? 0), original);
      lift = null;
      await reorderWithConfig(target);
      await saveList(target);
      if (target !== options.listId) await saveList(options.listId);
      refreshDayNotifications(target);
    },
    cancel: async () => {
      if (lift) {
        const holder = todoLists[liftListId];
        const index = holder ? holder.indexOf(lift) : -1;
        if (index >= 0) holder.splice(index, 1);
      }
      lift = null;
      insertTodo(options.listId, Math.min(dragState.sourceIndex, todoLists[options.listId]?.length ?? 0), original);
      await saveList(options.listId);
    }
  });
}

export function beginListDrag(options: { index: number; name: string; x: number; y: number }): void {
  const list = customLists[options.index];
  if (!list || dragState.kind) return;
  dragState.kind = "list";
  dragState.active = false;
  dragState.sourceListId = list.id;
  dragState.sourceIndex = options.index;
  dragState.overListId = null;
  dragState.x = options.x;
  dragState.y = options.y;
  dragState.listName = options.name;

  beginDrag({
    activate: () => {
      slotsReady = false;
      return true;
    },
    commit: async () => {
      await saveCustomLists();
    },
    cancel: async () => {
      await saveCustomLists();
    }
  });
}
