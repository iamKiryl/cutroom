import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { chooseLanguage } from "./index";

const languages = [
  ["en", "English"],
  ["ru", "Русский"],
] as const;
export function LanguagePicker() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<(HTMLButtonElement | null)[]>([]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    options.current
      .find((b) => b?.lang === i18n.language)
      ?.focus({ preventScroll: true });
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open, i18n.language]);
  return (
    <div className="language-picker" ref={root}>
      <button
        type="button"
        className="language-trigger"
        ref={trigger}
        aria-label={t("language")}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {i18n.language.toUpperCase()}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path
            d="M2 3.5 5 6.5 8 3.5"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </button>
      {open && (
        <div className="language-menu" role="menu" aria-label={t("language")}>
          {languages.map(([code, name], i) => (
            <button
              type="button"
              key={code}
              ref={(node) => {
                options.current[i] = node;
              }}
              tabIndex={-1}
              role="menuitemradio"
              lang={code}
              aria-checked={code === i18n.language}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  close();
                }
                if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
                  e.preventDefault();
                  e.stopPropagation();
                  const next =
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? languages.length - 1
                        : (i +
                            (e.key === "ArrowUp" ? -1 : 1) +
                            languages.length) %
                          languages.length;
                  options.current[next]?.focus();
                }
              }}
              onClick={() => {
                chooseLanguage(code);
                close();
              }}
            >
              {name}
              {code === i18n.language && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 14 14"
                  aria-hidden="true"
                >
                  <path
                    d="m2 7 3 3 7-7"
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
