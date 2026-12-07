import { describe, expect, it } from "vitest";
import { formatDuration, parseDuration } from "../../src/lib/smartParse";

describe("smart task parsing", () => {
  it("extracts minutes and cleans the title", () => {
    expect(parseDuration("Meditate for 15 minutes")).toEqual({ text: "Meditate", duration: 15 });
    expect(parseDuration("Write report for 2 hours")).toEqual({ text: "Write report", duration: 120 });
  });

  it("reads combined hour+minute forms", () => {
    expect(parseDuration("Deep work 1h30m").duration).toBe(90);
    expect(parseDuration("Deep work 1 h 30 m").duration).toBe(90);
    expect(parseDuration("Study for 2 hours 30 minutes").duration).toBe(150);
    expect(parseDuration("Study 5h15m")).toEqual({ text: "Study", duration: 315 });
  });

  it("reads compact and word forms", () => {
    expect(parseDuration("Stretch 45m")).toEqual({ text: "Stretch", duration: 45 });
    expect(parseDuration("Read for thirty minutes")).toEqual({ text: "Read", duration: 30 });
    expect(parseDuration("Walk for an hour")).toEqual({ text: "Walk", duration: 60 });
  });

  it("never eats a title when no duration is present", () => {
    expect(parseDuration("Call mum")).toEqual({ text: "Call mum", duration: null });
    expect(parseDuration("Task 15")).toEqual({ text: "Task 15", duration: null });
    expect(parseDuration("Chapter 3 review")).toEqual({ text: "Chapter 3 review", duration: null });
    expect(parseDuration("Buy 2 apples")).toEqual({ text: "Buy 2 apples", duration: null });
  });

  it("only recognises durations at the end of the line", () => {
    expect(parseDuration("15 minutes of stretching then coffee")).toEqual({
      text: "15 minutes of stretching then coffee",
      duration: null
    });
    expect(parseDuration("Standup at 9h")).toEqual({ text: "Standup at 9h", duration: null });
  });

  it("returns the original text when the title would be empty", () => {
    expect(parseDuration("for 15 minutes")).toEqual({ text: "for 15 minutes", duration: null });
    expect(parseDuration("")).toEqual({ text: "", duration: null });
  });

  it("formats badge labels compactly", () => {
    expect(formatDuration(15)).toBe("15m");
    expect(formatDuration(300)).toBe("5h");
    expect(formatDuration(315)).toBe("5h15m");
    expect(formatDuration(null)).toBe("");
    expect(formatDuration(0)).toBe("");
  });


const cases: [string, string, number | null][] = [
  ["Task 1 hour and 30 minutes", "Task", 90],
  ["Task 1 hour and 30m", "Task", 90],
  ["Task for 2 hours and 30 minutes", "Task", 150],
  ["Task 2 hours 30m and 15m", "Task", 165],
  ["Meeting between 9h and 10h", "Meeting between 9h and 10h", null],
  ["Plan hour", "Plan hour", null],
  ["German hour", "German hour", null],
  ["Woman hour", "Woman hour", null],
  ["Banana hour", "Banana hour", null],
  ["Exam 5h", "Exam", 300],
  ["Team 5h", "Team", 300],
  ["Read 15m.", "Read", 15],
  ["bread 5h", "bread", 300],
  ["Task 1,000 minutes", "Task", 1000],
  ["Task 1,000h", "Task", 60000],
  ["Meeting from 9h to 5h", "Meeting from 9h to 5h", null],
  ["Meeting at 12h to 13h", "Meeting at 12h to 13h", null],
  ["from 9h to 5h", "from 9h to 5h", null],
  ["Task twelve minutes", "Task", 12],
  ["Task seventeen minutes", "Task", 17],
  ["Task twenty-five minutes", "Task", 25],
  ["Task twenty five minutes", "Task", 25],
  ["Task fifty minutes", "Task", 50],
  ["Task half an hour", "Task", 30],
  ["Task 15m!", "Task", 15],
  ["Task 15m?", "Task", 15],
  ["Task 15m,", "Task", 15],
  ["Task 15 minutes!", "Task", 15],
  ["Task 1h, 30m", "Task", 90],
  ["Task 1h,30m", "Task", 90],
  ["Task 1h - 30m", "Task", 90],
  ["Deep work 1h30m", "Deep work", 90],
  ["Study 5h15m", "Study", 315],
  ["Stretch 45m", "Stretch", 45],
  ["Meditate for 15 minutes", "Meditate", 15],
  ["Call mum", "Call mum", null],
  ["Task 15", "Task 15", null],
  ["Buy 2 apples", "Buy 2 apples", null],
  ["15 minutes of stretching then coffee", "15 minutes of stretching then coffee", null],
  ["Standup at 9h", "Standup at 9h", null],
  ["for 15 minutes", "for 15 minutes", null],
  ["", "", null],
  ["Walk for an hour", "Walk", 60],
  ["Read for thirty minutes", "Read", 30],
  ["Task 1 day", "Task", 1440],
  ["Task 1 week", "Task", 10080],
  ["Task 1 week 2 days", "Task", 12960],
  ["Task 1.5h", "Task", 90]
];

describe("parser edge cases found by adversarial probing", () => {
  for (const [input, text, duration] of cases) {
    it(`${JSON.stringify(input)} → ${JSON.stringify(text)} / ${duration}`, () => {
      expect(parseDuration(input)).toEqual({ text, duration });
    });
  }
});
});
