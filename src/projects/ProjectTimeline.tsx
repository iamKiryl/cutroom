import type { PlayerRef } from "@remotion/player";
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import ProjectPlayer, { type Target } from "../video/ProjectPlayer";
import {
  cursorPointLimit,
  defaultCursorColor,
  effectCatalog,
} from "../video/project-effects";
import {
  type Action,
  type Area,
  type CursorPoint,
  type EditablePlan,
  editPlan,
  type ProjectVideo,
  planDuration,
  planIssue,
  projectVideo,
  type Scene,
  sceneActions,
} from "../video/project-plan";
import { api, errorMessage, json } from "./api";
import type { Material } from "./types";

function seconds(frame: number) {
  return Number((frame / projectVideo.fps).toFixed(2));
}

function FrameField({
  label,
  frames,
  min,
  change,
}: {
  label: string;
  frames: number;
  min: number;
  change: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        step="0.01"
        min={seconds(min)}
        key={frames}
        defaultValue={seconds(frames)}
        onBlur={(event) => {
          const input = event.currentTarget;
          const value = Math.round(input.valueAsNumber * projectVideo.fps);
          if (!Number.isSafeInteger(value) || value < min) {
            input.value = String(seconds(frames));
            return;
          }
          change(value);
          input.value = String(seconds(value));
        }}
      />
    </label>
  );
}

function trackPosition(
  frame: number,
  duration: number,
  total: number,
): CSSProperties {
  return {
    left: `${(100 * frame) / total}%`,
    width: `${(100 * duration) / total}%`,
  };
}

type Selection = { scene: number; effect: number | null };

function Tracks({
  plan,
  materials,
  player,
  selection,
  seek,
  select,
}: {
  plan: EditablePlan;
  materials: Material[];
  player: RefObject<PlayerRef | null>;
  selection: Selection;
  seek: (frame: number) => void;
  select: (selection: Selection) => void;
}) {
  const [currentFrame, setFrame] = useState(0);
  useEffect(() => {
    const current = player.current;
    if (!current) return;
    const update = (event: { detail: { frame: number } }) =>
      setFrame(event.detail.frame);
    setFrame(current.getCurrentFrame());
    current.addEventListener("frameupdate", update);
    current.addEventListener("seeked", update);
    return () => {
      current.removeEventListener("frameupdate", update);
      current.removeEventListener("seeked", update);
    };
  }, [player]);
  const names = new Map(materials.map((material) => [material.id, material]));
  const total = planDuration(plan);
  const frame = Math.max(0, Math.min(currentFrame, total - 1));
  const endTime = (total / projectVideo.fps).toFixed(2);
  const currentTime = (frame / projectVideo.fps)
    .toFixed(2)
    .padStart(endTime.length, "0");
  let position = 0;
  const scenes = plan.scenes.map((scene) => {
    const start = position;
    position += scene.durationInFrames;
    return { scene, start, material: names.get(scene.materialId) };
  });
  const laneCount = Math.max(
    1,
    ...scenes.map(({ scene }) => scene.actions.length),
  );
  return (
    <div className="timeline-tracks">
      <div className="timeline-toolbar">
        <label className="timeline-scrub">
          Шкала времени
          <input
            type="range"
            min={0}
            max={total - 1}
            value={frame}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          />
        </label>
        <span className="timeline-clock">
          {currentTime} / {endTime} с
        </span>
      </div>
      <div className="timeline-scroll">
        <div className="timeline-grid">
          <strong>Сцены</strong>
          <div className="timeline-track scenes-track">
            {scenes.map(({ scene, material, start }, index) => (
              <button
                type="button"
                className="timeline-item scene-item"
                style={trackPosition(start, scene.durationInFrames, total)}
                aria-pressed={
                  selection.scene === index && selection.effect === null
                }
                key={start}
                aria-label={`Сцена ${index + 1}, ${material?.name ?? "Изображение"}, ${seconds(scene.durationInFrames)} с`}
                onClick={() => select({ scene: index, effect: null })}
              >
                <img src={material?.url} alt="" />
                <span>
                  <b>
                    {index + 1}. {material?.name}
                  </b>
                  <small>{seconds(scene.durationInFrames)} с</small>
                </span>
              </button>
            ))}
          </div>
          <strong>Эффекты</strong>
          <div className="timeline-effects" style={{ height: laneCount * 28 }}>
            {scenes.flatMap(({ scene, start }, sceneIndex) =>
              sceneActions(scene).map(({ effect, key }, effectIndex) => {
                const first =
                  start +
                  Math.min(scene.durationInFrames - 1, effect.startFrame);
                const end =
                  start + Math.min(scene.durationInFrames, effect.endFrame);
                return (
                  <button
                    type="button"
                    className={`timeline-item effect-item${effect.enabled ? "" : " effect-off"}`}
                    key={`${start}-${key}`}
                    style={{
                      ...trackPosition(first, Math.max(1, end - first), total),
                      top: effectIndex * 28,
                    }}
                    aria-pressed={
                      selection.scene === sceneIndex &&
                      selection.effect === effectIndex
                    }
                    aria-label={`${effectCatalog[effect.kind].label}, сцена ${sceneIndex + 1}`}
                    title={effectCatalog[effect.kind].label}
                    onClick={() =>
                      select({ scene: sceneIndex, effect: effectIndex })
                    }
                  >
                    {effectCatalog[effect.kind].label}
                  </button>
                );
              }),
            )}
          </div>
          <div className="timeline-cursor" aria-hidden="true">
            <span style={{ left: `${(100 * frame) / total}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ProjectTimeline({
  projectId,
  video,
  materials,
  onDirty,
}: {
  projectId: string;
  video: ProjectVideo;
  materials: Material[];
  onDirty: (dirty: boolean) => void;
}) {
  const [plan, setPlan] = useState(() => editPlan(video.plan));
  const [saved, setSaved] = useState(plan);
  const [revision, setRevision] = useState(video.revision);
  const [selection, setSelection] = useState<Selection>({
    scene: 0,
    effect: null,
  });
  const [targeting, setTargeting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const player = useRef<PlayerRef>(null);
  const total = planDuration(plan);
  const dirty = plan !== saved;
  const scene = plan.scenes[selection.scene];
  const actionIndex = selection.effect;
  const action = actionIndex === null ? undefined : scene.actions[actionIndex];
  const issue = planIssue(plan, [
    ...new Set(saved.scenes.map((item) => item.materialId)),
  ]);

  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  function seek(value: number) {
    const position = Math.max(0, Math.min(total - 1, value));
    player.current?.pause();
    player.current?.seekTo(position);
  }

  function select(next: Selection) {
    setTargeting(false);
    setSelection(next);
    const item = plan.scenes[next.scene];
    const offset = plan.scenes
      .slice(0, next.scene)
      .reduce((frames, item) => frames + item.durationInFrames, 0);
    const start =
      next.effect === null ? 0 : item.actions[next.effect].startFrame;
    seek(offset + Math.min(start, item.durationInFrames - 1));
  }

  function updateScene(change: (scene: Scene) => Scene) {
    setMessage("");
    setError("");
    setPlan((current) => ({
      scenes: current.scenes.map((item, index) =>
        index === selection.scene ? change(item) : item,
      ),
    }));
  }

  function updateEffect(patch: Partial<Action>) {
    updateScene((item) => ({
      ...item,
      actions: item.actions.map((effect, index) =>
        index === actionIndex ? { ...effect, ...patch } : effect,
      ),
    }));
  }

  function moveScene(delta: number) {
    const next = selection.scene + delta;
    const scenes = [...plan.scenes];
    [scenes[selection.scene], scenes[next]] = [
      scenes[next],
      scenes[selection.scene],
    ];
    setPlan({ scenes });
    setSelection({ ...selection, scene: next });
    seek(
      scenes
        .slice(0, next)
        .reduce((frames, item) => frames + item.durationInFrames, 0),
    );
    setTargeting(false);
    setMessage("");
    setError("");
  }

  async function save() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await api<ProjectVideo>(
        `/workspace/${projectId}/video`,
        json("PATCH", { videoId: video.id, revision, plan }),
      );
      setRevision(result.revision);
      setSaved(plan);
      setMessage("Монтаж сохранён.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function addRoute() {
    const offset = plan.scenes
      .slice(0, selection.scene)
      .reduce((frames, item) => frames + item.durationInFrames, 0);
    const currentFrame = (player.current?.getCurrentFrame() ?? 0) - offset;
    const start =
      currentFrame < 0 || currentFrame >= scene.durationInFrames
        ? 0
        : Math.min(currentFrame, scene.durationInFrames - 2);
    const route: Action = {
      kind: "move_cursor",
      startFrame: start,
      endFrame: Math.min(start + projectVideo.fps, scene.durationInFrames),
      enabled: true,
      area: null,
      text: null,
      count: null,
      path: [],
    };
    updateScene((item) => ({ ...item, actions: [...item.actions, route] }));
    setSelection({ scene: selection.scene, effect: scene.actions.length });
    seek(offset + start);
    setTargeting(true);
  }

  function addWaypoint(point: CursorPoint) {
    const path = action?.path ?? [];
    const last = path.at(-1);
    if (
      path.length >= cursorPointLimit ||
      (last && last.x === point.x && last.y === point.y)
    )
      return;
    updateEffect({ path: [...path, point] });
  }

  function applyTarget(area: Area) {
    updateEffect({ area });
    setTargeting(false);
  }

  const path = action?.path ?? [];
  const isRoute = action?.kind === "move_cursor";
  let target: Target | undefined;
  if (targeting && action) {
    target = isRoute
      ? {
          scene: selection.scene,
          mode: "path",
          points: path,
          color: action.cursorColor ?? defaultCursorColor,
          add: addWaypoint,
          move: (index, point) =>
            updateEffect({
              path: path.map((item, position) =>
                position === index ? point : item,
              ),
            }),
        }
      : { scene: selection.scene, mode: "area", action, apply: applyTarget };
  }

  return (
    <div className="project-video-editor">
      <ProjectPlayer
        player={player}
        plan={plan}
        materials={materials}
        target={target}
      />
      <section className="panel workspace" aria-label="Таймлайн">
        <div className="page-heading">
          <h2>Таймлайн</h2>
          <span className="muted">
            {dirty
              ? "Есть несохранённые правки"
              : `${seconds(total)} с · 30 кадр/с`}
          </span>
        </div>
        <Tracks
          plan={plan}
          materials={materials}
          player={player}
          selection={selection}
          seek={(value) => {
            setTargeting(false);
            seek(value);
          }}
          select={select}
        />
        <fieldset className="timeline-inspector" disabled={busy}>
          <legend>
            Сцена {selection.scene + 1}
            {action ? ` · ${effectCatalog[action.kind].label}` : ""}
          </legend>
          <div className="timeline-fields">
            <FrameField
              label="Длительность сцены (с)"
              frames={scene.durationInFrames}
              min={1}
              change={(durationInFrames) => {
                if (durationInFrames === scene.durationInFrames) return;
                if (
                  !Number.isSafeInteger(
                    total - scene.durationInFrames + durationInFrames,
                  )
                )
                  return;
                updateScene((item) => ({ ...item, durationInFrames }));
                if (
                  (player.current?.getCurrentFrame() ?? 0) >=
                  total - scene.durationInFrames + durationInFrames
                )
                  seek(total - scene.durationInFrames + durationInFrames - 1);
              }}
            />
            <button
              type="button"
              disabled={selection.scene === 0}
              onClick={() => moveScene(-1)}
            >
              Раньше
            </button>
            <button
              type="button"
              disabled={selection.scene === plan.scenes.length - 1}
              onClick={() => moveScene(1)}
            >
              Позже
            </button>
            <button
              type="button"
              onClick={addRoute}
              disabled={
                scene.durationInFrames < 2 || scene.actions.length >= 20
              }
            >
              Добавить ведение курсора
            </button>
          </div>
          {action && (
            <>
              <div className="timeline-fields">
                <FrameField
                  label="Начало эффекта (с)"
                  frames={action.startFrame}
                  min={0}
                  change={(startFrame) =>
                    startFrame !== action.startFrame &&
                    updateEffect({ startFrame })
                  }
                />
                <FrameField
                  label="Конец эффекта (с)"
                  frames={action.endFrame}
                  min={1}
                  change={(endFrame) =>
                    endFrame !== action.endFrame && updateEffect({ endFrame })
                  }
                />
                <label className="chat-material">
                  <input
                    type="checkbox"
                    checked={action.enabled}
                    onChange={(event) =>
                      updateEffect({ enabled: event.currentTarget.checked })
                    }
                  />{" "}
                  Эффект включён
                </label>
                {isRoute && (
                  <label>
                    Цвет курсора и линии
                    <input
                      type="color"
                      value={action.cursorColor ?? defaultCursorColor}
                      onChange={(event) =>
                        updateEffect({ cursorColor: event.currentTarget.value })
                      }
                    />
                  </label>
                )}
                {isRoute && (
                  <button
                    type="button"
                    disabled={targeting && path.length < 2}
                    onClick={() => {
                      if (targeting) setTargeting(false);
                      else {
                        select(selection);
                        setTargeting(true);
                      }
                    }}
                  >
                    {targeting ? "Готово" : "Изменить маршрут"}
                  </button>
                )}
                {isRoute && (
                  <button
                    type="button"
                    onClick={() => {
                      updateScene((item) => ({
                        ...item,
                        actions: item.actions.filter(
                          (_, index) => index !== actionIndex,
                        ),
                      }));
                      setSelection({ scene: selection.scene, effect: null });
                      setTargeting(false);
                    }}
                  >
                    Удалить маршрут
                  </button>
                )}
                {action.kind !== "fade_in" && !isRoute && (
                  <button
                    type="button"
                    onClick={() => {
                      if (targeting) setTargeting(false);
                      else {
                        select(selection);
                        setTargeting(true);
                      }
                    }}
                  >
                    {targeting
                      ? "Отменить выбор цели"
                      : action.kind === "click"
                        ? "Указать точку клика"
                        : "Указать область на кадре"}
                  </button>
                )}
              </div>
              {targeting && isRoute && (
                <>
                  <p role="status">
                    Нажмите на кадр, чтобы добавить точку. Существующие точки
                    можно перетащить. Точки: {path.length} из {cursorPointLimit}
                    .
                  </p>
                  <div className="timeline-fields">
                    <button
                      type="button"
                      disabled={!path.length}
                      onClick={() => updateEffect({ path: path.slice(0, -1) })}
                    >
                      Убрать последнюю точку
                    </button>
                    <button
                      type="button"
                      disabled={!path.length}
                      onClick={() => updateEffect({ path: [] })}
                    >
                      Очистить маршрут
                    </button>
                  </div>
                </>
              )}
              {targeting && !isRoute && (
                <p role="status">
                  {action.kind === "click"
                    ? "Нажмите в нужном месте изображения."
                    : "Выделите прямоугольник на изображении."}
                </p>
              )}
            </>
          )}
        </fieldset>
        {issue && <p role="alert">{issue}</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <div className="timeline-fields">
          <button
            className="primary"
            type="button"
            disabled={!dirty || !!issue || busy}
            onClick={save}
          >
            Сохранить монтаж
          </button>
          {dirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPlan(saved);
                setSelection({ scene: 0, effect: null });
                setTargeting(false);
                seek(0);
                setError("");
                setMessage("");
              }}
            >
              Сбросить правки
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
