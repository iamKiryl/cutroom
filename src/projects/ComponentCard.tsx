import { Player } from "@remotion/player";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { LayerStack } from "../video/LayerStack";
import type { Layer } from "../video/layers";
import {
  type FrameFormat,
  frameDimensions,
  projectVideo,
} from "../video/project-plan";
import {
  type ComponentPreset,
  componentSchema,
  downloadComponent,
  instantiate,
} from "./components";

type Props = {
  item: ComponentPreset;
  frames: number;
  format: FrameFormat;
  used: number;
  insert: (layers: Layer[]) => void;
  save: (next: ComponentPreset) => boolean;
  remove: () => void;
};
export function ComponentCard(props: Props) {
  const [open, setOpen] = useState(false);
  const { item } = props;
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {item.name} · {item.parts.length}
      </summary>
      {open && <Editor {...props} />}
    </details>
  );
}
function Editor({ item, frames, format, used, insert, save, remove }: Props) {
  const { t, i18n } = useTranslation("editor");
  const [draft, setDraft] = useState(item);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<
    "checkComponent" | "updated" | "downloadFailed"
  >();
  const { width, height } = frameDimensions[format];
  const layers = draft.parts.map((p) => p.layer);
  function change(
    i: number,
    values: Partial<ComponentPreset["parts"][number]>,
  ) {
    setDraft({
      ...draft,
      parts: draft.parts.map((p, j) => (i === j ? { ...p, ...values } : p)),
    });
    setMessage(undefined);
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (editing) {
          const parsed = componentSchema.safeParse(draft);
          if (!parsed.success) {
            setMessage("checkComponent");
            return;
          }
          if (save(parsed.data)) {
            setEditing(false);
            setDraft(parsed.data);
            setMessage("updated");
          }
        } else insert(instantiate(item, new FormData(e.currentTarget), used));
      }}
    >
      <div className="component-preview">
        <Player
          component={LayerStack}
          inputProps={{ duration: frames, urls: {}, layers }}
          compositionWidth={width}
          compositionHeight={height}
          durationInFrames={frames}
          fps={projectVideo.fps}
          initialFrame={Math.floor(frames / 2)}
          loop
          allowFullscreen={false}
          showVolumeControls={false}
          initiallyMuted
          controls
          style={{
            width: "100%",
            maxWidth: Math.round((265 * width) / height),
          }}
        />
      </div>
      {editing && (
        <label>
          {t("name")}
          <input
            aria-label={t("rename")}
            required
            maxLength={80}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
      )}
      {draft.parts.map(({ layer: l, text, color }, i) => {
        const title = `${i + 1}. ${displayLayer(l, i18n.language)}`;
        const canText = ["text", "player", "icon"].includes(l.kind);
        const canColor = !l.emoji && !["chat", "icon"].includes(l.kind);
        return (
          <div key={l.id}>
            {editing && canText && (
              <label>
                <input
                  type="checkbox"
                  checked={text}
                  onChange={(e) => change(i, { text: e.target.checked })}
                />
                {t("editText")}
              </label>
            )}
            {(editing ? canText : text) && (
              <label>
                {title} · {t("text")}
                <input
                  name={`text-${l.id}`}
                  maxLength={220}
                  value={l.text}
                  onChange={(e) =>
                    change(i, { layer: { ...l, text: e.target.value } })
                  }
                />
              </label>
            )}
            {editing && canColor && (
              <label>
                <input
                  type="checkbox"
                  checked={color}
                  onChange={(e) => change(i, { color: e.target.checked })}
                />
                {t("editColor")}
              </label>
            )}
            {(editing ? canColor : color) && (
              <>
                <label>
                  {title} · {t("color")}
                  <input
                    name={`color-${l.id}`}
                    type="color"
                    value={l.color}
                    onChange={(e) => {
                      const tint = e.target.value;
                      const original = item.parts[i].layer;
                      change(i, {
                        layer: {
                          ...l,
                          color: tint,
                          keys:
                            tint === original.color
                              ? original.keys
                              : l.keys?.map((k) => ({ ...k, color: tint })),
                        },
                      });
                    }}
                  />
                </label>
                {l.keys && <small>{t("replaceColor")}</small>}
              </>
            )}
          </div>
        );
      })}
      {editing ? (
        <>
          <button type="submit">{t("saveChanges")}</button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setDraft(item);
              setMessage(undefined);
            }}
          >
            {t("cancel")}
          </button>
        </>
      ) : (
        <>
          {used + layers.length > 30 ? (
            <small>{t("full")}</small>
          ) : (
            <button type="submit">{t("insert")}</button>
          )}
          <div className="component-actions">
            <button
              type="button"
              onClick={() => {
                setEditing(true);
                setMessage(undefined);
              }}
            >
              {t("edit")}
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  downloadComponent(item);
                } catch {
                  setMessage("downloadFailed");
                }
              }}
            >
              {t("download")}
            </button>
            <button
              type="button"
              aria-label={t("deletePreset")}
              onClick={() => {
                if (window.confirm(t("confirmComponent", { name: item.name })))
                  remove();
              }}
            >
              ×
            </button>
          </div>
        </>
      )}
      {message && <small role="status">{t(message)}</small>}
    </form>
  );
}
