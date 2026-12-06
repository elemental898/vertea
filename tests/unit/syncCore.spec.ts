import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, deviceId, isRemoteDamage, mergeSnapshot, normalizeProviderUrl, parseConfig, validateSnapshot } from "../../src/lib/syncCore";
import type { Config } from "../../src/types";

const baseConfig = { lastDayOpened: "20261205", firstTimeOpen: false, version: "3.2.0", darkTheme: true, language: "en" } as unknown as Config;

describe("validateSnapshot", () => {
  it("accepts a complete snapshot", () => {
    const snapshot = { config: "{}", todoLists: { "20261205": [{ text: "a" }] }, categories: [] };
    expect(validateSnapshot(snapshot).ok).toBe(true);
  });

  it("rejects anything that is not an object", () => {
    expect(validateSnapshot(null).ok).toBe(false);
    expect(validateSnapshot("nope").ok).toBe(false);
    expect(validateSnapshot([]).ok).toBe(false);
  });

  it("rejects truncated uploads", () => {
    expect(validateSnapshot({ todoLists: {} }).ok).toBe(false);
    expect(validateSnapshot({ config: "{}" }).ok).toBe(false);
    expect(validateSnapshot({ config: "{}", todoLists: [] }).ok).toBe(false);
  });

  it("rejects malformed tasks rather than importing half a database", () => {
    expect(validateSnapshot({ config: "{}", todoLists: { "1": { text: "x" } } }).ok).toBe(false);
    expect(validateSnapshot({ config: "{}", todoLists: { "1": [{ checked: true }] } }).ok).toBe(false);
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
  const base = () => ({ config: "{}", todoLists: {}, vertea: { schema: 3 } });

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
