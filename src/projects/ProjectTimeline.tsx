import type { PlayerRef } from "@remotion/player";
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { formatSeconds } from "../i18n/format.ts";
import { audibleFrames, beatFrames, beatOrigin } from "../video/beat";
import type { Layer } from "../video/layers";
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
  openSavedPlan,
  type ProjectVideo,
  planDuration,
  planIssue,
  planMaterials,
  projectVideo,
  type Scene,
  sceneActions,
} from "../video/project-plan";
import { graphicSchema } from "../video/project-schema";
import { AudioFields } from "./AudioFields";
import { api, errorMessage, json } from "./api";
import { CommandPalette } from "./CommandPalette";
import { EditorTour } from "./EditorTour";
import { FrameFormatField } from "./FrameFormatField";
import { LayerInspector } from "./LayerInspector";
import { layerRange, retimeLayer } from "./layer-time";
import { TimelineBlock } from "./TimelineBlock";
import { TypingInspector } from "./TypingInspector";
import {
  changeTimeline,
  type DragMode,
  type TimelineSelection as Selection,
  sceneAtFrame,
  sceneOffset,
} from "./timeline-edit";
import type { AudioAsset, Material } from "./types";

function newGraphicScene(
  template: NonNullable<Scene["graphic"]>["template"],
  title = "",
): Scene {
  return {
    id: crypto.randomUUID(),
    materialId: null,
    durationInFrames: 90,
    graphic: {
      template,
      title,
      subtitle: "",
      background: {
        blank: "#20232d",
        title: "#142527",
        statement: "#29254A",
        cta: "#CFF1B3",
      }[template],
      placement: "center",
    },
    actions: [],
  };
}

function seconds(frame: number) {
  return Number((frame / projectVideo.fps).toFixed(2));
}

function FrameField({
  label,
  frames,
  min,
  max,
  change,
}: {
  label: string;
  frames: number;
  min: number;
  max?: number;
  change: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        step="0.01"
        min={seconds(min)}
        max={max === undefined ? undefined : seconds(max)}
        key={frames}
        defaultValue={seconds(frames)}
        onBlur={(event) => {
          const input = event.currentTarget;
          const value = Math.round(input.valueAsNumber * projectVideo.fps);
          if (
            !Number.isSafeInteger(value) ||
            (max !== undefined && max < min)
          ) {
            input.value = String(seconds(frames));
            return;
          }
          const clamped = Math.max(min, Math.min(max ?? value, value));
          change(clamped);
          input.value = String(seconds(clamped));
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

function Tracks({
  selectedLayer,
  adjustLayer,
  plan,
  materials,
  player,
  playing,
  selection,
  seek,
  select,
  drag,
  dropFrame,
  disabled,
}: {
  selectedLayer?: Layer;
  adjustLayer: (layer: Layer, done: boolean) => void;
  plan: EditablePlan;
  materials: Material[];
  player: RefObject<PlayerRef | null>;
  playing: boolean;
  selection: Selection;
  seek: (frame: number) => void;
  select: (selection: Selection) => void;
  dropFrame?: number;
  disabled: boolean;
  drag: (
    selection: Selection,
    mode: DragMode,
    delta: number,
    width: number,
    done: boolean,
    cancelled: boolean,
  ) => void;
}) {
  const { t, i18n } = useTranslation("timeline");
  const [zoom, setZoom] = useState(1);
  const scroll = useRef<HTMLDivElement>(null);
  const selectedScene = selection.scene;
  useEffect(() => {
    const rail = scroll.current;
    const block =
      rail?.querySelectorAll<HTMLElement>(".scene-block")[selectedScene];
    if (!rail || !block) return;
    const rect = block.getBoundingClientRect();
    const viewport = rail.getBoundingClientRect();
    if (rect.left < viewport.left || rect.right > viewport.right)
      rail.scrollLeft += rect.left - viewport.left - 12;
  }, [selectedScene]);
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
  const endTime = formatSeconds(total / projectVideo.fps, i18n.language);
  const currentTime = formatSeconds(
    frame / projectVideo.fps,
    i18n.language,
  ).padStart(endTime.length, "0");
  let position = 0;
  const scenes = plan.scenes.map((scene) => {
    const start = position;
    position += scene.durationInFrames;
    return {
      scene,
      start,
      material:
        scene.materialId === null ? undefined : names.get(scene.materialId),
    };
  });
  const dragSource = useRef<Layer | null>(null);
  const active = scenes[selectedScene];
  const range =
    selectedLayer &&
    active &&
    layerRange(selectedLayer, active.scene.durationInFrames);
  const { t: common } = useTranslation("common");
  const laneCount = Math.max(
    0,
    ...scenes.map(({ scene }) => scene.actions.length),
  );
  return (
    <div className="timeline-tracks">
      <div className="timeline-toolbar">
        <button
          type="button"
          aria-label={playing ? t("pause") : t("play")}
          onClick={() => player.current?.toggle()}
        >
          {playing ? "Ⅱ" : "▶"}
        </button>
        <label className="timeline-scrub">
          {t("scrub")}
          <input
            type="range"
            min={0}
            max={total - 1}
            value={frame}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          />
        </label>
        <span className="timeline-clock">
          {currentTime} / {endTime} {t("seconds")}
        </span>
        <button
          type="button"
          title={t("zoomScale")}
          aria-label={t("zoomScale")}
          onClick={() => setZoom(zoom === 4 ? 1 : zoom * 2)}
        >
          {zoom}×
        </button>
      </div>
      <div className="timeline-scroll" ref={scroll}>
        <div
          className="timeline-grid"
          style={{
            width: `${zoom * 100}%`,
            minWidth: Math.max(260, scenes.length * 90 + 70),
          }}
        >
          <strong>{t("scenes")}</strong>
          <div className="timeline-track scenes-track">
            {scenes.map(({ scene, material, start }, index) => (
              <TimelineBlock
                disabled={disabled}
                kind="scene"
                style={trackPosition(start, scene.durationInFrames, total)}
                selected={
                  selection.scene === index && selection.effect === null
                }
                key={scene.id ?? start}
                label={t("sceneLabel", {
                  number: index + 1,
                  name: material?.name ?? (scene.graphic?.title || t("canvas")),
                  time: seconds(scene.durationInFrames),
                })}
                select={() => select({ scene: index, effect: null })}
                drag={(...args) =>
                  drag({ scene: index, effect: null }, ...args)
                }
              >
                {index === selectedScene &&
                  selectedLayer?.keys?.map((point) => {
                    const startTime = selectedLayer.start ?? 0;
                    const at =
                      startTime +
                      (point.at * ((selectedLayer.end ?? 100) - startTime)) /
                        100;
                    return (
                      <i
                        className="key-marker"
                        aria-hidden="true"
                        key={point.at}
                        style={{ left: `clamp(6px, ${at}%, calc(100% - 6px))` }}
                      />
                    );
                  })}
                {material && <img src={material.url} alt="" />}
                {scene.graphic && (
                  <span
                    className="swatch"
                    style={{ background: scene.graphic.background }}
                  />
                )}
                <span>
                  <b>
                    {index + 1}.{" "}
                    {material?.name ??
                      (scene.graphic?.title ||
                        (scene.graphic?.layers?.[0] &&
                          displayLayer(
                            scene.graphic.layers[0],
                            i18n.language,
                          )) ||
                        t("canvas"))}
                  </b>
                  <small>
                    {seconds(scene.durationInFrames)} {t("seconds")}
                  </small>
                </span>
              </TimelineBlock>
            ))}
          </div>
          {selectedLayer && range && active && (
            <>
              <strong>{common("layerTrack")}</strong>
              <div
                className="timeline-track layer-track"
                title={common("trimHint")}
              >
                <TimelineBlock
                  kind="effect"
                  selected
                  disabled={
                    disabled ||
                    !!selectedLayer.locked ||
                    active.scene.durationInFrames < 2
                  }
                  style={trackPosition(
                    active.start + range.start,
                    Math.max(1, range.end - range.start),
                    total,
                  )}
                  label={common("layerTitle", {
                    name: displayLayer(selectedLayer, i18n.language),
                  })}
                  select={() => seek(active.start + range.start)}
                  drag={(mode, delta, width, done, cancelled) => {
                    const source = dragSource.current ?? selectedLayer;
                    dragSource.current = done ? null : source;
                    if (!done) player.current?.pause();
                    adjustLayer(
                      cancelled
                        ? source
                        : retimeLayer(
                            source,
                            active.scene.durationInFrames,
                            mode,
                            Math.round((delta * total) / width),
                          ),
                      done,
                    );
                  }}
                >
                  {displayLayer(selectedLayer, i18n.language)} ·{" "}
                  {seconds(range.start)}–{seconds(range.end)} {t("seconds")}
                </TimelineBlock>
              </div>
            </>
          )}
          {plan.audio && (
            <>
              <strong>♫ {plan.audio.bpm}</strong>
              <div className="beat-track">
                {beatFrames(
                  audibleFrames(plan.audio, total),
                  plan.audio.bpm,
                  projectVideo.fps,
                  beatOrigin(plan.audio),
                ).map((mark, i) => (
                  <button
                    type="button"
                    disabled={disabled}
                    key={mark}
                    aria-label={t("beat", {
                      number: i + 1,
                      time: seconds(mark),
                    })}
                    style={{ left: `${(100 * mark) / total}%` }}
                    onClick={() => seek(mark)}
                  />
                ))}
              </div>
            </>
          )}
          {laneCount > 0 && (
            <>
              <strong>{t("effects")}</strong>
              <div
                className="timeline-effects"
                style={{ height: laneCount * 28 }}
              >
                {scenes.flatMap(({ scene, start }, sceneIndex) =>
                  sceneActions(scene).map(({ effect, key }, effectIndex) => {
                    const first =
                      start +
                      Math.min(scene.durationInFrames - 1, effect.startFrame);
                    const end =
                      start + Math.min(scene.durationInFrames, effect.endFrame);
                    return (
                      <TimelineBlock
                        disabled={disabled}
                        kind="effect"
                        key={`${start}-${key}`}
                        enabled={effect.enabled}
                        style={{
                          ...trackPosition(
                            first,
                            Math.max(1, end - first),
                            total,
                          ),
                          top: effectIndex * 28,
                        }}
                        selected={
                          selection.scene === sceneIndex &&
                          selection.effect === effectIndex
                        }
                        label={t("effectLabel", {
                          name: t(effect.kind),
                          number: sceneIndex + 1,
                        })}
                        select={() =>
                          select({ scene: sceneIndex, effect: effectIndex })
                        }
                        drag={(...args) =>
                          drag(
                            { scene: sceneIndex, effect: effectIndex },
                            ...args,
                          )
                        }
                      >
                        {t(effect.kind)}
                      </TimelineBlock>
                    );
                  }),
                )}
              </div>
            </>
          )}
          <div className="timeline-cursor" aria-hidden="true">
            <span style={{ left: `${(100 * frame) / total}%` }} />
            {dropFrame !== undefined && (
              <span
                className="timeline-drop"
                style={{ left: `${(100 * dropFrame) / total}%` }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ProjectTimeline({
  projectId,
  viewerId,
  video,
  materials,
  audioAssets,
  refreshAssets,
  onDirty,
  onSaved,
  onBack,
  viewing,
  initialFormat,
  help,
  setHelp,
  openPreview,
  closePanel,
  returnToEdit,
  showProperties,
  onFocusLayer,
  readOnly = false,
  locked = false,
}: {
  projectId: string;
  viewerId?: string;
  video?: ProjectVideo;
  materials: Material[];
  audioAssets: AudioAsset[];
  refreshAssets: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
  onSaved: (id: string) => Promise<void>;
  onBack?: () => void;
  viewing: boolean;
  help: "tour" | "commands" | null;
  setHelp: (visible: "tour" | "commands" | null) => void;
  openPreview: () => void;
  closePanel: () => boolean;
  initialFormat: NonNullable<EditablePlan["format"]>;
  returnToEdit: () => void;
  showProperties: () => void;
  onFocusLayer: (focus?: {
    sceneId: string;
    objectId: string;
    name: string;
  }) => void;
  readOnly?: boolean;
  locked?: boolean;
}) {
  const { t, i18n } = useTranslation("timeline");
  const { t: content } = useTranslation("content");
  const [committed, setPlan] = useState<EditablePlan>(() =>
    video
      ? openSavedPlan(video.plan)
      : { format: initialFormat, scenes: [newGraphicScene("blank")] },
  );
  const [preview, setPreview] = useState<EditablePlan>();
  const [dropFrame, setDropFrame] = useState<number>();
  const [saved, setSaved] = useState(committed);
  const [snap, setSnap] = useState(true);
  const [layerId, setLayerId] = useState<string>();
  const { t: common } = useTranslation("common");
  const [playing, setPlaying] = useState(false);
  const inspector = useRef<HTMLDivElement>(null);
  const [catalog, setCatalog] = useState(false);
  const [template, setTemplate] =
    useState<NonNullable<Scene["graphic"]>["template"]>("blank");
  type Snapshot = { plan: EditablePlan; selection: Selection; frame: number };
  const history = useRef<{ undo: Snapshot[]; redo: Snapshot[] }>({
    undo: [],
    redo: [],
  });
  const gesture = useRef<{
    plan: EditablePlan;
    frame: number;
    selection: Selection;
  }>(null);
  const plan = preview ?? committed;
  const [base, setBase] = useState(video);
  const [selection, setSelection] = useState<Selection>({
    scene: 0,
    effect: null,
  });
  const [targeting, setTargeting] = useState<boolean | "sample">(false);
  const [isSaving, setBusy] = useState(false);
  const busy = locked || isSaving;
  const saving = useRef(false);
  const [error, setError] = useState<Error | "noRoom">();
  const player = useRef<PlayerRef>(null);
  const total = planDuration(plan);
  const dirty = committed !== saved;
  const scene = plan.scenes[selection.scene];
  const actionIndex = selection.effect;
  const action = actionIndex === null ? undefined : scene?.actions[actionIndex];
  const materialsInPlan = planMaterials(saved);
  const { t: validation } = useTranslation("validation");
  const issue = planIssue(plan, materialsInPlan, false, (key, params) =>
    validation(key, params ?? { number: "" }),
  );

  useEffect(() => {
    onDirty(dirty || isSaving);
    return () => onDirty(false);
  }, [dirty, isSaving, onDirty]);

  // Preview may cross scene boundaries. Keep the edit selection and scroll state mounted.
  const resumeFrame = useRef<number | null>(null);
  useLayoutEffect(() => {
    const current = player.current;
    if (!current) return;
    if (viewing) {
      setTargeting(false);
      resumeFrame.current = current.getCurrentFrame();
    } else if (resumeFrame.current !== null) {
      current.pause();
      current.seekTo(resumeFrame.current);
      resumeFrame.current = null;
    }
  }, [viewing]);
  function editPausedFrame() {
    const frame = player.current?.getCurrentFrame() ?? 0;
    const index = sceneAtFrame(plan, frame);
    if (index < 0) return;
    resumeFrame.current = frame;
    if (index !== selection.scene) {
      setSelection({ scene: index, effect: null });
      setLayerId(undefined);
      setCatalog(false);
    }
    showProperties();
    returnToEdit();
  }
  const layers = scene?.graphic?.layers ?? [];
  const chosen = layers.find((l) => l.id === layerId);
  useEffect(() => {
    onFocusLayer(
      scene?.id && chosen
        ? {
            sceneId: scene.id,
            objectId: chosen.id,
            name: displayLayer(chosen, i18n.language),
          }
        : undefined,
    );
    return () => onFocusLayer(undefined);
  }, [scene?.id, chosen, onFocusLayer, i18n.language]);
  const hasPlayer = total > 0;
  useEffect(() => {
    const current = player.current;
    if (!current || !hasPlayer) return;
    const sync = () => setPlaying(current.isPlaying());
    sync();
    current.addEventListener("play", sync);
    current.addEventListener("pause", sync);
    return () => {
      current.removeEventListener("play", sync);
      current.removeEventListener("pause", sync);
    };
  }, [hasPlayer]);
  function selectLayer(id?: string) {
    setLayerId(id);
    setTargeting(false);
    setCatalog(false);
    setSelection({ ...selection, effect: null });
    showProperties();
    if (id !== layerId) inspector.current?.scrollTo(0, 0);
  }
  function resizeScene(durationInFrames: number) {
    if (!scene) return;
    if (durationInFrames === scene.durationInFrames) return;
    if (
      !Number.isSafeInteger(total - scene.durationInFrames + durationInFrames)
    )
      return;
    pendingFrame.current = Math.min(
      player.current?.getCurrentFrame() ?? 0,
      sceneOffset(plan, selection.scene) + durationInFrames - 1,
    );
    updateScene((item) => ({ ...item, durationInFrames }));
  }
  function changeLayers(next: Layer[]) {
    updateScene((item) =>
      item.graphic
        ? { ...item, graphic: { ...item.graphic, layers: next } }
        : item,
    );
  }
  useEffect(() => {
    if (viewing || busy || readOnly || help) return;
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest("dialog"))) ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === "?" || ((e.metaKey || e.ctrlKey) && e.code === "KeyK")) {
        e.preventDefault();
        setHelp(e.key === "?" ? "tour" : "commands");
        return;
      }
      if (e.key === "Escape") {
        if (closePanel()) return;
        if (targeting || catalog) {
          setTargeting(false);
          setCatalog(false);
          return;
        }
        setLayerId(undefined);
        setTargeting(false);
        setCatalog(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        goHistory(e.shiftKey ? "redo" : "undo");
      }
      if (e.key === "Delete" && chosen && !chosen.locked) {
        e.preventDefault();
        changeLayers(layers.filter((l) => l !== chosen));
        setLayerId(undefined);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const pendingFrame = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingFrame.current === null) return;
    const frame = pendingFrame.current;
    pendingFrame.current = null;
    const duration = planDuration(committed);
    if (duration) {
      player.current?.pause();
      player.current?.seekTo(Math.min(duration - 1, frame));
    }
  }, [committed]);

  useEffect(() => {
    const current = player.current;
    if (!current) return;
    const sync = ({ detail: { frame } }: { detail: { frame: number } }) => {
      if (viewing || gesture.current || pendingFrame.current !== null) return;
      const index = sceneAtFrame(committed, frame);
      if (index >= 0 && index !== selection.scene) {
        setSelection({ scene: index, effect: null });
        setTargeting(false);
      }
    };
    current.addEventListener("frameupdate", sync);
    current.addEventListener("seeked", sync);
    return () => {
      current.removeEventListener("frameupdate", sync);
      current.removeEventListener("seeked", sync);
    };
  }, [committed, selection.scene, viewing]);

  function snapshot(): Snapshot {
    return {
      plan: committed,
      selection,
      frame: player.current?.getCurrentFrame() ?? 0,
    };
  }

  function focusScene(
    next: EditablePlan,
    index: number,
    localFrame = 0,
    effect: number | null = null,
  ) {
    const item = next.scenes[index];
    pendingFrame.current = item
      ? sceneOffset(next, index) +
        Math.max(0, Math.min(localFrame, item.durationInFrames - 1))
      : 0;
    setLayerId(undefined);
    setSelection({ scene: index, effect });
    setTargeting(false);
  }

  // Seek after the player has received the new duration.
  function seek(value: number) {
    const position = Math.max(0, Math.min(total - 1, value));
    player.current?.pause();
    player.current?.seekTo(position);
  }

  function select(next: Selection) {
    setCatalog(false);
    inspector.current?.scrollTo(0, 0);
    showProperties();
    setLayerId(undefined);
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

  function edit(next: EditablePlan) {
    if (busy || saving.current || next === committed) return;
    history.current.undo.push(snapshot());
    history.current.redo = [];
    setPlan(next);
    setError(undefined);
  }

  function goHistory(direction: "undo" | "redo") {
    if (busy || saving.current) return;
    const next = history.current[direction].pop();
    if (!next) return;
    history.current[direction === "undo" ? "redo" : "undo"].push(snapshot());
    pendingFrame.current = next.frame;
    setPlan(next.plan);
    setSelection(next.selection);
    setTargeting(false);
  }

  function drag(
    selection: Selection,
    mode: DragMode,
    pixels: number,
    width: number,
    done: boolean,
    cancelled: boolean,
  ) {
    if (saving.current || !width) return;
    if (!gesture.current && !done) {
      gesture.current = {
        plan: committed,
        frame: player.current?.getCurrentFrame() ?? 0,
        selection,
      };
      player.current?.pause();
    }
    const active = gesture.current;
    if (!active) return;
    const originalDuration = planDuration(active.plan);
    const next = changeTimeline(
      active.plan,
      active.selection,
      mode,
      Math.round((pixels * originalDuration) / width),
      active.frame,
      snap ? Math.ceil((6 * originalDuration) / width) : 0,
    );
    if (!done) {
      if (mode === "move" && active.selection.effect === null) {
        const before = next.selection.scene < active.selection.scene;
        setDropFrame(
          next.plan === active.plan
            ? undefined
            : sceneOffset(active.plan, next.selection.scene + (before ? 0 : 1)),
        );
      } else setPreview(next.plan === active.plan ? undefined : next.plan);
      return;
    }
    gesture.current = null;
    setPreview(undefined);
    setDropFrame(undefined);
    if (cancelled || next.plan === active.plan) return;
    edit(next.plan);
    const local =
      active.frame - sceneOffset(active.plan, active.selection.scene);
    const effect = next.selection.effect;
    const item = next.plan.scenes[next.selection.scene];
    focusScene(
      next.plan,
      next.selection.scene,
      effect === null ? local : item.actions[effect].startFrame,
      effect,
    );
  }

  function updateScene(change: (scene: Scene) => Scene) {
    setError(undefined);
    edit({
      ...plan,
      scenes: plan.scenes.map((item, index) =>
        index === selection.scene ? change(item) : item,
      ),
    });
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
    const updated = { ...plan, scenes };
    edit(updated);
    focusScene(
      updated,
      next,
      (player.current?.getCurrentFrame() ?? 0) -
        sceneOffset(plan, selection.scene),
      selection.effect,
    );
    setError(undefined);
  }

  async function save() {
    if (busy || saving.current || gesture.current || !dirty || issue) return;
    saving.current = true;
    setBusy(true);
    setTargeting(false);
    setError(undefined);
    try {
      const result = await api<ProjectVideo>(
        `/workspace/${projectId}/video`,
        json("PATCH", {
          videoId: base?.id ?? null,
          revision: base?.revision ?? 0,
          plan,
        }),
      );
      setBase(result);
      setSaved(plan);
      await onSaved(result.id);
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function addEffect(kind: Action["kind"], selectedScene?: number) {
    if (busy || saving.current) return;
    setLayerId(undefined);
    const frame = player.current?.getCurrentFrame() ?? 0;
    const index = selectedScene ?? sceneAtFrame(plan, frame);
    if (index < 0) return;
    const current = plan.scenes[index];
    if (
      current.actions.length >= 20 ||
      (kind === "move_cursor" && current.durationInFrames < 2)
    ) {
      setError("noRoom");
      return;
    }
    const minimum = kind === "move_cursor" ? 2 : 1;
    const relative = frame - sceneOffset(plan, index);
    const startFrame =
      relative >= 0 && relative < current.durationInFrames
        ? Math.min(relative, current.durationInFrames - minimum)
        : 0;
    const area =
      kind === "zoom" || kind === "fade_in" || kind === "move_cursor"
        ? null
        : { x: 0.25, y: 0.35, width: 0.5, height: 0.2 };
    const effect: Action = {
      kind,
      startFrame,
      endFrame: Math.min(
        startFrame + projectVideo.fps,
        current.durationInFrames,
      ),
      enabled: true,
      area,
      ...(kind === "type_text" ? { typingStyle: {} } : {}),
      text: kind === "type_text" ? content("typeText") : null,
      count: kind === "reveal" ? 4 : null,
      ...(kind === "move_cursor" ? { path: [] } : {}),
    };
    edit({
      ...plan,
      scenes: plan.scenes.map((item, i) =>
        i === index ? { ...item, actions: [...item.actions, effect] } : item,
      ),
    });
    setSelection({ scene: index, effect: current.actions.length });
    setTargeting(kind === "move_cursor");
    setCatalog(false);
    seek(sceneOffset(plan, index) + startFrame);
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
    target =
      targeting === "sample"
        ? {
            scene: selection.scene,
            mode: "sample",
            apply: (background) => {
              updateEffect({
                typingStyle: { ...action.typingStyle, background },
              });
              setTargeting(false);
            },
          }
        : isRoute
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
          : {
              scene: selection.scene,
              mode: "area",
              action,
              apply: applyTarget,
            };
  }

  useEffect(() => {
    if (help) player.current?.pause();
  }, [help]);
  if (readOnly)
    return (
      <ProjectPlayer
        player={player}
        plan={plan}
        materials={materials}
        audioAssets={audioAssets}
      />
    );

  return (
    <div className="project-video-editor">
      {help === "tour" && <EditorTour close={() => setHelp(null)} />}
      {help === "commands" && (
        <CommandPalette
          close={() => setHelp(null)}
          commands={[
            { label: common("preview"), run: openPreview },
            { label: common("properties"), run: showProperties },
            {
              label: t("undo"),
              shortcut: "⌘ / Ctrl Z",
              disabled: busy || !history.current.undo.length,
              run: () => goHistory("undo"),
            },
            {
              label: t("redo"),
              shortcut: "⇧ ⌘ / Ctrl Z",
              disabled: busy || !history.current.redo.length,
              run: () => goHistory("redo"),
            },
            {
              label: t("previous"),
              run: () => seek((player.current?.getCurrentFrame() ?? 0) - 1),
            },
            {
              label: t("next"),
              run: () => seek((player.current?.getCurrentFrame() ?? 0) + 1),
            },
            {
              label: t("addEffect"),
              disabled: busy || !scene,
              run: () => {
                selectLayer();
                setCatalog(true);
              },
            },
            ...layers.map((layer, index) => ({
              label: `${index + 1} · ${displayLayer(layer, i18n.language)}`,
              run: () => selectLayer(layer.id),
            })),
          ]}
        />
      )}
      <div className="editor-preview" id="project-preview">
        {viewing && !playing && total > 0 && (
          <button
            className="edit-paused"
            type="button"
            onClick={editPausedFrame}
          >
            {common("frameEdit")}
          </button>
        )}
        {onBack && (
          <button
            className="return-project"
            hidden={viewing}
            type="button"
            disabled={busy}
            onClick={() => {
              if (!dirty || window.confirm(t("exit"))) onBack();
            }}
          >
            {t("back")}
          </button>
        )}
        {total ? (
          <ProjectPlayer
            player={player}
            plan={plan}
            materials={materials}
            audioAssets={audioAssets}
            editing={!viewing}
            canvas={
              viewing || busy || playing || !scene?.graphic
                ? undefined
                : {
                    sceneId: scene.id,
                    selected: chosen?.id,
                    select: selectLayer,
                    commit: changeLayers,
                    editText: () =>
                      requestAnimationFrame(() => {
                        const input =
                          document.querySelector<HTMLInputElement>(
                            "#layer-text",
                          );
                        input?.focus();
                        input?.select();
                      }),
                  }
            }
            target={viewing ? undefined : target}
          />
        ) : (
          <section className="panel">
            <h2>{t("first")}</h2>
          </section>
        )}
      </div>
      <div className="scene-editor" hidden={viewing}>
        <section className="panel workspace" aria-label={t("timeline")}>
          <div className="inspector-scroll" ref={inspector}>
            {!action && !catalog && (
              <fieldset disabled={busy}>
                <AudioFields
                  frames={total}
                  audio={plan.audio}
                  assets={audioAssets}
                  projectId={projectId}
                  refreshAssets={refreshAssets}
                  selected={chosen}
                  change={(audio) => edit({ ...plan, audio })}
                  changeRhythm={(rhythm) =>
                    changeLayers(
                      layers.map((l) =>
                        l.id === chosen?.id ? { ...l, rhythm } : l,
                      ),
                    )
                  }
                />
              </fieldset>
            )}
            {scene?.graphic && !action && !catalog && (
              <fieldset disabled={busy}>
                <LayerInspector
                  sceneNumber={selection.scene + 1}
                  format={plan.format ?? "9:16"}
                  key={`${viewerId}:${scene.id}`}
                  player={player}
                  offset={sceneOffset(plan, selection.scene)}
                  viewerId={viewerId}
                  layers={layers}
                  selected={chosen?.id}
                  select={selectLayer}
                  frames={scene.durationInFrames}
                  seekFrame={(frame) =>
                    seek(sceneOffset(plan, selection.scene) + frame)
                  }
                  resize={resizeScene}
                  commit={changeLayers}
                  materials={materials}
                />
              </fieldset>
            )}
            {catalog && scene && (
              <fieldset
                className="timeline-fields"
                aria-label={t("catalog")}
                disabled={busy}
              >
                {(Object.keys(effectCatalog) as Action["kind"][]).map(
                  (kind) => (
                    <button
                      type="button"
                      key={kind}
                      onClick={() => addEffect(kind)}
                    >
                      {t(kind)}
                    </button>
                  ),
                )}
              </fieldset>
            )}
            {scene && (!chosen || action) && (
              <fieldset className="timeline-inspector" disabled={busy}>
                <legend>
                  {t("scene")} {selection.scene + 1}
                  {action ? ` · ${t(action.kind)}` : ""}
                </legend>
                {scene.graphic && !action && (
                  <>
                    <GraphicFields
                      graphic={scene.graphic}
                      update={(graphic) =>
                        updateScene((item) => ({ ...item, graphic }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const scenes = plan.scenes.filter(
                          (_, index) => index !== selection.scene,
                        );
                        const updated = { ...plan, scenes };
                        edit(updated);
                        focusScene(
                          updated,
                          Math.max(
                            0,
                            Math.min(selection.scene, scenes.length - 1),
                          ),
                        );
                      }}
                    >
                      {t("deleteScene")}
                    </button>
                  </>
                )}
                <div className="timeline-fields">
                  <FrameField
                    label={t("duration")}
                    frames={scene.durationInFrames}
                    min={1}
                    change={resizeScene}
                  />
                  <button
                    type="button"
                    disabled={selection.scene === 0}
                    onClick={() => moveScene(-1)}
                  >
                    {t("earlier")}
                  </button>
                  <button
                    type="button"
                    disabled={selection.scene === plan.scenes.length - 1}
                    onClick={() => moveScene(1)}
                  >
                    {t("later")}
                  </button>
                  <button
                    type="button"
                    onClick={() => addEffect("move_cursor", selection.scene)}
                    disabled={
                      scene.durationInFrames < 2 || scene.actions.length >= 20
                    }
                  >
                    {t("addPath")}
                  </button>
                </div>
                {action && (
                  <>
                    <p className="muted">
                      {t("timing", {
                        start: seconds(action.startFrame),
                        duration: seconds(action.endFrame - action.startFrame),
                      })}
                    </p>
                    {action.kind === "type_text" && (
                      <label>
                        {t("effectText")}
                        <input
                          key={`${selection.scene}-${actionIndex}`}
                          defaultValue={action.text ?? ""}
                          maxLength={160}
                          onBlur={(e) => {
                            const text = e.currentTarget.value.trim();
                            if (text !== action.text)
                              updateEffect({ text: text || null });
                          }}
                        />
                      </label>
                    )}
                    {action.kind === "type_text" && (
                      <TypingInspector
                        action={action}
                        update={(typingStyle) => updateEffect({ typingStyle })}
                        sample={
                          scene.graphic
                            ? undefined
                            : () => {
                                select(selection);
                                setTargeting("sample");
                              }
                        }
                      />
                    )}
                    <div className="timeline-fields">
                      <button
                        type="button"
                        disabled={plan.scenes.length >= 10}
                        onClick={() => {
                          const copy = { ...scene, id: crypto.randomUUID() };
                          const scenes = [...plan.scenes];
                          scenes.splice(selection.scene + 1, 0, copy);
                          const updated = { ...plan, scenes };
                          edit(updated);
                          focusScene(updated, selection.scene + 1);
                        }}
                      >
                        {t("copyScene")}
                      </button>
                      <button
                        type="button"
                        disabled={scene.actions.length >= 20}
                        onClick={() => {
                          updateScene((item) => ({
                            ...item,
                            actions: [...item.actions, action],
                          }));
                          setSelection({
                            scene: selection.scene,
                            effect: scene.actions.length,
                          });
                          setTargeting(false);
                        }}
                      >
                        {t("copyEffect")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateScene((item) => ({
                            ...item,
                            actions: item.actions.filter(
                              (_, index) => index !== actionIndex,
                            ),
                          }));
                          setSelection({
                            scene: selection.scene,
                            effect: null,
                          });
                          setTargeting(false);
                        }}
                      >
                        {t("deleteEffect")}
                      </button>
                    </div>
                    <div className="timeline-fields">
                      <FrameField
                        label={t("effectStart")}
                        frames={action.startFrame}
                        min={0}
                        max={
                          action.enabled
                            ? Math.min(
                                action.endFrame,
                                scene.durationInFrames,
                              ) - (isRoute ? 2 : 1)
                            : undefined
                        }
                        change={(startFrame) =>
                          startFrame !== action.startFrame &&
                          updateEffect({ startFrame })
                        }
                      />
                      <FrameField
                        label={t("effectEnd")}
                        frames={action.endFrame}
                        min={
                          action.enabled
                            ? action.startFrame + (isRoute ? 2 : 1)
                            : 1
                        }
                        max={
                          action.enabled ? scene.durationInFrames : undefined
                        }
                        change={(endFrame) =>
                          endFrame !== action.endFrame &&
                          updateEffect({ endFrame })
                        }
                      />
                      <label className="chat-material">
                        <input
                          type="checkbox"
                          checked={action.enabled}
                          onChange={(event) =>
                            updateEffect({
                              enabled: event.currentTarget.checked,
                            })
                          }
                        />{" "}
                        {t("enabled")}
                      </label>
                      {isRoute && (
                        <label>
                          {t("cursorColor")}
                          <input
                            type="color"
                            value={action.cursorColor ?? defaultCursorColor}
                            onChange={(event) =>
                              updateEffect({
                                cursorColor: event.currentTarget.value,
                              })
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
                          {targeting ? t("done") : t("editPath")}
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
                            ? t("cancelTarget")
                            : action.kind === "click"
                              ? t("pickPoint")
                              : t("pickArea")}
                        </button>
                      )}
                    </div>
                    {targeting && isRoute && (
                      <>
                        <p role="status">
                          {t("points", {
                            used: path.length,
                            limit: cursorPointLimit,
                          })}
                        </p>
                        <div className="timeline-fields">
                          <button
                            type="button"
                            disabled={!path.length}
                            onClick={() =>
                              updateEffect({ path: path.slice(0, -1) })
                            }
                          >
                            {t("removePoint")}
                          </button>
                          <button
                            type="button"
                            disabled={!path.length}
                            onClick={() => updateEffect({ path: [] })}
                          >
                            {t("clearPath")}
                          </button>
                        </div>
                      </>
                    )}
                    {targeting === "sample" && (
                      <p role="status">{t("pickColor")}</p>
                    )}
                    {targeting === true && !isRoute && (
                      <p role="status">
                        {action.kind === "click"
                          ? t("clickImage")
                          : t("selectRect")}
                      </p>
                    )}
                  </>
                )}
              </fieldset>
            )}
            <fieldset className="timeline-fields" disabled={busy}>
              <FrameFormatField
                value={plan.format ?? "9:16"}
                change={(format) => edit({ ...plan, format })}
              />
              {!materialsInPlan.length && (
                <label>
                  {t("template")}
                  <select
                    value={template}
                    onChange={(event) =>
                      setTemplate(
                        graphicSchema.shape.template.parse(
                          event.currentTarget.value,
                        ),
                      )
                    }
                  >
                    <option value="blank">{t("blank")}</option>
                    <option value="title">{t("title")}</option>
                    <option value="statement">{t("statement")}</option>
                    <option value="cta">{t("cta")}</option>
                  </select>
                </label>
              )}
            </fieldset>
          </div>
          <div className="timeline-dock">
            {scene && (
              <Tracks
                selectedLayer={action || catalog ? undefined : chosen}
                adjustLayer={(next, done) => {
                  const original = committed.scenes[selection.scene];
                  if (!original?.graphic) return;
                  const updated = original.graphic.layers?.map((layer) =>
                    layer.id === next.id ? next : layer,
                  );
                  if (done) {
                    setPreview(undefined);
                    if (
                      updated &&
                      original.graphic.layers?.find(
                        (layer) => layer.id === next.id,
                      ) !== next
                    )
                      changeLayers(updated);
                  } else {
                    const replacement = {
                      ...original,
                      graphic: { ...original.graphic, layers: updated },
                    };
                    setPreview({
                      ...committed,
                      scenes: committed.scenes.map((s) =>
                        s === original ? replacement : s,
                      ),
                    });
                  }
                }}
                playing={playing}
                plan={plan}
                materials={materials}
                player={player}
                selection={selection}
                seek={(value) => {
                  setTargeting(false);
                  seek(value);
                }}
                select={select}
                drag={drag}
                dropFrame={dropFrame}
                disabled={busy}
              />
            )}
            <div className="save-strip">
              <div className="timeline-fields transport">
                {!materialsInPlan.length && (
                  <button
                    aria-label={t("addScene")}
                    title={t("addScene")}
                    type="button"
                    disabled={busy || plan.scenes.length >= 10}
                    onClick={() => {
                      const updated = {
                        ...plan,
                        scenes: [
                          ...plan.scenes,
                          newGraphicScene(
                            template,
                            template === "blank" ? "" : content(template),
                          ),
                        ],
                      };
                      showProperties();
                      setCatalog(false);
                      inspector.current?.scrollTo(0, 0);
                      edit(updated);
                      focusScene(updated, plan.scenes.length);
                    }}
                  >
                    <span aria-hidden="true">＋ {t("scene")}</span>
                  </button>
                )}

                <button
                  aria-label={t("addEffect")}
                  title={t("addEffect")}
                  type="button"
                  disabled={busy || !scene}
                  aria-expanded={catalog}
                  onClick={() => {
                    showProperties();
                    inspector.current?.scrollTo(0, 0);
                    setLayerId(undefined);
                    setCatalog(!catalog);
                  }}
                >
                  <span aria-hidden="true">＋ {t("effect")}</span>
                </button>
                <button
                  className="mini-action"
                  aria-label={t("previous")}
                  title={t("previous")}
                  type="button"
                  onClick={() =>
                    seek((player.current?.getCurrentFrame() ?? 0) - 1)
                  }
                >
                  <span aria-hidden="true">‹</span>
                </button>
                <button
                  className="mini-action"
                  aria-label={t("next")}
                  title={t("next")}
                  type="button"
                  onClick={() =>
                    seek((player.current?.getCurrentFrame() ?? 0) + 1)
                  }
                >
                  <span aria-hidden="true">›</span>
                </button>
                <button
                  className="mini-action"
                  aria-label={t("undo")}
                  title={t("undo")}
                  type="button"
                  disabled={busy || !history.current.undo.length}
                  onClick={() => goHistory("undo")}
                >
                  <span aria-hidden="true">↶</span>
                </button>
                <button
                  className="mini-action"
                  aria-label={t("redo")}
                  title={t("redo")}
                  type="button"
                  disabled={busy || !history.current.redo.length}
                  onClick={() => goHistory("redo")}
                >
                  <span aria-hidden="true">↷</span>
                </button>
                <label className="chat-material">
                  <input
                    type="checkbox"
                    checked={snap}
                    onChange={(e) => setSnap(e.currentTarget.checked)}
                  />
                  {t("snap")}
                </label>
              </div>
              <span role="status" className="muted">
                {dirty ? t("dirty") : video ? t("saved") : t("draft")}
              </span>
              {scene && issue && <p role="alert">{issue}</p>}
              {error && (
                <p role="alert">
                  {error === "noRoom" ? t(error) : errorMessage(error)}
                </p>
              )}
              <div className="timeline-fields">
                <button
                  aria-label={t("saveEdit")}
                  title={t("saveEdit")}
                  className="primary"
                  type="button"
                  disabled={!dirty || !!issue || busy}
                  onClick={save}
                >
                  <span aria-hidden="true">{t("save")}</span>
                </button>
                {dirty && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPlan(saved);
                      history.current = { undo: [], redo: [] };
                      setSelection({ scene: 0, effect: null });
                      setTargeting(false);
                      seek(0);
                      setError(undefined);
                    }}
                  >
                    {t("reset")}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function GraphicFields({
  graphic,
  update,
}: {
  graphic: NonNullable<Scene["graphic"]>;
  update: (graphic: NonNullable<Scene["graphic"]>) => void;
}) {
  const { t } = useTranslation("timeline");
  return (
    <div className="timeline-fields">
      {graphic.template !== "blank" && (
        <>
          {" "}
          <label>
            {t("title")}
            <input
              maxLength={120}
              value={graphic.title}
              onChange={(event) =>
                update({ ...graphic, title: event.currentTarget.value })
              }
            />
          </label>
          <label>
            {t("subtitle")}
            <textarea
              maxLength={220}
              value={graphic.subtitle}
              onChange={(event) =>
                update({ ...graphic, subtitle: event.currentTarget.value })
              }
            />
          </label>
        </>
      )}
      <label>
        {t("background")}
        <input
          type="color"
          value={graphic.background}
          onChange={(event) =>
            update({ ...graphic, background: event.currentTarget.value })
          }
        />
      </label>
      {graphic.template !== "blank" && (
        <label>
          {t("placement")}
          <select
            value={graphic.placement}
            onChange={(event) =>
              update({
                ...graphic,
                placement: graphicSchema.shape.placement.parse(
                  event.currentTarget.value,
                ),
              })
            }
          >
            <option value="start">{t("top")}</option>
            <option value="center">{t("center")}</option>
            <option value="end">{t("bottom")}</option>
          </select>
        </label>
      )}
    </div>
  );
}
