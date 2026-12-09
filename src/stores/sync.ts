import { reactive } from "vue";
import { db, isTauri, onDatabaseMutation } from "../lib/db";
import { dismissToast, pushToast, toasts, updateToast } from "./ui";
import { i18n } from "../i18n";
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
/** The one sync toast on screen, so a burst of triggers does not stack them. */
let toastId: number | null = null;

/**
 * Mirror the run in the bottom-right stack: a spinner while it works, and a
 * toast that stays put with Retry when it fails. Success is quiet — the state
 * is already in Settings, and a toast for every background pull would be noise.
 */
function showSyncToast(): void {
  if (toastAlive()) {
    updateToast(toastId!, i18n.global.t("ui.syncToastActive"), { busy: true });
    return;
  }
  // The remembered toast may be gone because the user closed it; a stale id
  // would make the next failure update nothing and report itself to no one.
  toastId = pushToast(i18n.global.t("ui.syncToastActive"), { busy: true });
}

function clearSyncToast(): void {
  if (toastId !== null) dismissToast(toastId);
  toastId = null;
}

/** True when the toast on screen is still the one this module owns. */
function toastAlive(): boolean {
  return toastId !== null && toasts.some((toast) => toast.id === toastId);
}

function failSyncToast(): void {
  const retry = () => {
    clearSyncToast();
    void pull();
  };
  if (toastAlive()) {
    updateToast(toastId!, i18n.global.t("ui.syncToastFailed"), {
      subText: i18n.global.t("ui.retry"),
      onSubText: retry,
      persistent: true
    });
    return;
  }
  toastId = pushToast(i18n.global.t("ui.syncToastFailed"), {
    subText: i18n.global.t("ui.retry"),
    onSubText: retry,
    persistent: true
  });
}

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
    try {
      credentials = await db.syncLoadConfig();
    } catch (error) {
      // A missing or unreadable credentials file means "not configured"; it is
      // not a crash, and both call sites fire this without awaiting it.
      sync.lastError = syncErrorMessage(error);
      sync.configured = false;
      sync.state = "off";
      return;
    }
  }
  // Dropbox was removed as a provider; a credentials file written by an older
  // build must read as "not configured" instead of failing on every tick.
  if (credentials && !["nextcloud", "webdav"].includes(credentials.provider)) credentials = null;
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

/**
 * Push local data up. Used by the wizard, the change debounce and the repair.
 *
 * The desktop backend saves the remote file it replaces before uploading, so a
 * push never destroys the only copy of another device's data.
 */
export async function push(): Promise<boolean> {
  if (!credentials || running) return false;
  running = true;
  sync.state = "syncing";
  sync.lastError = null;
  showSyncToast();
  try {
    if (!isTauri()) {
      // No transport in the browser build: report that honestly instead of
      // claiming a push that cannot happen.
      throw new Error(i18n.global.t("sync.errorNoTransport"));
    }
    await db.syncPush(credentials, stampNow(), deviceId());
    markSynced("push");
    clearSyncToast();
    return true;
  } catch (error) {
    sync.state = "error";
    sync.lastError = syncErrorMessage(error);
    failSyncToast();
    return false;
  } finally {
    running = false;
  }
}

/** True when the last failure was a remote file that failed validation. */
export function remoteDamaged(): boolean {
  return isRemoteDamage(sync.lastError);
}

/**
 * Pull from the remote and, when it wins, import it.
 *
 * A pull that imports replaces the database under the running app. The stores
 * in memory still hold the old data, and the next edit would write it straight
 * back over the import, so the page reloads to pick up what arrived. Only a
 * reload covers everything — every day list, custom lists, categories,
 * recurring events and settings — without a refresh path that can miss one.
 */
export async function pull(): Promise<"pulled" | "pushed" | "unchanged" | "failed"> {
  if (!credentials || running) return "unchanged";
  running = true;
  sync.state = "syncing";
  sync.lastError = null;
  showSyncToast();
  try {
    // The web build has no transport. Reporting "unchanged" here made a sync
    // that never happened look successful (the wizard closed silently); fail
    // the same way `push` does so the user is told.
    if (!isTauri()) {
      sync.state = "error";
      sync.lastError = i18n.global.t("sync.errorNoTransport");
      failSyncToast();
      return "failed";
    }
    const result = await db.syncPull(credentials, stampNow(), deviceId());
    if (result.pushed) {
      markSynced("push");
      clearSyncToast();
      return "pushed";
    }
    if (!result.snapshot) {
      markSynced("pull");
      clearSyncToast();
      return "unchanged";
    }
    const check = validateSnapshot(result.snapshot);
    if (!check.ok) {
      sync.state = "error";
      sync.lastError = check.reason ?? "sync.errorNotSnapshot";
      failSyncToast();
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
    markSynced("pull");
    // The page is about to reload; leaving a spinner would flash it again on
    // the way out.
    clearSyncToast();
    window.location.reload();
    return "pulled";
  } catch (error) {
    sync.state = "error";
    sync.lastError = syncErrorMessage(error);
    failSyncToast();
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
  sync.lastError = null;
  clearSyncToast();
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
