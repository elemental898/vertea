import { describe, expect, it } from "vitest";
import { newTask } from "../../src/types";
import { addTag, allTags, matchesTags, normalizeTag, removeTag } from "../../src/lib/tags";
import { compareTasks } from "../../src/lib/tasks";

describe("tag normalisation", () => {
  it("strips a leading hash, trims and collapses whitespace", () => {
    expect(normalizeTag("#Work")).toBe("Work");
    expect(normalizeTag("  work  ")).toBe("work");
    expect(normalizeTag("deep   work")).toBe("deep-work");
  });

  it("rejects empty and overlong input", () => {
    expect(normalizeTag("   ")).toBeNull();
    expect(normalizeTag("#")).toBeNull();
    expect(normalizeTag("x".repeat(25))).toBeNull();
    expect(normalizeTag("x".repeat(24))).toBe("x".repeat(24));
  });

  it("keeps tag punctuation other than the leading hash", () => {
    expect(normalizeTag("#deep-work")).toBe("deep-work");
    expect(normalizeTag("v2.1")).toBe("v2.1");
  });

  it("dedupes case-insensitively and keeps the first spelling", () => {
    const once = addTag([], "#Work");
    const twice = addTag(once, "work");
    expect(twice).toEqual(["Work"]);
    expect(addTag(["Work"], "  WORK ")).toEqual(["Work"]);
  });

  it("adds a second tag and removes one", () => {
    expect(addTag(["Work"], "urgent")).toEqual(["Work", "urgent"]);
    expect(removeTag(["Work", "urgent"], "WORK")).toEqual(["urgent"]);
  });
});

describe("tag matching", () => {
  const tagged = { ...newTask("20261205", "a"), tags: ["Work", "Urgent"] };

  it("matches any selected tag case-insensitively", () => {
    expect(matchesTags(tagged, [])).toBe(true);
    expect(matchesTags(tagged, ["work"])).toBe(true);
    expect(matchesTags(tagged, ["URGENT"])).toBe(true);
    expect(matchesTags(tagged, ["home"])).toBe(false);
  });

  it("requires every selected tag (AND)", () => {
    expect(matchesTags(tagged, ["work", "urgent"])).toBe(true);
    expect(matchesTags(tagged, ["work", "home"])).toBe(false);
  });

  it("collects every tag in use, deduped and sorted", () => {
    const lists = {
      a: [{ ...newTask("a", "x"), tags: ["Work", "Urgent"] }],
      b: [{ ...newTask("b", "y"), tags: ["work", "Home"] }]
    };
    expect(allTags(lists)).toEqual(["Home", "Urgent", "Work"]);
  });
});

describe("priority sorting", () => {
  it("puts high priority first among unchecked tasks", () => {
    const low = { ...newTask("l", "low"), priority: 1 };
    const high = { ...newTask("l", "high"), priority: 3 };
    const none = newTask("l", "none");
    expect([low, none, high].sort(compareTasks).map((t) => t.text)).toEqual(["high", "low", "none"]);
  });

  it("keeps checked tasks last regardless of priority", () => {
    const done = { ...newTask("l", "done"), priority: 3, checked: true };
    const open = newTask("l", "open");
    expect([done, open].sort(compareTasks).map((t) => t.text)).toEqual(["open", "done"]);
  });

  it("falls through to time, then leaves equal tasks in insertion order", () => {
    const early = { ...newTask("l", "early"), priority: 2, time: "09:00" };
    const late = { ...newTask("l", "late"), priority: 2, time: "17:00" };
    const x = { ...newTask("l", "x"), priority: 0 };
    const y = { ...newTask("l", "y"), priority: 0 };
    expect([late, early].sort(compareTasks).map((t) => t.text)).toEqual(["early", "late"]);
    expect([x, y].sort(compareTasks).map((t) => t.text)).toEqual(["x", "y"]);
  });
});
