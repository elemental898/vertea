import { describe, expect, it } from "vitest";
import { newTask } from "../../src/types";
import { buildRule, createRepeatingEvent, describeFrequency, emptyWeekdays, expandRule, parseRule, type RuleDraft } from "../../src/lib/recurrence";

function draft(overrides: Partial<RuleDraft> = {}): RuleDraft {
  return {
    repeatingType: "2",
    interval: 1,
    occurrencesType: "",
    occurrences: 1,
    untilDate: null,
    daysOfMonth: "",
    weekdays: emptyWeekdays(),
    ...overrides
  };
}

describe("recurrence", () => {
  it("expands a weekly rule on the start weekday", () => {
    const rule = buildRule(draft(), "20261205");
    expect(rule).not.toBeNull();
    const dates = expandRule(rule!.toString(), new Date(2026, 11, 1), new Date(2026, 11, 31));
    expect(dates).toContain("20261205");
    expect(dates).toContain("20261212");
  });

  it("supports weekdays-only rules", () => {
    const dates = expandRule(buildRule(draft({ repeatingType: "4" }), "20261205")!.toString(), new Date(2026, 11, 1), new Date(2026, 11, 12));
    expect(dates).toContain("20261207");
    expect(dates).not.toContain("20261206");
  });

  it("supports custom weekdays and month days", () => {
    const custom = draft({ repeatingType: "5", weekdays: { ...emptyWeekdays(), mon: true, wed: true } });
    expect(parseRule(buildRule(custom, "20261205")!.toString()).weekdays.mon).toBe(true);
    const monthly = draft({ repeatingType: "6", daysOfMonth: "1,15" });
    expect(parseRule(buildRule(monthly, "20261205")!.toString()).daysOfMonth).toBe("1,15");
  });

  it("includes an occurrence on the lower bound date", () => {
    const dates = expandRule("DTSTART:20260101T000000Z\nRRULE:FREQ=DAILY", new Date(2026, 11, 5), new Date(2026, 11, 6));
    expect(dates).toContain("20261205");
  });

  it("honours occurrence counts", () => {
    const rule = buildRule(draft({ occurrencesType: "ocurrences", occurrences: 3 }), "20261205")!;
    expect(rule.all()).toHaveLength(3);
  });

  it("creates a persistable event", () => {
    const rule = buildRule(draft(), "20261205")!;
    const event = createRepeatingEvent(rule, "e1", newTask("20261205", "water plants"), draft());
    expect(event.id).toBe("e1");
    expect(event.data.repeatingEvent).toBe("e1");
    expect(event.repeatingRule).toContain("FREQ=WEEKLY");
    expect(event.endDate).toBeTruthy();
  });

  it("describes frequencies", () => {
    const rule = buildRule(draft(), "20261205")!;
    const event = createRepeatingEvent(rule, "e1", newTask("20261205", "x"), draft());
    expect(describeFrequency(event, (key) => key, "en")).toContain("todoDetails.weekly");
  });
});
