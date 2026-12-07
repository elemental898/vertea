import type { Config, SyncConfig } from "../types";

/**
 * Pure sync logic: everything here is testable without a network or a database.
 *
 * The transport lives in Rust (`src-tauri/src/sync.rs`); this module decides
 * what a snapshot means — which side wins, whether a payload is safe to import,
 * and how a provider's credentials turn into a folder URL.
 */

/** Required top-level sections of a sync snapshot, in import order. */
export const SNAPSHOT_SECTIONS = ["config", "customTodoListIds", "categories", "todoLists", "repeating_events", "repeating_events_by_date"] as const;

/** Settings a device must never receive from another device. */
const DEVICE_LOCAL_SETTINGS: (keyof Config)[] = ["lastDayOpened", "firstTimeOpen", "version"];

/** Mirrors `SCHEMA_VERSION` in `src-tauri/src/db.rs`. */
export const SCHEMA_VERSION = 3;

export interface ValidationResult {
  ok: boolean;
  /** Key of the i18n string explaining the failure, when `ok` is false. */
  reason?: string;
}

/**
 * Is this payload a Vertea snapshot we may import?
 *
 * A truncated upload, a stray Dropbox file or a half-written JSON blob must all
 * fail here rather than in the database layer: importing replaces everything.
 */
export function validateSnapshot(snapshot: unknown): ValidationResult {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return { ok: false, reason: "sync.errorNotSnapshot" };
  }
  const data = snapshot as Record<string, unknown>;
  // Importing clears every table first, so a payload missing a section would
  // silently erase it. Each one has to be present and of the right shape.
  for (const section of SNAPSHOT_SECTIONS) {
    if (data[section] === undefined || data[section] === null) {
      return { ok: false, reason: section === "config" ? "sync.errorNoSettings" : "sync.errorIncomplete" };
    }
  }
  const config = parseConfig(data.config);
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return { ok: false, reason: "sync.errorNoSettings" };
  }
  if (!data.todoLists || typeof data.todoLists !== "object" || Array.isArray(data.todoLists)) {
    return { ok: false, reason: "sync.errorNoLists" };
  }
  // A snapshot written by a newer build may carry data this one does not know
  // how to store. Importing it would drop that data on the next push, so the
  // file is refused instead — the user is told to update the older device.
  const schema = metaOf(data).schema;
  if (schema !== undefined && (typeof schema !== "number" || !Number.isInteger(schema) || schema < 1)) {
    return { ok: false, reason: "sync.errorNotSnapshot" };
  }
  if (typeof schema === "number" && schema > SCHEMA_VERSION) {
    return { ok: false, reason: "sync.errorNewerSchema" };
  }
  for (const [listId, tasks] of Object.entries(data.todoLists as Record<string, unknown>)) {
    if (!Array.isArray(tasks)) return { ok: false, reason: "sync.errorListShape" };
    for (const task of tasks) {
      if (!task || typeof task !== "object" || typeof (task as { text?: unknown }).text !== "string") {
        return { ok: false, reason: "sync.errorTaskShape" };
      }
      void listId;
    }
  }
  return { ok: true };
}

/**
 * Merge a remote snapshot into the local one.
 *
 * Whole-snapshot last-writer-wins: the format has no per-item clocks, and
 * inventing one would be a much bigger, riskier feature than 3.2.0 needs.
 * Device-local settings stay put so two machines do not fight over "last day
 * opened" or the first-run wizard.
 */
export function mergeSnapshot(local: Record<string, unknown>, remote: Record<string, unknown>, localSettings: Config): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...remote };
  const config: Record<string, unknown> = { ...(parseConfig(remote.config) ?? {}) };
  for (const key of DEVICE_LOCAL_SETTINGS) config[key] = localSettings[key];
  merged.config = JSON.stringify(config);
  merged.vertea = { ...metaOf(local), ...metaOf(remote) };
  return merged;
}

function metaOf(snapshot: Record<string, unknown>): Record<string, unknown> {
  const meta = snapshot.vertea;
  return meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
}

export function parseConfig(raw: unknown): Config | null {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Config;
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === "object") return raw as Config;
  return null;
}

/** Stable per-install id, created once and kept in localStorage. */
export function deviceId(): string {
  const key = "vertea.deviceId";
  const existing = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  if (existing) return existing;
  const created = `dev-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  if (typeof localStorage !== "undefined") localStorage.setItem(key, created);
  return created;
}

/**
 * Turn wizard input into the folder URL the transports expect.
 *
 * Nextcloud's WebDAV root is `https://host/remote.php/dav/files/<user>/`; a user
 * pasting the instance URL, the folder URL, or the full WebDAV URL should all end
 * at the same place.
 */
export function normalizeProviderUrl(provider: SyncConfig["provider"], input: string, username: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed) return trimmed;
  if (provider === "dropbox") return trimmed;
  if (provider === "nextcloud") {
    if (trimmed.includes("/remote.php/dav")) return trimmed;
    // A Nextcloud address is `<instance>/remote.php/dav/files/<user>`. Anything
    // past the instance root is a folder inside the user's files, so it must
    // come *after* the files root — otherwise the path points at nothing and
    // the file silently lands somewhere unintended.
    const parsed = splitNextcloudAddress(trimmed);
    if (parsed) {
      const user = encodeURIComponent(username.trim());
      const folder = parsed.folder ? `/${parsed.folder}` : "";
      return `${parsed.root}/remote.php/dav/files/${user}${folder}`;
    }
    return `${trimmed}/remote.php/dav/files/${encodeURIComponent(username.trim())}`;
  }
  return trimmed;
}

/**
 * Whether a sync failure means the remote file itself is unusable (as opposed
 * to unreachable, unauthorised, or a full disk). Only that case offers the
 * overwrite repair, so a network blip never invites the user to destroy a file.
 */
export function isRemoteDamage(message: string | null | undefined): boolean {
  if (!message) return false;
  return /not valid JSON|incomplete|not a Vertea backup|damaged/i.test(message);
}

/**
 * Split a Nextcloud instance address into its origin+install root and an
 * optional folder inside the user's files.
 *
 * `<origin>/cloud`                → root `<origin>/cloud`, no folder
 * `<origin>/cloud/Vertea`         → root `<origin>/cloud`, folder `Vertea`
 * `<origin>/cloud/Vertea/Sub`     → folder `Vertea/Sub`
 * `<origin>`                      → root `<origin>`
 */
function splitNextcloudAddress(value: string): { root: string; folder: string } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const segments = url.pathname.split("/").filter(Boolean);
  // The instance may be installed in a subdirectory (`/cloud`); without a way
  // to tell, treat the first segment as the install root only when it is a
  // known Nextcloud one, otherwise keep the whole path as the root.
  const knownRoots = new Set(["cloud", "nextcloud", "nc"]);
  const rootIndex = segments.length && knownRoots.has(segments[0].toLowerCase()) ? 0 : -1;
  const rootSegments = rootIndex === 0 ? segments.slice(0, 1) : [];
  const folderSegments = segments.slice(rootSegments.length);
  const root = `${url.origin}${rootSegments.length ? `/${rootSegments.join("/")}` : ""}`;
  return { root, folder: folderSegments.map(encodeSegment).join("/") };
}

/**
 * Encode one path segment without double-encoding. A URL parsed from user text
 * arrives already encoded ("My%20Folder"), and encoding that again yields
 * "My%2520Folder" — a folder that does not exist.
 */
function encodeSegment(segment: string): string {
  try {
    return encodeURIComponent(decodeURIComponent(segment));
  } catch {
    return encodeURIComponent(segment);
  }
}

/** Providers the wizard offers, in the order it offers them. */
export const SYNC_PROVIDERS: { id: SyncConfig["provider"]; label: string; hint: string; needsUsername: boolean }[] = [
  { id: "nextcloud", label: "Nextcloud", hint: "sync.providerNextcloudHint", needsUsername: true },
  { id: "webdav", label: "WebDAV", hint: "sync.providerWebdavHint", needsUsername: true },
  { id: "dropbox", label: "Dropbox", hint: "sync.providerDropboxHint", needsUsername: false }
];
