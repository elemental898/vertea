import { createI18n } from "vue-i18n";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import de from "./locales/de.json";
import it from "./locales/it.json";
import pt from "./locales/pt.json";
import ru from "./locales/ru.json";
import hi from "./locales/hi.json";
import ja from "./locales/ja.json";
import pl from "./locales/pl.json";
import ar from "./locales/ar.json";
import ko from "./locales/ko.json";
import zhCn from "./locales/zh-CN.json";
import zhTw from "./locales/zh-TW.json";
import uk from "./locales/uk.json";
import tr from "./locales/tr.json";
import vi from "./locales/vi.json";
import he from "./locales/he.json";

export const messages = {
  en,
  es,
  fr,
  de,
  it,
  pt,
  ru,
  hi,
  ja,
  pl,
  ar,
  ko,
  zh_cn: zhCn,
  zh_tw: zhTw,
  uk,
  tr,
  vi,
  he
};

export const supportedLocales = Object.keys(messages);

export const i18n = createI18n({
  legacy: false,
  locale: "en",
  fallbackLocale: "en",
  messages
});
