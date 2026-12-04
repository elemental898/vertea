import { describe, expect, it } from "vitest";
import { addDays, dateToInputValue, formatId, formatTime, inputValueToId, isBeforeToday, isDayList, parseId, shortDate, weekdayName } from "../../src/lib/date";

describe("date helpers", () => {
  it("round-trips day ids", () => {
    const date = new Date(2026, 11, 5);
    expect(formatId(date)).toBe("20261205");
    expect(parseId("20261205").getMonth()).toBe(11);
    expect(parseId("20261205").getDate()).toBe(5);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("20261231", 1)).toBe("20270101");
    expect(addDays("20260301", -1)).toBe("20260228");
    expect(addDays("20240228", 1)).toBe("20240229");
  });

  it("recognises day lists", () => {
    expect(isDayList("20261205")).toBe(true);
    expect(isDayList("20261205T1010")).toBe(false);
    expect(isDayList("custom")).toBe(false);
  });

  it("compares against today", () => {
    expect(isBeforeToday("20000101")).toBe(true);
    expect(isBeforeToday(addDays(formatId(new Date()), 1))).toBe(false);
  });

  it("formats locale names", () => {
    expect(weekdayName("20261205", "en")).toMatch(/Saturday/);
    expect(shortDate("20261205", "en")).toContain("Dec");
  });

  it("converts input values", () => {
    expect(dateToInputValue("20261205")).toBe("2026-12-05");
    expect(inputValueToId("2026-12-05")).toBe("20261205");
  });

  it("formats times", () => {
    expect(formatTime(null)).toBe("");
    expect(formatTime("16:20", "en")).toMatch(/4:20/);
  });
});
