import { describe, expect, it } from "vitest";
import { newTask } from "../../src/types";
import { pendingTasksCount, reorderTasksList, todoListToString } from "../../src/lib/tasks";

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
