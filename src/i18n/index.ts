import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { detectLanguage, type Language, resources } from "./resources";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: typeof resources.en;
    strictKeyChecks: true;
  }
}
const key = "cutroom:language";
function initial() {
  let saved = null;
  try {
    saved = localStorage.getItem(key);
  } catch {}
  return detectLanguage(
    saved,
    navigator.languages?.length ? navigator.languages : [navigator.language],
  );
}
i18n.on("languageChanged", (lng) => {
  document.documentElement.lang = lng;
});
void i18n.use(initReactI18next).init({
  resources,
  lng: initial(),
  fallbackLng: "en",
  defaultNS: "common",
  supportedLngs: ["en", "ru"],
  initAsync: false,
  interpolation: { escapeValue: false },
});
export function chooseLanguage(language: Language) {
  void i18n.changeLanguage(language);
  try {
    localStorage.setItem(key, language);
  } catch {}
}
export default i18n;
