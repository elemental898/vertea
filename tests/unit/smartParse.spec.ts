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
});
