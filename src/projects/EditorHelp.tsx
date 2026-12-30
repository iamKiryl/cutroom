import type { PlayerRef } from "@remotion/player";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createLayer, keepInFrame, type Layer } from "../video/layers";
import ProjectPlayer from "../video/ProjectPlayer";

function Practice() {
  const { t } = useTranslation("common");
  const { t: editor } = useTranslation("editor");
  const player = useRef<PlayerRef>(null);
  const input = useRef<HTMLInputElement>(null);
  const [initial] = useState(() => ({
    ...createLayer("text"),
    text: t("practiceTitle"),
    size: 6,
  }));
  const [layer, setLayer] = useState<Layer>(initial);
  const [selected, select] = useState(false);
  const step = !selected
    ? 0
    : !layer.text.trim() || layer.text === initial.text
      ? 1
      : layer.x === initial.x && layer.y === initial.y
        ? 2
        : 3;
  return (
    <div className="practice">
      <small>{t("lessonNote")}</small>
      <strong role="status">
        {Math.min(step + 1, 3)} / 3 ·{" "}
        {t(
          (
            ["lessonSelect", "lessonWrite", "lessonMove", "lessonDone"] as const
          )[step],
        )}
      </strong>
      <ProjectPlayer
        player={player}
        editing
        materials={[]}
        plan={{
          format: "16:9",
          scenes: [
            {
              id: "practice",
              materialId: null,
              durationInFrames: 90,
              actions: [],
              graphic: {
                template: "blank",
                title: "",
                subtitle: "",
                placement: "center",
                background: "#302958",
                layers: [layer],
              },
            },
          ],
        }}
        canvas={{
          sceneId: "practice",
          selected: selected ? layer.id : undefined,
          select: (id) => select(!!id),
          commit: (layers) => setLayer(layers[0]),
          editText: () => input.current?.select(),
        }}
      />
      {selected ? (
        <div className="practice-tools">
          <label>
            {editor("objectText")}
            <input
              ref={input}
              value={layer.text}
              maxLength={32}
              onChange={(event) =>
                setLayer({ ...layer, text: event.target.value })
              }
            />
          </label>
          {[-1, 1].map((n) => (
            <button
              type="button"
              key={n}
              aria-label={t(n < 0 ? "left" : "right")}
              onClick={() =>
                setLayer(keepInFrame({ ...layer, x: layer.x + n * 5 }))
              }
            >
              {n < 0 ? "←" : "→"}
            </button>
          ))}
        </div>
      ) : (
        <button type="button" onClick={() => select(true)}>
          {initial.text}
        </button>
      )}
    </div>
  );
}

export function EditorHelp({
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
  const [practice, setPractice] = useState(false);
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
      aria-label={t("help")}
      onCancel={close}
    >
      <div className="layer-heading">
        <h2>{t(practice ? "lesson" : "help")}</h2>
        <button type="button" aria-label={t("closeHelp")} onClick={close}>
          ✕
        </button>
      </div>
      {practice ? (
        <Practice />
      ) : (
        <>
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
          <p className="muted">{t("helpTip")}</p>
          <button
            className="primary"
            type="button"
            onClick={() => setPractice(true)}
          >
            {t("lesson")}
          </button>
        </>
      )}
    </dialog>
  );
}
