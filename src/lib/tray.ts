import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./db";

export async function syncTrayMenu(openLabel: string, quitLabel: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_tray_menu", { open: openLabel, quit: quitLabel });
}

export async function applyTrayIcon(dark: boolean): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_tray_icon", { dark });
}
