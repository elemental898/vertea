import { describe, expect, it } from "vitest";
import { newTask, type Task } from "../../src/types";
import { compareTasks, pendingTasksCount, reorderTasksList, todoListToString } from "../../src/lib/tasks";

describe("task helpers", () => {
  it("counts pending tasks", () => {
    expect(pendingTasksCount(undefined)).toBe(0);
    const tasks = [newTask("l", "a"), { ...newTask("l", "b"), checked: true }];
    expect(pendingTasksCount(tasks)).toBe(1);
  });

  it("orders unchecked first and by time", () => {
    const a = { ...newTask("l", "a"), checked: true };
    const b = { ...newTask("l", "b"), time: "12:00" };
    const c = { ...newTask("l", "c"), time: "09:00" };
    const d = newTask("l", "d");
    expect(reorderTasksList([a, b, c, d]).map((task) => task.text)).toEqual(["c", "b", "d", "a"]);
  });

  it("serialises a list to markdown", () => {
    expect(todoListToString([{ ...newTask("l", "one"), time: "10:00" }, newTask("l", "two")])).toBe("- one [10:00]\n- two");
  });
});

describe("legacy null states", () => {
  it("does not float a task whose checked flag is null above an unchecked one", () => {
    const legacy = { text: "legacy", priority: 0, checked: null } as unknown as Task;
    const fresh = { text: "fresh", priority: 0, checked: false } as unknown as Task;
    expect(compareTasks(legacy, fresh)).toBe(0);
    expect(compareTasks(fresh, legacy)).toBe(0);
  });

  it("treats a missing time like no time", () => {
    const noTime = { text: "a", checked: false } as unknown as Task;
    const nullTime = { text: "b", checked: false, time: null } as unknown as Task;
    expect(compareTasks(noTime, nullTime)).toBe(0);
  });
});
