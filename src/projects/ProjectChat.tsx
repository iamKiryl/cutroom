import { type FormEvent, useRef, useState } from "react";
import { effectCatalog } from "../video/project-effects";
import { api, errorMessage, json } from "./api";
import BriefInput from "./BriefInput";
import type { VideoAttempt, Workspace } from "./types";

export function ProjectChat({
  project,
  refresh,
  hasUnsavedEdit,
}: {
  project: Workspace;
  refresh: () => Promise<void>;
  hasUnsavedEdit: boolean;
}) {
  const latest = project.attempts.at(-1);
  const [brief, setBrief] = useState(latest?.brief ?? "");
  const [selection, setSelected] = useState<string[]>(
    latest?.materialIds ?? [],
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const unconfirmed = useRef<{ payload: string; id: string }>(null);
  const disabled = submitting || latest?.status === "pending";
  const names = new Map(project.materials.map(({ id, name }) => [id, name]));
  const selected = selection.filter((id) => names.has(id));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || hasUnsavedEdit || selected.length !== 2 || !brief.trim())
      return;
    setSubmitting(true);
    setError("");
    const payload = JSON.stringify([brief, selected]);
    if (unconfirmed.current?.payload !== payload) {
      unconfirmed.current = { payload, id: crypto.randomUUID() };
    }
    try {
      await api<VideoAttempt>(
        `/workspace/${project.id}/chat`,
        json("POST", {
          brief,
          materialIds: selected,
          submissionId: unconfirmed.current.id,
        }),
      );
      await refresh();
      unconfirmed.current = null;
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="panel project-chat" aria-label="Чат с видеоботом">
      <h2>Чат с видеоботом</h2>
      {project.attempts.length > 0 && (
        <ol className="chat-history">
          {project.attempts.map((attempt) => (
            <li key={attempt.submissionId}>
              <p className="chat-brief">{attempt.brief}</p>
              <p className="muted">
                {attempt.materialIds
                  .map((id) => names.get(id) ?? "Удалённое изображение")
                  .join(" · ")}
              </p>
              {attempt.status === "pending" && (
                <p role="status">Создаём видео…</p>
              )}
              {attempt.status === "failed" && (
                <p role="alert">{attempt.error}</p>
              )}
              {attempt.status === "succeeded" && (
                <p role="status">Ролик готов.</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {project.materials.length < 2 ? (
        <p className="muted">Загрузите два изображения, чтобы создать ролик.</p>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={disabled}>
            <legend>Выберите два изображения</legend>
            {project.materials.map(({ id, name }) => {
              const checked = selected.includes(id);
              return (
                <label className="chat-material" key={id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && selected.length === 2}
                    onChange={() =>
                      setSelected((current) =>
                        checked
                          ? current.filter((item) => item !== id)
                          : [...current.filter((item) => names.has(item)), id],
                      )
                    }
                  />
                  {name}
                </label>
              );
            })}
          </fieldset>
          <BriefInput value={brief} change={setBrief} disabled={disabled} />
          <details className="effect-catalog">
            <summary>Что можно попросить</summary>
            <ul>
              {Object.entries(effectCatalog).map(([kind, effect]) => (
                <li key={kind}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setBrief((value) => {
                        const next = [value.trimEnd(), effect.label]
                          .filter(Boolean)
                          .join(" ");
                        return next.length <= 2000 ? next : value;
                      })
                    }
                  >
                    {effect.label}
                  </button>
                  <span>{effect.example}</span>
                </li>
              ))}
            </ul>
          </details>
          <p className="muted">
            Бриф и выбранные изображения будут отправлены Google Gemini.
          </p>
          {hasUnsavedEdit && (
            <p className="muted">
              Сохраните или сбросьте правки перед новой генерацией.
            </p>
          )}
          <button
            className="primary"
            type="submit"
            disabled={
              disabled ||
              hasUnsavedEdit ||
              selected.length !== 2 ||
              !brief.trim()
            }
          >
            {latest?.status === "failed"
              ? "Повторить попытку"
              : project.video
                ? "Создать новый ролик"
                : "Создать видео"}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
