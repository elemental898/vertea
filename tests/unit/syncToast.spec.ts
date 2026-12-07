import { beforeEach, describe, expect, it, vi } from "vitest";

// The sync store talks to the Tauri backend; a fake keeps this a pure state test.
vi.mock("../../src/lib/db", () => ({
  isTauri: () => false,
  onDatabaseMutation: () => () => {},
  db: {
    syncLoadConfig: vi.fn(async () => ({ provider: "webdav", url: "https://dav.example.com", username: "u", password: "p" })),
    syncPush: vi.fn(async () => {}),
    syncPull: vi.fn(async () => ({ pushed: false, snapshot: null })),
    syncApply: vi.fn(async () => {}),
    syncSaveConfig: vi.fn(async () => {}),
    syncForget: vi.fn(async () => {})
  }
}));

const { toasts, dismissToast } = await import("../../src/stores/ui");
const { initSync, push, sync } = await import("../../src/stores/sync");

const config = { syncEnabled: true, syncOnChange: false, syncEveryMinutes: 0, syncOnClose: false } as never;

beforeEach(() => {
  // Remove toasts through the store, so its own bookkeeping stays consistent.
  for (const toast of [...toasts]) dismissToast(toast.id);
});

describe("sync toasts", () => {
  it("shows one spinner toast while running, not one per trigger", async () => {
    await initSync(config);
    // The browser build has no transport, so push fails; what matters here is
    // that two runs never produce two toasts.
    await Promise.all([push(), push()]);
    expect(toasts.length).toBe(1);
  });

  it("keeps a failed sync on screen until dismissed, with a Retry action", async () => {
    await initSync(config);
    await push();
    const [toast] = toasts;
    expect(toast.persistent).toBe(true);
    expect(toast.text).toBe("Sync failed");
    expect(toast.subText).toBe("Retry");
    expect(toast.busy).toBe(false);
  });

  it("replaces the spinner in place instead of stacking a second toast", async () => {
    await initSync(config);
    await push();
    const id = toasts[0].id;
    await push();
    expect(toasts.length).toBe(1);
    expect(toasts[0].id).toBe(id);
  });

  it("still reports a failure after the user closed the previous toast", async () => {
    await initSync(config);
    await push();
    // Closing the toast is the user's right; the next failure must not go to a
    // toast that no longer exists.
    dismissToast(toasts[0].id);
    expect(toasts.length).toBe(0);
    await push();
    expect(toasts.length).toBe(1);
    expect(toasts[0].text).toBe("Sync failed");
  });

  it("dismissing a persistent failure clears it, so the next run can show fresh", async () => {
    await initSync(config);
    await push();
    dismissToast(toasts[0].id);
    expect(toasts.length).toBe(0);
  });
});

describe("toast dismissal timing", () => {
  it("a persistent failure is not removed by the timer its busy state armed", async () => {
    vi.useFakeTimers();
    try {
      const { pushToast, updateToast, toasts: live } = await import("../../src/stores/ui");
      live.splice(0, live.length);
      const id = pushToast("Syncing…", { busy: true });
      updateToast(id, "Sync failed", { persistent: true, subText: "Retry" });
      vi.advanceTimersByTime(6000);
      expect(live.length).toBe(1);
      expect(live[0].text).toBe("Sync failed");
    } finally {
      vi.useRealTimers();
    }
  });
});
