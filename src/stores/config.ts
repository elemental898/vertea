import { reactive, watch } from "vue";
import type { Config } from "../types";
import { db } from "../lib/db";
import { i18n } from "../i18n";

export const config = reactive<Config>({} as Config);
let loaded = false;

export function applyTheme(): void {
  document.documentElement.classList.toggle("dark", !!config.darkTheme);
  document.documentElement.style.setProperty("--app-zoom", `${config.zoom ?? 100}%`);
}

export async function loadConfig(): Promise<void> {
  Object.assign(config, await db.getConfig());
  i18n.global.locale.value = config.language as never;
  applyTheme();
  loaded = true;
  watch(
    () => config.darkTheme,
    () => applyTheme()
  );
}

export function updateConfig<K extends keyof Config>(key: K, value: Config[K]): void {
  config[key] = value;
  if (key === "language") i18n.global.locale.value = value as never;
  if (loaded) void db.saveConfig(JSON.parse(JSON.stringify(config)) as Config);
}

export function saveConfig(): void {
  if (loaded) void db.saveConfig(JSON.parse(JSON.stringify(config)) as Config);
}
