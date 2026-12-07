import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, deviceId, isRemoteDamage, mergeSnapshot, normalizeProviderUrl, parseConfig, validateSnapshot } from "../../src/lib/syncCore";
import type { Config } from "../../src/types";

const baseConfig = { lastDayOpened: "20261205", firstTimeOpen: false, version: "3.2.0", darkTheme: true, language: "en" } as unknown as Config;

/** Every section `export_backup` writes; importing clears all of them first. */
const fullSnapshot = (extra: Record<string, unknown> = {}) => ({
  config: "{}",
  customTodoListIds: "[]",
  categories: [],
  todoLists: { "20261205": [{ text: "a" }] },
  repeating_events: {},
  repeating_events_by_date: {},
  vertea: { schema: 3 },
  ...extra
});

describe("validateSnapshot", () => {
  it("accepts a complete snapshot", () => {
    expect(validateSnapshot(fullSnapshot()).ok).toBe(true);
  });

  it("rejects a snapshot missing any section, since importing clears them all", () => {
    for (const section of ["customTodoListIds", "categories", "repeating_events", "repeating_events_by_date"]) {
      const partial = fullSnapshot();
      delete (partial as Record<string, unknown>)[section];
      expect(validateSnapshot(partial).ok, section).toBe(false);
    }
  });

  it("rejects a config that is not an object or JSON object", () => {
    for (const config of [5, [], true, "", "not json", "null"]) {
      expect(validateSnapshot(fullSnapshot({ config })).ok, String(config)).toBe(false);
    }
  });

  it("rejects anything that is not an object", () => {
    expect(validateSnapshot(null).ok).toBe(false);
    expect(validateSnapshot("nope").ok).toBe(false);
    expect(validateSnapshot([]).ok).toBe(false);
  });

  it("rejects truncated uploads", () => {
    expect(validateSnapshot({ todoLists: {} }).ok).toBe(false);
    expect(validateSnapshot({ config: "{}" }).ok).toBe(false);
    expect(validateSnapshot(fullSnapshot({ todoLists: [] })).ok).toBe(false);
  });

  it("rejects malformed tasks rather than importing half a database", () => {
    expect(validateSnapshot(fullSnapshot({ todoLists: { "1": { text: "x" } } })).ok).toBe(false);
    expect(validateSnapshot(fullSnapshot({ todoLists: { "1": [{ checked: true }] } })).ok).toBe(false);
  });
});

describe("mergeSnapshot", () => {
  it("keeps device-local settings from the local machine", () => {
    const remote = { config: JSON.stringify({ darkTheme: false, language: "pl", lastDayOpened: "20000101" }), todoLists: {} };
    const merged = mergeSnapshot({}, remote, baseConfig);
    const config = parseConfig(merged.config)!;
    expect(config.lastDayOpened).toBe("20261205");
    expect(config.firstTimeOpen).toBe(false);
    expect(config.darkTheme).toBe(false);
    expect(config.language).toBe("pl");
  });

  it("keeps the remote data and meta", () => {
    const remote = { config: "{}", todoLists: { "20261205": [{ text: "from remote" }] }, vertea: { schema: 2 } };
    const merged = mergeSnapshot({ vertea: { syncStamp: 5 } }, remote, baseConfig);
    const lists = merged.todoLists as Record<string, { text: string }[]>;
    const meta = merged.vertea as Record<string, unknown>;
    expect(lists["20261205"][0].text).toBe("from remote");
    expect(meta.schema).toBe(2);
    expect(meta.syncStamp).toBe(5);
  });
});

describe("provider URLs", () => {
  it("turns an instance URL into the Nextcloud files root", () => {
    expect(normalizeProviderUrl("nextcloud", "https://box.example.com/cloud/", "me")).toBe(
      "https://box.example.com/cloud/remote.php/dav/files/me"
    );
    expect(normalizeProviderUrl("nextcloud", "https://box.example.com/cloud", "me")).toBe(
      "https://box.example.com/cloud/remote.php/dav/files/me"
    );
  });

  it("leaves a full WebDAV URL alone", () => {
    const full = "https://box.example.com/cloud/remote.php/dav/files/me/Vertea";
    expect(normalizeProviderUrl("nextcloud", `${full}/`, "me")).toBe(full);
  });

  it("does not append a user path for generic WebDAV", () => {
    expect(normalizeProviderUrl("webdav", "https://dav.example.com/vertea/", "me")).toBe("https://dav.example.com/vertea");
  });

  it("passes Dropbox through untouched", () => {
    expect(normalizeProviderUrl("dropbox", "", "")).toBe("");
  });
});

describe("deviceId", () => {
  it("is stable across calls", () => {
    localStorage.clear();
    const first = deviceId();
    expect(deviceId()).toBe(first);
  });
});

describe("isRemoteDamage", () => {
  it("recognises a file that is not a snapshot and points at repair", () => {
    expect(isRemoteDamage("the remote snapshot is not valid JSON")).toBe(true);
    expect(isRemoteDamage("the remote snapshot is incomplete (no lists)")).toBe(true);
    expect(isRemoteDamage("The remote file is not a Vertea backup.")).toBe(true);
  });

  it("never offers to overwrite for a transport or auth problem", () => {
    const transient = [
      "unauthorized",
      "forbidden",
      "not found",
      "timed out",
      "connection refused",
      "dns error",
      null,
      undefined,
      ""
    ];
    for (const message of transient) expect(isRemoteDamage(message)).toBe(false);
  });
});

describe("nextcloud URL destinations", () => {
  it("writes into the files root when only the instance is given", () => {
    expect(normalizeProviderUrl("nextcloud", "https://box.etwan.com/cloud", "me")).toBe(
      "https://box.etwan.com/cloud/remote.php/dav/files/me"
    );
  });

  it("honours a folder named in the address", () => {
    // The bug the user hit: naming a folder must actually place the file there.
    expect(normalizeProviderUrl("nextcloud", "https://box.etwan.com/cloud/Vertea", "me")).toBe(
      "https://box.etwan.com/cloud/remote.php/dav/files/me/Vertea"
    );
  });

  it("keeps an explicitly given files path", () => {
    expect(
      normalizeProviderUrl("nextcloud", "https://box.etwan.com/cloud/remote.php/dav/files/me/Vertea", "me")
    ).toBe("https://box.etwan.com/cloud/remote.php/dav/files/me/Vertea");
  });
});

describe("validateSnapshot schema guard", () => {
  const base = () => fullSnapshot({ todoLists: {} });

  it("accepts a snapshot from this schema", () => {
    expect(validateSnapshot(base()).ok).toBe(true);
  });

  it("accepts one written before schema numbers were recorded", () => {
    const older = base();
    delete (older.vertea as { schema?: number }).schema;
    expect(validateSnapshot(older).ok).toBe(true);
  });

  it("refuses a snapshot from a newer build rather than dropping its data", () => {
    const newer = base();
    newer.vertea.schema = SCHEMA_VERSION + 1;
    expect(validateSnapshot(newer)).toEqual({ ok: false, reason: "sync.errorNewerSchema" });
  });
});

describe("URL normalisation double-encoding", () => {
  it("keeps an already percent-encoded folder intact", () => {
    expect(normalizeProviderUrl("nextcloud", "https://host/cloud/My%20Folder", "alice")).toBe(
      "https://host/cloud/remote.php/dav/files/alice/My%20Folder"
    );
  });

  it("encodes a folder the user typed with a raw space", () => {
    expect(normalizeProviderUrl("nextcloud", "https://host/cloud/My Folder/Sub", "alice")).toBe(
      "https://host/cloud/remote.php/dav/files/alice/My%20Folder/Sub"
    );
  });

  it("leaves the user's files path alone", () => {
    expect(normalizeProviderUrl("nextcloud", "https://box.etwan.com/cloud/remote.php/dav/files/me", "me")).toBe(
      "https://box.etwan.com/cloud/remote.php/dav/files/me"
    );
  });
});
