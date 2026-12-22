import { useTranslation } from "react-i18next";
import { chooseLanguage } from "./index";
export function LanguagePicker() {
  const { t, i18n } = useTranslation();
  return (
    <label className="language-picker">
      <span aria-hidden="true">{i18n.language.toUpperCase()} ▾</span>
      <select
        aria-label={t("language")}
        value={i18n.language}
        onChange={(e) =>
          chooseLanguage(e.currentTarget.value === "ru" ? "ru" : "en")
        }
      >
        <option value="en" lang="en">
          English
        </option>
        <option value="ru" lang="ru">
          Русский
        </option>
      </select>
    </label>
  );
}
