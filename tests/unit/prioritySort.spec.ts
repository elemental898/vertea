import { describe, expect, it } from "vitest";
import { newTask, type Task } from "../../src/types";
import { applyPrioritySort, sortByPriority } from "../../src/lib/prioritySort";

const task = (text: string, extra: Partial<Task> = {}): Task => ({ ...newTask("l", text), ...extra });

describe("sortByPriority", () => {
  it("orders unchecked first, then high to low priority, then by time", () => {
    const list = [
      task("done high", { checked: true, priority: 3 }),
      task("no priority"),
      task("medium", { priority: 2 }),
      task("high", { priority: 3 }),
      task("timed high", { priority: 3, time: "09:00" })
    ];
    expect(sortByPriority(list).map((task) => task.text)).toEqual([
      "timed high",
      "high",
      "medium",
      "no priority",
      "done high"
    ]);
  });

  it("keeps insertion order for two tasks of equal rank", () => {
    const list = [task("first"), task("second")];
    expect(sortByPriority(list).map((task) => task.text)).toEqual(["first", "second"]);
  });

  it("is a pure function and never mutates the input", () => {
    const list = [task("b", { priority: 1 }), task("a", { priority: 3 })];
    sortByPriority(list);
    expect(list.map((task) => task.text)).toEqual(["b", "a"]);
  });

  it("applyPrioritySort is a no-op when disabled", () => {
    const list = [task("b", { priority: 1 }), task("a", { priority: 3 })];
    expect(applyPrioritySort(list, false).map((task) => task.text)).toEqual(["b", "a"]);
    expect(applyPrioritySort(list, true).map((task) => task.text)).toEqual(["a", "b"]);
  });
});
