import { beforeEach, describe, expect, it } from "vitest";
import { browserBackend, db } from "../../src/lib/db";
import { newTask, type SearchHit } from "../../src/types";

describe("browser persistence backend", () => {
  beforeEach(() => localStorage.clear());

  it("starts with defaults and persists config", async () => {
    const config = await db.getConfig();
    expect(config.firstTimeOpen).toBe(true);
    await db.saveConfig({ ...config, darkTheme: true, columns: 7 });
    const reloaded = await db.getConfig();
    expect(reloaded.darkTheme).toBe(true);
    expect(reloaded.columns).toBe(7);
  });

  it("round-trips lists and custom list metadata", async () => {
    const task = { ...newTask("20261205", "buy milk"), time: "08:30", subTaskList: [{ text: "2l", checked: true }] };
    await db.saveList("20261205", [task]);
    expect(await db.loadList("20261205")).toEqual([task]);

    await db.saveCustomLists([
      { id: "c1", name: "Home", position: 0 },
      { id: "c2", name: "Work", position: 1 }
    ]);
    expect((await db.getCustomLists()).map((list) => list.name)).toEqual(["Home", "Work"]);
    await db.deleteList("c1");
    expect(await db.getCustomLists()).toHaveLength(1);
  });

  it("exports and re-imports a backup", async () => {
    await db.saveList("20261205", [newTask("20261205", "persisted")]);
    await db.saveCustomLists([{ id: "c1", name: "Home", position: 0 }]);
    await db.saveRepeatingEvent({
      id: "e1",
      repeatingRule: "FREQ=WEEKLY",
      data: newTask("20261205", "weekly")
    });
    await db.saveEventDates("20261205", { e1: true });

    const backup = browserBackend.exportJson();
    await db.clearAllData();
    expect(await db.loadList("20261205")).toEqual([]);

    browserBackend.importJson(backup);
    expect((await db.loadList("20261205"))[0].text).toBe("persisted");
    expect((await db.getCustomLists())[0].name).toBe("Home");
    expect((await db.loadRepeatingEvents()).e1.repeatingRule).toBe("FREQ=WEEKLY");
    expect(await db.loadEventDates("20261205")).toEqual({ e1: true });
  });

  it("rejects backups without config", () => {
    expect(() => browserBackend.importJson(JSON.stringify({ todoLists: {} }))).toThrow("Invalid backup file");
  });

  it("searches text, description, tags and subtasks in the browser backend", () => {
    localStorage.setItem("vertea.browser", JSON.stringify({
      config: null,
      lists: {
        "20261205": [
          { ...newTask("20261205", "Buy Milk"), desc: "", tags: [] },
          { ...newTask("20261205", "ship it"), tags: ["Work"] },
          { ...newTask("20261205", "second"), subTaskList: [{ text: "needle", checked: false }] },
          { ...newTask("20261205", "quoted"), tags: ['a"b'] },
          { ...newTask("20261205", "accented"), tags: ["Épico"] }
        ]
      },
      customLists: [], repeatingEvents: {}, eventDates: {}
    }));
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "milk" })).toEqual([
      { listId: "20261205", index: 0, text: "Buy Milk", checked: false }
    ]);
    // Same contract as Rust: tags match by their real text, and case folding is
    // Unicode-wide on both sides.
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "WORK" })[0].text).toBe("ship it");
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: 'a"b' })[0].text).toBe("quoted");
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "épico" })[0].text).toBe("accented");
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "needle" })[0].text).toBe("second");
    // An untagged task must not match the empty tag list.
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "[]" })).toEqual([]);
    // The palette applies a 2-character floor; the backend matches any non-empty
    // query, because a lone `%` is a legitimate literal search.
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "m" }).length).toBeGreaterThan(0);
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "zzzz" })).toEqual([]);
    expect(browserBackend.call<SearchHit[]>("search_tasks", { query: "   " })).toEqual([]);
  });
});
