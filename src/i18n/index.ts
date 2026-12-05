import { createI18n } from "vue-i18n";
import en from "./locales/en.json";

export const messages: Record<string, any> = { en };

const loaders: Record<string, () => Promise<{ default: any }>> = {
  es: () => import("./locales/es.json"),
  fr: () => import("./locales/fr.json"),
  de: () => import("./locales/de.json"),
  it: () => import("./locales/it.json"),
  pt: () => import("./locales/pt.json"),
  ru: () => import("./locales/ru.json"),
  hi: () => import("./locales/hi.json"),
  ja: () => import("./locales/ja.json"),
  pl: () => import("./locales/pl.json"),
  ar: () => import("./locales/ar.json"),
  ko: () => import("./locales/ko.json"),
  zh_cn: () => import("./locales/zh-CN.json"),
  zh_tw: () => import("./locales/zh-TW.json"),
  uk: () => import("./locales/uk.json"),
  tr: () => import("./locales/tr.json"),
  vi: () => import("./locales/vi.json"),
  he: () => import("./locales/he.json")
};

export const supportedLocales = ["en", ...Object.keys(loaders)];

export const i18n = createI18n({
  legacy: false,
  locale: "en",
  fallbackLocale: "en",
  messages
});

/** Load a locale chunk on demand; English is always bundled. */
export async function setLocale(locale: string): Promise<void> {
  const code = locale === "en" || loaders[locale] ? locale : "en";
  if (!messages[code]) {
    messages[code] = (await loaders[code]()).default;
    i18n.global.setLocaleMessage(code, messages[code] as never);
  }
  i18n.global.locale.value = code as never;
}
