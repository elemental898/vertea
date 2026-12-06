import { reactive } from "vue";
import { db, isTauri, onDatabaseMutation } from "../lib/db";
import { deviceId, isRemoteDamage, mergeSnapshot, normalizeProviderUrl, validateSnapshot } from "../lib/syncCore";
import type { Config, SyncConfig, Task, TaskTimer } from "../types";

/**
 * Client side of sync.
 *
 * Timing policy, all driven by `config`:
 * - `syncOnChange` — a local write schedules a push, debounced so a burst of
 *   edits becomes one request.
 * - `syncEveryMinutes` — a pull on an interval keeps several devices current.
 * - `syncOnClose` — Rust pushes the final state when the window closes.
 *
 * A pull that finds a newer remote replaces local data. That is destructive, so
 * Rust writes `backups/vertea-pre-sync-<time>.json` first and the store refuses
 * any payload that does not validate.
 */

export type SyncState = "off" | "idle" | "syncing" | "error";

export const sync = reactive({
  state: "off" as SyncState,
  enabled: false,
  configured: false,
  lastSyncedAt: null as number | null,
  lastError: null as string | null,
  /** "never" | "push" | "pull" — what the last successful run did. */
  lastDirection: null as "push" | "pull" | null
});

const PUSH_DEBOUNCE_MS = 4000;
let debounce: ReturnType<typeof setTimeout> | undefined;
let interval: ReturnType<typeof setInterval> | undefined;
let unsubscribe: (() => void) | null = null;
let running = false;
let credentials: SyncConfig | null = null;
/** Settings live in the store; the sync module only needs the trigger flags. */
let settings: Config | null = null;

const lastSyncedKey = "vertea.lastSyncedAt";

export function stampNow(): number {
  return Date.now();
}

export function syncErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}

/** Load credentials and wire the triggers. Safe to call more than once. */
export async function initSync(current: Config): Promise<void> {
  settings = current;
  sync.enabled = !!current.syncEnabled;
  if (!sync.enabled) {
    teardown();
    return;
  }
  if (!credentials) {
    credentials = await db.syncLoadConfig();
  }
  sync.configured = !!credentials;
  if (!credentials) {
    sync.state = "off";
    return;
  }
  sync.lastSyncedAt = Number(localStorage.getItem(lastSyncedKey)) || null;
  subscribe();
  scheduleInterval();
  sync.state = "idle";
}

export async function saveCredentials(next: SyncConfig): Promise<void> {
  const normalized: SyncConfig = {
    ...next,
    url: normalizeProviderUrl(next.provider, next.url, next.username)
  };
  await db.syncSaveConfig(normalized);
  credentials = normalized;
  sync.configured = true;
  sync.lastError = null;
}

/**
 * Replace a remote snapshot that failed validation.
 *
 * The corruption strategy is "detect, keep local, let the user decide". This is
 * that decision: upload this device's known-good data over the damaged file.
 * It is deliberately explicit — never automatic — because overwriting somebody
 * else's data is not something a background sync may decide on its own.
 */
export async function repair(): Promise<boolean> {
  if (!credentials || running) return false;
  running = true;
  sync.state = "syncing";
  sync.lastError = null;
  try {
    await db.syncPush(credentials, stampNow(), deviceId());
    markSynced("push");
    return true;
  } catch (error) {
    sync.state = "error";
    sync.lastError = syncErrorMessage(error);
    return false;
  } finally {
    running = false;
  }
}

export function currentCredentials(): SyncConfig | null {
  return credentials;
}

export async function testConnection(next: SyncConfig): Promise<string[]> {
  return db.syncTest({ ...next, url: normalizeProviderUrl(next.provider, next.url, next.username) });
}

function subscribe(): void {
  if (unsubscribe) return;
  unsubscribe = onDatabaseMutation(() => {
    if (!settings?.syncOnChange) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => void push(), PUSH_DEBOUNCE_MS);
  });
}

function scheduleInterval(): void {
  if (interval) clearInterval(interval);
  const minutes = Math.max(1, settings?.syncEveryMinutes ?? 15);
  interval = setInterval(() => void pull(), minutes * 60_000);
}

export function teardown(): void {
  clearTimeout(debounce);
  clearInterval(interval);
  debounce = undefined;
  interval = undefined;
  unsubscribe?.();
  unsubscribe = null;
  sync.state = "off";
}

/** Push local data up. Used by the wizard and the change debounce. */
export async function push(): Promise<boolean> {
  if (!credentials || running) return false;
  running = true;
  sync.state = "syncing";
  sync.lastError = null;
  try {
    await db.syncPush(credentials, stampNow(), deviceId());
    markSynced("push");
    return true;
  } catch (error) {
    sync.state = "error";
    sync.lastError = syncErrorMessage(error);
    return false;
  } finally {
    running = false;
  }
}

/**
 * Pull from the remote and, when it wins, import it.
 *
 * `apply` is injected because importing means reloading every store in the app;
 * the caller owns that refresh while this module owns the decision.
 */
/** True when the last failure was a remote file that failed validation. */
export function remoteDamaged(): boolean {
  return isRemoteDamage(sync.lastError);
}

export async function pull(apply?: (snapshot: Record<string, unknown>) => Promise<void> | void): Promise<"pulled" | "pushed" | "unchanged" | "failed"> {
  if (!credentials || running) return "unchanged";
  running = true;
  sync.state = "syncing";
  sync.lastError = null;
  try {
    // The web build has no transport: nothing to pull from, nothing to merge.
    if (!isTauri()) {
      markSynced("pull");
      return "unchanged";
    }
    const result = await db.syncPull(credentials, stampNow(), deviceId());
    if (result.pushed) {
      markSynced("push");
      return "pushed";
    }
    if (!result.snapshot) {
      markSynced("pull");
      return "unchanged";
    }
    const check = validateSnapshot(result.snapshot);
    if (!check.ok) {
      sync.state = "error";
      sync.lastError = check.reason ?? "sync.errorNotSnapshot";
      return "failed";
    }
    const merged = mergeSnapshot({}, result.snapshot, settings as Config);
    await db.syncApply(merged);
    // Push the merged result straight back: device-local settings and the import
    // itself are now the newest write, so a second device pulls them, not the
    // stale remote.
    try {
      await db.syncPush(credentials, stampNow(), deviceId());
    } catch {
      // A failed post-import push must not undo a successful import; the
      // interval and change triggers retry.
    }
    if (apply) await apply(merged);
    markSynced("pull");
    return "pulled";
  } catch (error) {
    sync.state = "error";
    sync.lastError = syncErrorMessage(error);
    return "failed";
  } finally {
    running = false;
  }
}

function markSynced(direction: "push" | "pull"): void {
  const now = Date.now();
  sync.lastSyncedAt = now;
  sync.lastDirection = direction;
  sync.state = "idle";
  sync.lastError = null;
  localStorage.setItem(lastSyncedKey, String(now));
}

/** Called when the configuration changes so triggers follow the new settings. */
export function reconfigure(next: Config): void {
  const wasEnabled = sync.enabled;
  settings = next;
  sync.enabled = !!next.syncEnabled;
  if (!sync.enabled) {
    teardown();
    return;
  }
  if (!wasEnabled) void initSync(next);
  else scheduleInterval();
}

/** Unpair: remove the remote snapshot and forget the credentials. */
export async function unpair(): Promise<void> {
  if (credentials) {
    try {
      await db.syncForget(credentials);
    } catch (error) {
      sync.lastError = syncErrorMessage(error);
    }
  }
  credentials = null;
  sync.configured = false;
  localStorage.removeItem(lastSyncedKey);
  sync.lastSyncedAt = null;
  sync.lastDirection = null;
  teardown();
}

/** Expose the timer maths so the wizard can show a live elapsed counter on a task. */
export function elapsedMs(timer: TaskTimer | null, now = Date.now()): number {
  if (!timer) return 0;
  return timer.accumulated + (timer.running ? Math.max(0, now - timer.startedAt) : 0);
}

/** Tasks are reloaded wholesale after a pull; this keeps list ids in sync. */
export function listIdsOf(snapshot: Record<string, unknown>): string[] {
  const lists = snapshot.todoLists;
  if (!lists || typeof lists !== "object") return [];
  return Object.keys(lists as Record<string, Task[]>);
}
