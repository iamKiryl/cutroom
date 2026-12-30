import type { PlayerRef } from "@remotion/player";
import {
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { LibraryError, type LibraryNotice } from "../i18n/editor";
import {
  animatedFields,
  keyAtFrame,
  offsetKeys,
  putKey,
  sample,
} from "../video/keyframes";
import {
  accents,
  axisLimits,
  createLayer,
  keepInFrame,
  type Layer,
  type LayerKind,
  layerNames,
  layerSchema,
  motions,
  skins,
  transitionCurve,
  transitionCurves,
  transitionFrame,
  transitionStyle,
  transitionTimes,
} from "../video/layers";
import { type FrameFormat, projectVideo } from "../video/project-plan";
import { BlockCard } from "./BlockCard";
import { ComponentBuilder } from "./ComponentBuilder";
import { DialogueFields } from "./DialogueFields";
import { EmojiFields } from "./EmojiFields";
import { KeyframeFields } from "./KeyframeFields";
import {
  blockFileLimit,
  canSavePreset,
  copyPreset,
  downloadBlock,
  importBlock,
  readPresets,
} from "./layer-presets";
import { layerRange, retimeLayer } from "./layer-time";
import type { Material } from "./types";

export function LayerInspector({
  sceneNumber,
  layers,
  player,
  offset,
  frames,
  format,
  seekFrame,
  resize,
  viewerId,
  selected,
  select,
  commit,
  materials,
}: {
  sceneNumber: number;
  layers: Layer[];
  player: RefObject<PlayerRef | null>;
  offset: number;
  frames: number;
  format: FrameFormat;
  seekFrame: (frame: number) => void;
  resize: (frames: number) => void;
  viewerId?: string;
  selected?: string;
  select: (id?: string) => void;
  commit: (next: Layer[]) => void;
  materials: Material[];
}) {
  const { t: catalog } = useTranslation("catalog");
  const { t, i18n } = useTranslation("editor");
  const picker = useRef<HTMLInputElement>(null);
  const { t: content } = useTranslation("content");
  const language = i18n.language === "en" ? "en" : "ru";
  const blocks = useMemo(
    () =>
      (["chat", "player", "face", "record"] as const).map((kind) => {
        const layer = createLayer(kind);
        if (kind === "chat") {
          layer.dialogue = content("sample");
          layer.statusLanguage = language;
        }
        return layer;
      }),
    [content, language],
  );
  const storageKey = `cutroom:presets:v1:${viewerId}`;
  const [presets, setPresets] = useState(() => readPresets(storageKey));
  const [notice, setNotice] = useState<LibraryNotice | LibraryError["key"]>();
  function storePresets(next: Layer[], message: LibraryNotice) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setPresets(next);
      setNotice(message);
    } catch {
      setNotice("presetError");
    }
  }
  const { t: common } = useTranslation("common");
  const { t: timeline } = useTranslation("timeline");
  const [group, setGroup] = useState<string>();
  const [adding, setAdding] = useState(false);
  const index = layers.findIndex((l) => l.id === selected);
  const source = layers[index];
  const [frame, setFrame] = useState(0);
  useLayoutEffect(() => {
    const current = player.current;
    if (!current) return;
    const sync = () =>
      setFrame(
        Math.max(0, Math.min(frames - 1, current.getCurrentFrame() - offset)),
      );
    sync();
    current.addEventListener("frameupdate", sync);
    current.addEventListener("seeked", sync);
    current.addEventListener("pause", sync);
    current.addEventListener("ended", sync);
    return () => {
      current.removeEventListener("frameupdate", sync);
      current.removeEventListener("seeked", sync);
      current.removeEventListener("pause", sync);
      current.removeEventListener("ended", sync);
    };
  }, [player, offset, frames]);
  const at = source ? keyAtFrame(source, frame, frames) : 0;
  const layer = source ? sample(source, at) : source;
  const range = layer ? layerRange(layer, frames) : undefined;
  const listRef = useRef<HTMLDivElement>(null);
  const activeGroup =
    group && layers.some((item) => item.group === group) ? group : undefined;
  useLayoutEffect(() => {
    if (!selected) return;
    const list = listRef.current;
    const button = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (list && button) {
      const offset =
        button.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (offset < 0 || offset + button.offsetHeight > list.clientHeight)
        list.scrollTop += offset;
    }
  }, [selected]);
  function timing(edge: "start" | "end") {
    if (!range || frames < 2) return null;
    const value = range[edge];
    const seconds = (n: number) => Number((n / projectVideo.fps).toFixed(2));
    return (
      <label>
        {common(edge === "start" ? "layerStart" : "layerEnd")}
        <input
          type="number"
          step="0.01"
          min={0}
          max={seconds(frames)}
          key={source.id + edge + value}
          defaultValue={seconds(value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const next = retimeLayer(
              source,
              frames,
              edge,
              Math.round(e.currentTarget.valueAsNumber * projectVideo.fps) -
                value,
            );
            e.currentTarget.value = String(
              seconds(layerRange(next, frames)[edge]),
            );
            if (next !== source) saveLayer(next);
          }}
        />
      </label>
    );
  }
  const times = layer ? transitionTimes(layer) : { entry: 0, leave: 0 };
  const full = layers.length >= 30;
  function add(kind: LayerKind, assetId?: string) {
    const next = createLayer(kind, assetId);
    if (kind === "text") next.text = content("yourText");
    if (kind === "chat") {
      next.dialogue = content("sample");
      next.statusLanguage = language;
    }
    insert(next);
  }
  function insert(next: Layer) {
    setNotice(undefined);
    commit([...layers, next]);
    select(next.id);
    setAdding(false);
  }
  function saveLayer(updated: Layer) {
    player.current?.pause();
    commit(layers.map((l) => (l === source ? updated : l)));
  }
  function patch(changes: Partial<Layer>) {
    if (source.keys && animatedFields.some((k) => k in changes)) {
      saveLayer(putKey(source, at, keepInFrame({ ...layer, ...changes })));
    } else saveLayer(keepInFrame({ ...source, ...changes }));
  }
  function edge(incoming: boolean) {
    const { entry, leave } = times;
    const length = incoming ? entry : leave;
    const available = 100 - (incoming ? leave : entry);
    const key = incoming ? "entrance" : "exit";
    const timing = incoming ? "fadeIn" : "fadeOut";
    const labels = {
      fade: t("fade"),
      zoom: incoming ? t("inZoom") : t("outZoom"),
      pop: t("spring"),
      left: incoming ? t("fromLeft") : t("toLeft"),
      right: incoming ? t("fromRight") : t("toRight"),
      top: incoming ? t("fromTop") : t("toTop"),
      bottom: incoming ? t("fromBottom") : t("toBottom"),
      blur: t("blur"),
    };
    return (
      <label>
        {incoming ? t("entry") : t("exit")}
        <select
          value={length ? (layer[key] ?? "fade") : "none"}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "none") patch({ [key]: undefined, [timing]: 0 });
            else
              patch({
                [key]: transitionStyle.parse(value),
                [timing]: length || Math.min(15, available),
              });
          }}
        >
          <option value="none">{t("noEffect")}</option>
          {transitionStyle.options.map((value) => (
            <option disabled={!available} key={value} value={value}>
              {labels[value]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function reorder(offset: number) {
    const next = [...layers];
    next.splice(index, 1);
    next.splice(index + offset, 0, source);
    commit(next);
  }
  function number(
    label: string,
    key:
      | "x"
      | "y"
      | "width"
      | "height"
      | "angle"
      | "size"
      | "radius"
      | "opacity"
      | "start"
      | "end"
      | "fadeIn"
      | "fadeOut"
      | "repeat"
      | "dx"
      | "dy"
      | "bars"
      | "playAt",
    fallback = 0,
    min = 0,
    max = 100,
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          step={key === "repeat" || key === "bars" ? 1 : 0.1}
          min={min}
          max={max}
          key={layer.id + key + String(layer[key] ?? fallback)}
          defaultValue={layer[key] ?? fallback}
          onBlur={(e) => {
            const n = e.currentTarget.valueAsNumber;
            if (
              Number.isFinite(n) &&
              n >= min &&
              n <= max &&
              (!["repeat", "bars"].includes(key) || Number.isInteger(n))
            ) {
              if (n !== (layer[key] ?? fallback)) patch({ [key]: n });
            } else e.currentTarget.value = String(layer[key] ?? fallback);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
    );
  }
  return (
    <div className="layers">
      <div className="layer-heading">
        <strong>
          {t("layers")} · {layers.length}
        </strong>
        {layers.length > 0 && (
          <button
            type="button"
            aria-expanded={adding}
            disabled={full}
            onClick={() => setAdding(!adding)}
          >
            {t("add")}
          </button>
        )}
      </div>
      {viewerId && (adding || !layers.length || full) && (
        <ComponentBuilder
          frames={frames}
          format={format}
          key={viewerId}
          viewerId={viewerId}
          layers={layers}
          selected={source}
          notify={setNotice}
          insert={(parts) => {
            setNotice(undefined);
            commit([...layers, ...parts]);
            select(parts[parts.length - 1].id);
            setAdding(false);
          }}
        />
      )}
      {(adding || !layers.length) && !full && (
        <div className="insert-grid">
          <strong className="library-title">{t("blocks")}</strong>
          {blocks.map((block) => (
            <BlockCard
              key={block.kind}
              layer={block}
              insert={() => add(block.kind)}
            />
          ))}
          <strong className="library-title">{t("elements")}</strong>
          {(Object.keys(layerNames) as LayerKind[])
            .filter((k) => k !== "image" && !blocks.some((b) => b.kind === k))
            .map((kind) => (
              <button type="button" key={kind} onClick={() => add(kind)}>
                {catalog(`layerNames.${kind}`)}
              </button>
            ))}
          {viewerId && (
            <>
              <input
                hidden
                ref={picker}
                type="file"
                accept=".json,application/json"
                aria-label={t("presetFile")}
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (!file) return;
                  try {
                    if (file.size > blockFileLimit)
                      throw new LibraryError("presetLimit");
                    const imported = importBlock(await file.text());
                    storePresets(
                      [...readPresets(storageKey), imported],
                      "presetAdded",
                    );
                  } catch (err) {
                    setNotice(
                      err instanceof LibraryError ? err.key : "importFailed",
                    );
                  }
                }}
              />
              <button
                type="button"
                className="library-title"
                onClick={() => picker.current?.click()}
              >
                {t("importBlock")}
              </button>
            </>
          )}
          {presets.length > 0 && (
            <details className="preset-list" open>
              <summary>{t("myPresets")}</summary>
              {presets.map((item) => (
                <div key={item.id} className="layer-heading">
                  <BlockCard
                    layer={item}
                    insert={() => insert(copyPreset(item))}
                  />
                  <button
                    type="button"
                    aria-label={t("downloadPreset", { name: item.name })}
                    title={t("downloadJson")}
                    onClick={() => downloadBlock(item)}
                  >
                    ↓ JSON
                  </button>
                  <button
                    type="button"
                    aria-label={t("removePreset", { name: item.name })}
                    onClick={() => {
                      if (
                        window.confirm(t("confirmPreset", { name: item.name }))
                      )
                        storePresets(
                          readPresets(storageKey).filter(
                            (p) => p.id !== item.id,
                          ),
                          "presetDeleted",
                        );
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </details>
          )}
          {materials.length > 0 ? (
            <select
              aria-label={t("addImage")}
              value=""
              onChange={(e) => add("image", e.currentTarget.value)}
            >
              <option value="" disabled>
                {t("imageChoice")}
              </option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : (
            <small>{t("uploadHint")}</small>
          )}
        </div>
      )}
      {notice && <small role="status">{t(notice)}</small>}
      {(layer || activeGroup) && (
        <div className="layer-path">
          <button
            type="button"
            onClick={() => {
              setGroup(undefined);
              select();
            }}
          >
            {timeline("scene")} {sceneNumber}
          </button>
          {(layer ? layer.group : activeGroup) && (
            <>
              {" "}
              /{" "}
              <button
                type="button"
                title={common("groupBack")}
                onClick={() => {
                  setGroup(layer?.group ?? activeGroup);
                  select();
                }}
              >
                {common("groupPath")}
              </button>
            </>
          )}
          {layer && <span> / {displayLayer(layer, i18n.language)}</span>}
        </div>
      )}
      {layers.length > 0 && (
        <div className="layer-list" ref={listRef}>
          {layers
            .filter(
              (item) => !activeGroup || layer || item.group === activeGroup,
            )
            .reverse()
            .map((l) => (
              <button
                type="button"
                key={l.id}
                aria-pressed={selected === l.id}
                onClick={() => select(l.id === selected ? undefined : l.id)}
              >
                <span style={{ background: l.color }} />
                {l.emoji} {displayLayer(l, i18n.language)}
                {l.keys ? " ◆" : ""}
                {l.hidden ? t("hidden") : ""}
                {l.locked ? t("locked") : ""}
                {l.group ? t("group") : ""}
              </button>
            ))}
        </div>
      )}
      {layer && (
        <>
          <div className="layer-quick">
            <button
              type="button"
              disabled={layer.locked}
              onClick={() =>
                patch({
                  x: (100 - layer.width) / 2,
                  y: (100 - layer.height) / 2,
                })
              }
            >
              {t("center")}
            </button>
            <button
              type="button"
              disabled={full || layer.locked}
              onClick={() => {
                const copy = {
                  ...offsetKeys(source, 3, 3),
                  id: crypto.randomUUID(),
                  group: undefined,
                  x: Math.min(axisLimits(source.width).max, source.x + 3),
                  y: Math.min(axisLimits(source.height).max, source.y + 3),
                };
                commit([...layers, copy]);
                select(copy.id);
              }}
            >
              {t("duplicate")}
            </button>
            <button
              type="button"
              aria-pressed={!!layer.hidden}
              onClick={() => patch({ hidden: !layer.hidden })}
            >
              {layer.hidden ? t("show") : t("hide")}
            </button>
            <button
              type="button"
              aria-pressed={!!layer.locked}
              onClick={() => patch({ locked: !layer.locked })}
            >
              {layer.locked ? t("unlock") : t("lock")}
            </button>
          </div>
          {layer.locked && <small>{common("lockedHint")}</small>}
          {layer.hidden && <small>{common("hiddenHint")}</small>}
          <fieldset disabled={layer.locked} className="layer-props">
            {["text", "player", "icon"].includes(layer.kind) && (
              <label>
                {layer.kind === "player" ? t("trackTitle") : t("objectText")}
                <input
                  id="layer-text"
                  value={layer.text}
                  maxLength={220}
                  onChange={(e) => patch({ text: e.currentTarget.value })}
                />
              </label>
            )}
            {layer.kind === "chat" && (
              <DialogueFields
                layer={layer}
                patch={patch}
                frames={frames}
                resize={resize}
              />
            )}
            {layer.kind === "face" && (
              <EmojiFields
                key={`emoji-${layer.id}`}
                layer={layer}
                patch={patch}
              />
            )}
            <div className="prop-grid">
              {timing("start")}
              {timing("end")}
            </div>
            {range && (frame < range.start || frame >= range.end) && (
              <button
                className="locate-layer"
                type="button"
                onClick={() => seekFrame(range.start)}
              >
                {common("outside")}
              </button>
            )}
            <small>
              {source.keys?.length ? common("keyHint") : common("trimHint")}
            </small>
            <details>
              <summary>{t("position")}</summary>
              <label>
                {t("layerName")}
                <input
                  maxLength={80}
                  value={
                    layer.name === layerNames[layer.kind]
                      ? displayLayer(layer, i18n.language)
                      : layer.name
                  }
                  onChange={(e) => patch({ name: e.currentTarget.value })}
                />
              </label>
              <div className="prop-grid">
                {number(
                  "X, %",
                  "x",
                  0,
                  axisLimits(layer.width).min,
                  axisLimits(layer.width).max,
                )}
                {number(
                  "Y, %",
                  "y",
                  0,
                  axisLimits(layer.height).min,
                  axisLimits(layer.height).max,
                )}
                {number(t("angle"), "angle", 0, -360, 360)}
                {number(t("opacity"), "opacity", 100)}
              </div>
              <div className="timeline-fields">
                <button
                  type="button"
                  disabled={index === layers.length - 1}
                  onClick={() => reorder(1)}
                >
                  {t("higher")}
                </button>
                <button
                  type="button"
                  disabled={!index}
                  onClick={() => reorder(-1)}
                >
                  {t("lower")}
                </button>
              </div>
              {layer.group ? (
                <button
                  type="button"
                  onClick={() => patch({ group: undefined })}
                >
                  {t("ungroup")}
                </button>
              ) : (
                <label>
                  {t("together")}
                  <select
                    value=""
                    onChange={(e) => {
                      const other = layers.find(
                        (l) => l.id === e.currentTarget.value,
                      );
                      if (!other) return;
                      const group = other.group ?? crypto.randomUUID();
                      commit(
                        layers.map((l) =>
                          l === other || l === source ? { ...l, group } : l,
                        ),
                      );
                    }}
                  >
                    <option value="">{t("choose")}</option>
                    {layers
                      .filter((l) => l !== source && !l.locked)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {displayLayer(l, i18n.language)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </details>
            <KeyframeFields
              layer={source}
              frame={frame}
              frames={frames}
              at={at}
              seek={seekFrame}
              save={saveLayer}
            />
            {layer.kind === "player" && (
              <div className="prop-grid">
                <label>
                  {t("skin")}
                  <select
                    value={layer.skin ?? "silver"}
                    onChange={(e) =>
                      patch({
                        skin: layerSchema.shape.skin.parse(
                          e.currentTarget.value,
                        ),
                      })
                    }
                  >
                    {Object.entries(skins).map(([key]) => (
                      <option key={key} value={key}>
                        {catalog(`skins.${key as keyof typeof skins}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {number(t("bars"), "bars", 24, 6, 48)}
              </div>
            )}
            {layer.kind === "chat" || layer.emoji ? null : layer.kind ===
              "image" ? (
              <label>
                {t("fit")}
                <select
                  value={layer.fit ?? "contain"}
                  onChange={(e) =>
                    patch({
                      fit:
                        e.currentTarget.value === "cover" ? "cover" : "contain",
                    })
                  }
                >
                  <option value="contain">{t("contain")}</option>
                  <option value="cover">{t("cover")}</option>
                </select>
              </label>
            ) : (
              <label>
                {t("objectColor")}
                <input
                  type="color"
                  value={layer.color}
                  onChange={(e) => patch({ color: e.currentTarget.value })}
                />
              </label>
            )}
            <div className="prop-grid">
              {number(t("width"), "width", 1, 1)}
              {number(t("height"), "height", 1, 1)}
              {(layer.kind === "text" || layer.kind === "icon") &&
                number(t("size"), "size", 7, 1, 30)}
              {layer.kind === "rect" && number(t("radius"), "radius")}
              {layer.kind === "player" && number(t("playAt"), "playAt", 20)}
              {layer.kind === "text" && (
                <label>
                  {t("font")}
                  <select
                    value={layer.font ?? "sans"}
                    onChange={(e) =>
                      patch({
                        font: layerSchema.shape.font.parse(
                          e.currentTarget.value,
                        ),
                      })
                    }
                  >
                    <option value="sans">Roboto</option>
                    <option value="serif">Noto Serif</option>
                    <option value="mono">Mono</option>
                  </select>
                </label>
              )}
            </div>
            <details>
              <summary>{t("animation")}</summary>
              <label>
                {t("motion")}
                <select
                  value={layer.motion ?? "none"}
                  onChange={(e) =>
                    patch({
                      motion: layerSchema.shape.motion.parse(
                        e.currentTarget.value,
                      ),
                    })
                  }
                >
                  {Object.entries(motions)
                    .filter(([k]) => k !== "type" || layer.kind === "text")
                    .map(([key]) => (
                      <option key={key} value={key}>
                        {catalog(`motions.${key as keyof typeof motions}`)}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                {t("extra")}
                <select
                  value={layer.rhythm ?? "none"}
                  onChange={(e) =>
                    patch({
                      rhythm: layerSchema.shape.rhythm.parse(
                        e.currentTarget.value,
                      ),
                    })
                  }
                >
                  <option value="none">{t("none")}</option>
                  <option value="bounce">{t("bounce")}</option>
                  <option value="shake">{t("shake")}</option>
                  <option value="glow">{t("glow")}</option>
                </select>
              </label>
              <div className="prop-grid">
                {number(t("start"), "start")}
                {number(t("end"), "end", 100)}

                {layer.motion === "move" && (
                  <>
                    {number(t("dx"), "dx", 15, -100)}
                    {number(t("dy"), "dy", 0, -100)}
                  </>
                )}
                {((layer.motion && layer.motion !== "none") ||
                  (layer.rhythm && layer.rhythm !== "none")) &&
                  number(t("repeat"), "repeat", 1, 1, 20)}
              </div>
              <div className="prop-grid">
                {edge(true)}
                {edge(false)}
                {number(
                  t("fadeIn"),
                  "fadeIn",
                  times.entry,
                  0,
                  100 - times.leave,
                )}
                {number(
                  t("fadeOut"),
                  "fadeOut",
                  times.leave,
                  0,
                  100 - times.entry,
                )}
              </div>
              {(times.entry > 0 || times.leave > 0) && (
                <label>
                  {t("easing")}
                  <select
                    value={transitionCurve(layer)}
                    onChange={(event) =>
                      patch({
                        curve: layerSchema.shape.curve.parse(
                          event.currentTarget.value,
                        ),
                      })
                    }
                  >
                    {Object.entries(transitionCurves).map(([v]) => (
                      <option key={v} value={v}>
                        {catalog(
                          `transitionCurves.${v as keyof typeof transitionCurves}`,
                        )}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(times.entry > 0 || times.leave > 0) && (
                <div className="transition-jump">
                  <small>{t("jump")}</small>
                  <div>
                    {(["entry", "middle", "leave"] as const).map((part) => (
                      <button
                        type="button"
                        key={part}
                        disabled={part !== "middle" && !times[part]}
                        onClick={() =>
                          seekFrame(transitionFrame(layer, frames, part))
                        }
                      >
                        {part === "entry"
                          ? t("entry")
                          : part === "leave"
                            ? t("exit")
                            : t("middle")}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {layer.group && layer.motion !== "type" && (
                <button
                  type="button"
                  onClick={() => {
                    const {
                      motion,
                      rhythm,
                      dx,
                      dy,
                      repeat,
                      start,
                      end,
                      fadeIn,
                      fadeOut,
                      entrance,
                      exit,
                      curve,
                    } = layer;
                    commit(
                      layers.map((item) =>
                        item.group === layer.group && !item.locked
                          ? {
                              ...item,
                              motion,
                              rhythm,
                              dx,
                              dy,
                              repeat,
                              start,
                              end,
                              fadeIn,
                              fadeOut,
                              entrance,
                              exit,
                              curve,
                            }
                          : item,
                      ),
                    );
                  }}
                >
                  {t("applyGroup")}
                </button>
              )}
              <small>{t("timingHelp")}</small>
            </details>
            <details>
              <summary>{t("surround")}</summary>
              <label>
                {t("accent")}
                <select
                  value={layer.accent ?? "none"}
                  onChange={(e) =>
                    patch({
                      accent: layerSchema.shape.accent.parse(
                        e.currentTarget.value,
                      ),
                    })
                  }
                >
                  {Object.entries(accents).map(([key]) => (
                    <option key={key} value={key}>
                      {catalog(`accents.${key as keyof typeof accents}`)}
                    </option>
                  ))}
                </select>
              </label>
              {layer.accent && layer.accent !== "none" && (
                <>
                  <label>
                    {t("effectColor")}
                    <input
                      type="color"
                      value={layer.accentColor ?? "#ffe18b"}
                      onChange={(e) =>
                        patch({ accentColor: e.currentTarget.value })
                      }
                    />
                  </label>
                  <label>
                    {t("intensity")}
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={layer.intensity ?? 60}
                      onChange={(e) =>
                        patch({ intensity: e.currentTarget.valueAsNumber })
                      }
                    />
                  </label>
                </>
              )}
            </details>
            {(layer.kind === "player" ||
              layer.kind === "face" ||
              (layer.accent && layer.accent !== "none")) && (
              <label>
                {t("speed")} · {layer.speed ?? 1}×
                <input
                  type="range"
                  min={0.25}
                  max={3}
                  step={0.25}
                  value={layer.speed ?? 1}
                  onChange={(e) =>
                    patch({ speed: e.currentTarget.valueAsNumber })
                  }
                />
              </label>
            )}
            {viewerId && canSavePreset(source) && (
              <details key={layer.id}>
                <summary>{t("saveAs")}</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(
                      new FormData(e.currentTarget).get("presetName") ?? "",
                    ).trim();
                    if (!name) return;
                    storePresets(
                      [...readPresets(storageKey), copyPreset(source, name)],
                      "savedPreset",
                    );
                  }}
                >
                  <label>
                    {t("presetName")}
                    <input
                      name="presetName"
                      defaultValue={displayLayer(layer, i18n.language)}
                      required
                      maxLength={60}
                      pattern=".*\S.*"
                    />
                  </label>
                  <button type="submit">{t("savePreset")}</button>
                </form>
              </details>
            )}

            <div className="timeline-fields">
              <button
                className="danger"
                type="button"
                onClick={() => {
                  commit(layers.filter((l) => l !== source));
                  select();
                }}
              >
                {t("deleteObject")}
              </button>
            </div>
          </fieldset>
        </>
      )}
    </div>
  );
}
