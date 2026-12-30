import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function CommandPalette({
  commands,
  close,
}: {
  commands: {
    label: string;
    shortcut?: string;
    run: () => void;
    disabled?: boolean;
  }[];
  close: () => void;
}) {
  const { t } = useTranslation("common");
  const ref = useRef<HTMLDialogElement>(null);

  const [query, setQuery] = useState("");
  const filtered = commands.filter((c) =>
    c.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector("input")?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="editor-help"
      aria-label={t("search")}
      onCancel={close}
    >
      <div className="layer-heading">
        <h2>{t("search")}</h2>
        <button type="button" aria-label={t("closeSearch")} onClick={close}>
          ✕
        </button>
      </div>
      <input
        type="search"
        placeholder={t("search")}
        aria-label={t("search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            filtered.length &&
            !filtered[0].disabled
          ) {
            event.preventDefault();
            close();
            filtered[0].run();
          }
        }}
      />
      <div className="command-list">
        {filtered.map((c) => (
          <button
            type="button"
            key={c.label}
            disabled={c.disabled}
            onClick={() => {
              close();
              c.run();
            }}
          >
            {c.label}
            <kbd>{c.shortcut}</kbd>
          </button>
        ))}
        {!filtered.length && <p>{t("noResult")}</p>}
      </div>
    </dialog>
  );
}
