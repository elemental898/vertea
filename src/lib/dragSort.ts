/**
 * Pointer-based drag engine for live reordering of tasks and custom lists.
 *
 * `beginTaskDrag`/`beginListDrag` arm a session on pointerdown. After a short
 * hold (or a small move) the entry lifts out of its list, so the rows below it
 * move up into the freed space. As the pointer moves, an empty "free field"
 * gap is spliced between rows at the landing spot and re-spliced as you go, so
 * Vue's TransitionGroup glides siblings aside. Custom lists reorder live the
 * same way. The DOM answers which column is under the pointer, so day and
 * custom lists accept drops alike. Esc cancels; release commits.
 */
import { reactive } from "vue";
import type { Task } from "../types";
import { newTask } from "../types";
import { activeTodo } from "../stores/ui";
import { customLists, insertTodo, saveCustomLists, saveList, todoLists } from "../stores/todoLists";
import { refreshDayNotifications } from "./notifications";
import { playCue } from "./sfx";
import { config } from "../stores/config";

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
const EDGE = 20;
const EDGE_SPEED = 11;

let placeholderSeq = 0;
let lift: Task | null = null; // placeholder entry currently spliced into a list
let liftListId = "";
let grabX = 0;
let grabY = 0;
let raf = 0;
let needsPlacement = false;
let listRects: { id: string; el: HTMLElement; left: number; top: number; right: number; bottom: number }[] = [];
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
  const scrollers = new Set<HTMLElement>();
  for (const el of document.querySelectorAll<HTMLElement>("[data-droplist]")) {
    const id = el.dataset.droplist;
    if (!id) continue;
    const rect = el.getBoundingClientRect();
    listRects.push({ id, el, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    const scroller = findScroller(el);
    if (scroller) scrollers.add(scroller);
  }
  for (const scroller of scrollers) {
    const handler = () => collectRects();
    scroller.addEventListener("scroll", handler, { passive: true });
    scrollBindings.push({ scroller, handler });
  }
}

/**
 * Scroll containers whose content is under the cursor, once per scroller, so
 * two columns sharing one container never fight each other's direction.
 */
function autoScroll(): void {
  // Only task drags scroll; a list drag would make the week crawl sideways.
  if (dragState.kind !== "task") return;
  for (const entry of listRects) {
    if (dragState.y < entry.top || dragState.y > entry.bottom) continue;
    if (dragState.x < entry.left || dragState.x > entry.right) continue;
    const scroller = findScroller(entry.el);
    if (!scroller) return;
    // Scroll only in the direction the cursor actually pushes, and only when
    // that axis has somewhere to go: nudging a clamped edge keeps firing
    // scroll events, which is what made the whole grid jump and flicker.
    const rect = scroller.getBoundingClientRect();
    const roomX = scroller.scrollWidth - scroller.clientWidth;
    const roomY = scroller.scrollHeight - scroller.clientHeight;
    const top = dragState.y - rect.top;
    const bottom = rect.bottom - dragState.y;
    const left = dragState.x - rect.left;
    const right = rect.right - dragState.x;
    let dy = 0;
    let dx = 0;
    if (roomY > 1) {
      if (top < EDGE && top < bottom) dy = -EDGE_SPEED;
      else if (bottom < EDGE) dy = EDGE_SPEED;
    }
    if (roomX > 1) {
      if (left < EDGE && left < right) dx = -EDGE_SPEED;
      else if (right < EDGE) dx = EDGE_SPEED;
    }
    if (dy) {
      const next = Math.min(roomY, Math.max(0, scroller.scrollTop + dy));
      if (next !== scroller.scrollTop) scroller.scrollTop = next;
    }
    if (dx) {
      const next = Math.min(roomX, Math.max(0, scroller.scrollLeft + dx));
      if (next !== scroller.scrollLeft) scroller.scrollLeft = next;
    }
    return;
  }
}

function frame(): void {
  if (!dragState.kind) return;
  autoScroll();
  // Ask the DOM which column is under the pointer: cached rects from every
  // column overlap (week grid + custom lists share vertical space), and
  // taking the first rect match sent drops into a neighbouring day.
  const at = document.elementFromPoint(dragState.x, dragState.y);
  const hover = at?.closest<HTMLElement>("[data-droplist]")?.dataset.droplist ?? null;
  if (dragState.overListId !== hover) dragState.overListId = hover;
  if (dragState.kind === "list") {
    if (!slotsReady) {
      captureListSlots();
      slotsReady = listSlots.length > 0;
    }
    if (slotsReady) moveListLive();
  } else if (hover) {
    // Re-place whenever the hovered list changes, not only on pointer moves:
    // scroll and settle animations move rows under a still pointer too.
    if (needsPlacement || liftListId !== hover) {
      needsPlacement = false;
      placePlaceholder(hover);
    }
  } else {
    needsPlacement = false;
  }
  raf = requestAnimationFrame(frame);
}

/**
 * Real-task index the gap maps to in the given list. Rows mid-FLIP carry a
 * transform, so their rects lie about where they will rest; the transform's
 * translate component is subtracted to get the resting position.
 */
function targetIndex(listId: string): number {
  const list = todoLists[listId];
  if (!list) return 0;
  const listEl = document.querySelector<HTMLElement>(`[data-droplist="${CSS.escape(listId)}"]`);
  if (!listEl) return list.length;
  const rows = Array.from(listEl.querySelectorAll<HTMLElement>("[data-dragrow]"));
  let count = 0;
  for (const row of rows) {
    if (row.hasAttribute("data-placeholder")) continue;
    if (dragState.y < restingTop(row) + row.offsetHeight / 2) return count;
    count++;
  }
  return count;
}

/** Top edge of a row where it will rest, ignoring an in-flight FLIP transform. */
function restingTop(row: HTMLElement): number {
  let top = row.getBoundingClientRect().top;
  const transform = getComputedStyle(row).transform;
  if (transform && transform !== "none") top -= new DOMMatrixReadOnly(transform).m42;
  return top;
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
    // One cue per landing, not per pointer event.
    if (commit) playCue("reorder", config.interfaceSounds);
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
  // A list can be reloaded/regenerated between press and hold; identify the
  // task by id so the lift still finds it in the fresher array.
  const taskId = task.id;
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
      const at = source ? source.findIndex((entry) => entry.id === taskId) : -1;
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
      // The gap's own list and index are authoritative: whatever the pointer
      // hover reported last, the visual landing spot is what the user aimed at.
      const target = lift ? liftListId : dragState.overListId ?? options.listId;
      let at = Math.min(dragState.sourceIndex, todoLists[target]?.length ?? 0);
      if (lift) {
        const holder = todoLists[liftListId];
        const index = holder ? holder.indexOf(lift) : -1;
        if (index >= 0) {
          at = index;
          holder.splice(index, 1);
        }
      }
      if (target !== original.listId) {
        original.repeatingEvent = null;
        original.listId = target;
      }
      insertTodo(target, Math.min(at, todoLists[target]?.length ?? 0), original);
      lift = null;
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
