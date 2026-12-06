import { describe, expect, it } from "vitest";
import {
  deviceId,
  mergeSnapshot,
  normalizeProviderUrl,
  parseConfig,
  validateSnapshot
} from "../../src/lib/syncCore";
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
