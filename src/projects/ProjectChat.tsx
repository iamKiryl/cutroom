import { type FormEvent, useRef, useState } from "react";
import { effectCatalog } from "../video/project-effects";
import type { FrameFormat } from "../video/project-plan";
import { api, errorMessage, json } from "./api";
import BriefInput from "./BriefInput";
import { appendEffect } from "./effect-commands";
import { FrameFormatField } from "./FrameFormatField";
import type { VideoAttempt, VideoVersion, Workspace } from "./types";

export function ProjectChat({
  project,
  focus,
  refresh,
  hasUnsavedEdit,
  version,
  onRevision,
  selectVersion,
}: {
  project: Workspace;
  focus?: { sceneId: string; objectId: string; name: string };
  refresh: () => Promise<void>;
  hasUnsavedEdit: boolean;
  version?: VideoVersion;
  onRevision: (submissionId: string, baseId: string) => void;
  selectVersion: (id: string | null) => void;
}) {
  const latest = project.attempts.at(-1);
  const [brief, setBrief] = useState("");
  const [newVideo, setNewVideo] = useState(false);
  const base = newVideo ? undefined : version;
  const [sourceMode, setSourceMode] = useState<"graphic" | "images">();
  const graphic =
    (sourceMode ?? (project.materials.length < 2 ? "graphic" : "images")) ===
    "graphic";
  const [format, setFormat] = useState<FrameFormat>("9:16");
  const [selection, setSelected] = useState<string[]>(
    latest?.materialIds ?? [],
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const unconfirmed = useRef<{ payload: string; id: string }>(null);
  const disabled = submitting || latest?.status === "pending";
  const names = new Map(project.materials.map(({ id, name }) => [id, name]));
  const selected = selection.filter((id) => names.has(id));

  function prepareRetry(attempt: VideoAttempt) {
    setBrief(attempt.brief);
    setNewVideo(attempt.baseVersionId === null);
    setSelected(attempt.materialIds);
    setSourceMode(attempt.materialIds.length ? "images" : "graphic");
    setFormat(attempt.format ?? "9:16");
    if (attempt.baseVersionId)
      selectVersion(
        attempt.baseVersionId === project.video?.id
          ? null
          : attempt.baseVersionId,
      );
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      disabled ||
      hasUnsavedEdit ||
      (!base && !graphic && selected.length !== 2) ||
      !brief.trim()
    )
      return;
    setSubmitting(true);
    setError("");
    const source = base
      ? {
          baseVersionId: base.id,
          ...(focus
            ? { focus: { sceneId: focus.sceneId, objectId: focus.objectId } }
            : {}),
        }
      : graphic
        ? { format }
        : { materialIds: selected };
    const payload = JSON.stringify({ brief, ...source });
    if (unconfirmed.current?.payload !== payload) {
      unconfirmed.current = { payload, id: crypto.randomUUID() };
    }
    try {
      await api<VideoAttempt>(
        `/workspace/${project.id}/chat`,
        json("POST", {
          brief,
          ...source,
          submissionId: unconfirmed.current.id,
        }),
      );
      if (base) onRevision(unconfirmed.current.id, base.id);
      await refresh();
      unconfirmed.current = null;
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  function renderAttempt(attempt: VideoAttempt) {
    return (
      <li key={attempt.submissionId}>
        <p className="chat-brief">{attempt.brief}</p>
        <p className="muted">
          {attempt.materialIds.length
            ? attempt.materialIds
                .map((id) => names.get(id) ?? "Удалённое изображение")
                .join(" · ")
            : attempt.format && `Без изображений · ${attempt.format}`}
        </p>
        {attempt.status === "pending" && <p role="status">Создаём видео…</p>}
        {attempt.status === "failed" && (
          <>
            <p role="alert">{attempt.error}</p>
            {attempt.canRetry &&
              (attempt.baseVersionId
                ? project.versions.some(
                    ({ id }) => id === attempt.baseVersionId,
                  )
                : attempt.materialIds.every((id) => names.has(id))) && (
                <button
                  type="button"
                  disabled={disabled || hasUnsavedEdit}
                  onClick={() => prepareRetry(attempt)}
                >
                  Восстановить запрос
                </button>
              )}
          </>
        )}
        {attempt.status === "succeeded" && <p role="status">Ролик готов.</p>}
      </li>
    );
  }

  return (
    <section className="panel project-chat" aria-label="Чат с видеоботом">
      <h2>Чат с видеоботом</h2>
      {latest && <ol className="chat-history">{renderAttempt(latest)}</ol>}
      {project.attempts.length > 1 && (
        <details className="editor-disclosure">
          <summary>Предыдущие обращения</summary>
          <ol className="chat-history">
            {project.attempts.slice(0, -1).map(renderAttempt)}
          </ol>
        </details>
      )}
      <form onSubmit={submit}>
        {version && (
          <label>
            Задача для бота
            <select
              disabled={disabled}
              value={newVideo ? "new" : "revise"}
              onChange={(event) =>
                setNewVideo(event.currentTarget.value === "new")
              }
            >
              <option value="revise">Доработать выбранную версию</option>
              <option value="new">Создать новый ролик</option>
            </select>
          </label>
        )}
        {!base && (
          <fieldset disabled={disabled}>
            <label>
              Источник сцен
              <select
                value={graphic ? "graphic" : "images"}
                onChange={(event) =>
                  setSourceMode(
                    event.currentTarget.value === "graphic"
                      ? "graphic"
                      : "images",
                  )
                }
              >
                <option value="graphic">Без изображений</option>
                <option value="images">Два изображения</option>
              </select>
            </label>
            {graphic && <FrameFormatField value={format} change={setFormat} />}
          </fieldset>
        )}
        {base ? (
          <p className="muted">
            {base.materialIds.map((id) => names.get(id)).join(" · ") ||
              base.plan.format ||
              "9:16"}
          </p>
        ) : (
          !graphic && (
            <fieldset disabled={disabled}>
              <legend>Выберите два изображения</legend>
              {project.materials.length < 2 && (
                <p>Загрузите два изображения в материалы проекта.</p>
              )}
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
                            : [
                                ...current.filter((item) => names.has(item)),
                                id,
                              ],
                        )
                      }
                    />
                    {name}
                  </label>
                );
              })}
            </fieldset>
          )
        )}
        {base && focus && <p className="muted">Выбран слой «{focus.name}»</p>}
        <BriefInput value={brief} change={setBrief} disabled={disabled} />
        <details className="effect-catalog">
          <summary>Что можно попросить</summary>
          {(base ? !base.materialIds.length : graphic) && (
            <p>
              Можно добавить текст, фигуры, смайлики, переписку, пластинку и
              ретроплеер. Например, «Добавь ретроплеер с голубым эквалайзером».
            </p>
          )}
          <ul>
            {Object.entries(effectCatalog).map(([kind, effect]) => (
              <li key={kind}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    setBrief((value) => appendEffect(value, effect.label))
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
          {base
            ? base.materialIds.length
              ? "Бриф, план версии и её материалы будут отправлены Google Gemini."
              : "Бриф и план версии будут отправлены Google Gemini."
            : graphic
              ? "Бриф будет отправлен Google Gemini."
              : "Бриф и выбранные изображения будут отправлены Google Gemini."}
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
            (!base && !graphic && selected.length !== 2) ||
            !brief.trim()
          }
        >
          {base
            ? "Доработать версию"
            : project.video
              ? "Создать новый ролик"
              : "Создать видео"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
