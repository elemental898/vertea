import { beforeEach, describe, expect, it, vi } from "vitest";
import { todoLists } from "../../src/stores/todoLists";
import { config } from "../../src/stores/config";
import { dueAt, formatSpan, overdueTasks, rescheduleReminders } from "../../src/lib/notifications";
import type { Task } from "../../src/types";

// The reminder engine drives real timers and real notifications. Both are
// stubbed so the test can assert *what fires and when* without waiting a
// minute or needing a desktop session:
// - Audio: record which file each announce plays.
// - Notification: the web branch is used because isTauri() is false under jsdom.
const played: string[] = [];
class FakeAudio {
  src: string;
  constructor(src: string) {
    this.src = src;
  }
  addEventListener(event: string, handler: () => void) {
    if (event === "canplaythrough") handler();
  }
  play() {
    played.push(this.src);
    return Promise.resolve();
  }
}

const sent: { title: string; body: string }[] = [];

vi.stubGlobal("Audio", FakeAudio);
vi.stubGlobal(
  "Notification",
  class {
    static permission = "granted";
    constructor(public title: string, public options: { body: string }) {
      sent.push({ title, body: options.body });
    }
  }
);

/** `20261206` is a fixed Sunday; the id is the date, so time arithmetic is exact. */
const DAY = "20261206";

function taskAt(time: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `t-${time}`,
    text: "Pill at nine",
    listId: DAY,
    checked: false,
    desc: "",
    subTaskList: [],
    priority: 0,
    category: null,
    time,
    alarm: true,
    repeatingEvent: null,
    duration: null,
    timer: null,
    ...overrides
  };
}

beforeEach(() => {
  vi.useRealTimers();
  played.length = 0;
  sent.length = 0;
  Object.assign(config, {
    notificationSound: "soft-bell",
    language: "en",
    interfaceSounds: true
  });
  for (const key of Object.keys(todoLists)) delete todoLists[key];
});

describe("reminders", () => {
  it("derives a due instant from the day list and clock time", () => {
    expect(dueAt(DAY, taskAt("09:30") as never)?.toISOString()).toBe(
      new Date(2026, 11, 6, 9, 30, 0, 0).toISOString()
    );
    // A custom list has no date, so it can never be due.
    expect(dueAt("c1", taskAt("09:30") as never)).toBeNull();
  });

  it("fires a notification and the configured sound at the due minute", async () => {
    vi.useFakeTimers();
    // 09:29:30 — the alert is 30 s away, so the timer is deterministic.
    vi.setSystemTime(new Date(2026, 11, 6, 9, 29, 30));
    todoLists[DAY] = [taskAt("09:30") as never];

    rescheduleReminders();
    expect(sent).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(30_000);

    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain("Pill at nine");
    expect(played).toHaveLength(1);
    expect(played[0]).toContain("soft-bell");
  });

  it("announces a task only once even if reminders are rescheduled right after", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 9, 29, 30));
    // A distinct id: `announced` is deliberately session-wide, so reusing an
    // earlier test's task would test the previous test instead of dedupe.
    todoLists[DAY] = [taskAt("09:30", { id: "twice" }) as never];

    rescheduleReminders();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sent).toHaveLength(1);

    // A save lands just after the alarm: rescheduling must not re-fire it.
    rescheduleReminders();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent).toHaveLength(1);
  });

  it("does not alert for a completed or alarm-less task", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 9, 29, 30));
    todoLists[DAY] = [
      taskAt("09:30", { checked: true }) as never,
      taskAt("09:30", { id: "no-alarm", alarm: false }) as never
    ];

    rescheduleReminders();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sent).toHaveLength(0);
  });

  it("reports elapsed time once the due minute has passed", () => {
    todoLists[DAY] = [taskAt("09:00") as never];
    const now = new Date(2026, 11, 6, 11, 20).getTime();
    expect(overdueTasks(now)).toHaveLength(1);
    expect(overdueTasks(now)[0].info.label).toBe("2h 20m");

    // Checking the task clears the overdue state.
    todoLists[DAY] = [taskAt("09:00", { checked: true }) as never];
    expect(overdueTasks(now)).toHaveLength(0);
  });


const task = (time: unknown) => ({ text: "t", time } as unknown as Task);

describe("dueAt rejects times it cannot honour", () => {
  it("keeps valid times", () => {
    expect(dueAt("20261207", task("09:00"))?.getHours()).toBe(9);
    expect(dueAt("20261207", task("9:05"))?.getMinutes()).toBe(5);
    expect(dueAt("20261207", task("23:59"))?.getMinutes()).toBe(59);
  });
  it("never rolls an out-of-range time into another day", () => {
    for (const bad of ["24:00", "25:00", "-1:00", "9:60", "09:00:30", ":", "09:", "1e1:00", "abc", "", "0900"]) {
      expect(dueAt("20261207", task(bad)), bad).toBeNull();
    }
  });
  it("never accepts a day id that is not a real date", () => {
    for (const bad of ["20260230", "20261301", "20260000", "2026123", "not-a-date"]) {
      expect(dueAt(bad, task("09:00")), bad).toBeNull();
    }
  });
  it("survives a non-string time instead of throwing", () => {
    expect(dueAt("20261207", task(900))).toBeNull();
    expect(dueAt("20261207", task(null))).toBeNull();
  });
  it("formats spans", () => {
    expect(formatSpan(60_000)).toBe("1m");
    expect(formatSpan(3_600_000)).toBe("1h");
    expect(formatSpan(86_400_000)).toBe("1d");
  });
});
});
