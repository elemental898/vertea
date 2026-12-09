import { describe, expect, it } from "vitest";
import { clockOf, elapsedMs, extendTimer, focus, isFinished, progressOf, startTimer, stopTimer, timerOf } from "../../src/stores/timer";
import { todoLists } from "../../src/stores/todoLists";
import { formatSpan, overdueOf, dueAt } from "../../src/lib/notifications";
import { newTask, type Task } from "../../src/types";

const timedTask = (extra: Partial<Task> = {}): Task => ({ ...newTask("20261205", "Meditate"), duration: 15, ...extra });

describe("timer maths", () => {
  it("a paused timer reports only its accumulated time", () => {
    const task = timedTask({ timer: { startedAt: 1000, accumulated: 60_000, running: false } });
    expect(elapsedMs(task)).toBe(60_000);
  });

  it("a running timer adds the current run to accumulated time", () => {
    const task = timedTask({ timer: { startedAt: 1000, accumulated: 60_000, running: true } });
    expect(elapsedMs(task, 61_000)).toBe(120_000);
  });

  it("progress is clamped once the planned time is used up", () => {
    const half = timedTask({ timer: { startedAt: 0, accumulated: 7.5 * 60_000, running: false } });
    expect(progressOf(half)).toBeCloseTo(0.5, 5);
    const over = timedTask({ timer: { startedAt: 0, accumulated: 60 * 60_000, running: false } });
    expect(progressOf(over)).toBe(1);
    expect(isFinished(over)).toBe(true);
    expect(isFinished(half)).toBe(false);
  });

  it("clock switches to hours only when needed, keeping digit width stable", () => {
    const task = timedTask({ timer: { startedAt: 0, accumulated: 65_000, running: false } });
    expect(clockOf(task)).toBe("01:05");
    const long = timedTask({ timer: { startedAt: 0, accumulated: 3_725_000, running: false } });
    expect(clockOf(long)).toBe("1:02:05");
  });

  it("ignores a malformed timer instead of producing NaN", () => {
    expect(timerOf(timedTask({ timer: { startedAt: 0 } as never }))).toBeNull();
    expect(elapsedMs(timedTask({ timer: null }))).toBe(0);
  });

  it("a task without a duration never finishes or progresses", () => {
    const plain = newTask("20261205", "No timer");
    expect(progressOf(plain)).toBe(0);
    expect(isFinished(plain)).toBe(false);
  });
});

describe("reminders", () => {
  it("due instant comes from the day list id plus the time", () => {
    const due = dueAt("20261205", timedTask({ time: "09:30" }))!;
    expect(due.getFullYear()).toBe(2026);
    expect(due.getMonth()).toBe(11);
    expect(due.getDate()).toBe(5);
    expect(due.getHours()).toBe(9);
    expect(due.getMinutes()).toBe(30);
  });

  it("only day lists and timed tasks have a due instant", () => {
    expect(dueAt("custom-list", timedTask({ time: "09:30" }))).toBeNull();
    expect(dueAt("20261205", timedTask({ time: null }))).toBeNull();
  });

  it("is overdue only after the due minute and while unchecked", () => {
    const task = timedTask({ time: "09:30", alarm: true });
    const due = dueAt("20261205", task)!.getTime();
    expect(overdueOf("20261205", task, due + 60_000)?.label).toBe("1m");
    expect(overdueOf("20261205", task, due)).toBeNull();
    expect(overdueOf("20261205", { ...task, checked: true }, due + 60_000)).toBeNull();
  });

  it("spells long spans in the largest useful unit", () => {
    expect(formatSpan(45_000)).toBe("1m");
    expect(formatSpan(3 * 3600_000 + 20 * 60_000)).toBe("3h 20m");
    expect(formatSpan(2 * 86_400_000)).toBe("2d");
    expect(formatSpan(2 * 86_400_000 + 4 * 3600_000)).toBe("2d 4h");
  });
});

describe("badge-free tasks", () => {
  it("a task created with no duration still has timer fields", () => {
    const plain = newTask("20261205", "No timer");
    expect(plain.duration).toBeNull();
    expect(plain.timer).toBeNull();
  });
});

describe("timer restarts and malformed state", () => {
  it("keeps the live segment when a running timer is started again", async () => {
    const task = timedTask({ duration: 15, timer: { startedAt: Date.now() - 10_000, accumulated: 0, running: true } });
    // `timedTask` puts every task in the same day list; give it a stable id.
    task.listId = "20261207";
    task.id = 424242;
    todoLists["20261207"] = [task];
    await startTimer("20261207", task.id);
    const restored = timerOf(task)!;
    expect(restored.accumulated).toBeGreaterThanOrEqual(9_500);
  });

  it("never shows a negative clock or progress from corrupt data", () => {
    const task = timedTask({ duration: 15, timer: { startedAt: Date.now(), accumulated: -5_000, running: false } });
    expect(clockOf(task)).not.toContain("-");
    expect(progressOf(task)).toBe(0);
  });
});

describe("more time on a used-up timer", () => {
  it("overwrites the planned length with worked time plus the extra, and resumes", async () => {
    const task = timedTask({
      duration: 15,
      timer: { startedAt: Date.now() - 16 * 60_000, accumulated: 15 * 60_000, running: false }
    });
    task.listId = "20261208";
    task.id = 515151;
    todoLists["20261208"] = [task];
    focus.taskId = task.id;
    focus.listId = task.listId;

    await extendTimer(10);

    // 15 minutes already worked, plus the 10 asked for: the new length sticks.
    expect(task.duration).toBe(25);
    expect(timerOf(task)?.running).toBe(true);
    // The chosen minutes are still ahead, so the bar is no longer full.
    expect(progressOf(task)).toBeLessThan(1);
    await stopTimer();
  });

  it("ignores a non-positive amount", async () => {
    const task = timedTask({ timer: { startedAt: Date.now(), accumulated: 15 * 60_000, running: false } });
    task.listId = "20261208";
    task.id = 515152;
    todoLists["20261208"] = [task];
    focus.taskId = task.id;
    focus.listId = task.listId;

    await extendTimer(0);

    expect(task.duration).toBe(15);
    expect(timerOf(task)?.running).toBe(false);
    await stopTimer();
  });
});
