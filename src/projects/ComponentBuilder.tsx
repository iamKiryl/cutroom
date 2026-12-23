import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { LibraryError, type LibraryNotice } from "../i18n/editor";
import type { Layer } from "../video/layers";
import type { FrameFormat } from "../video/project-plan";
import { ComponentCard } from "./ComponentCard";
import {
  type ComponentPreset,
  componentLimit,
  componentSchema,
  importComponent,
  readComponents,
} from "./components";

export function ComponentBuilder({
  viewerId,
  format,
  frames,
  layers,
  selected,
  insert,
  notify,
}: {
  viewerId: string;
  format: FrameFormat;
  frames: number;
  layers: Layer[];
  selected?: Layer;
  insert: (layers: Layer[]) => void;
  notify: (message: LibraryNotice) => void;
}) {
  const { t } = useTranslation("editor");
  const picker = useRef<HTMLInputElement>(null);
  const key = `cutroom:components:v1:${viewerId}`;
  const [items, setItems] = useState(() => readComponents(key));
  const [error, setError] = useState<
    | "componentFailed"
    | "two"
    | "checkLayers"
    | "openFailed"
    | LibraryError["key"]
  >();
  const available = layers.filter((l) => !l.hidden && !l.locked && !l.assetId);
  function store(next: ComponentPreset[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setError(undefined);
      return true;
    } catch {
      setError("componentFailed");
      return false;
    }
  }
  return (
    <div className="component-builder">
      {layers.length > 0 && (
        <details>
          <summary>{t("createComponent")}</summary>
          <small>{t("componentHint")}</small>
          {available.length >= 2 && (
            <form
              key={selected?.id}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fields = new FormData(form);
                const parts = available
                  .filter((l) => fields.has(l.id))
                  .map((layer) => ({
                    layer,
                    text: fields.has(`text-${layer.id}`),
                    color: fields.has(`color-${layer.id}`),
                  }));
                const parsed = componentSchema.safeParse({
                  id: crypto.randomUUID(),
                  name: fields.get("name"),
                  parts,
                });
                if (!parsed.success) {
                  setError(parts.length < 2 ? "two" : "checkLayers");
                  return;
                }
                if (store([...readComponents(key), parsed.data])) {
                  form.reset();
                  form.closest("details")?.removeAttribute("open");
                  notify("componentSaved");
                }
              }}
            >
              <input
                name="name"
                aria-label={t("componentName")}
                placeholder={t("componentName")}
                required
                maxLength={80}
              />
              {available.map((l, i) => (
                <Part
                  key={l.id}
                  layer={l}
                  index={i}
                  included={
                    selected?.group
                      ? selected.group === l.group
                      : l.id === selected?.id
                  }
                />
              ))}
              <button type="submit">{t("saveComponent")}</button>
            </form>
          )}
        </details>
      )}
      {items.length > 0 && (
        <>
          <strong className="library-title">{t("components")}</strong>
          {items.map((item) => (
            <ComponentCard
              key={item.id}
              item={item}
              format={format}
              frames={frames}
              used={layers.length}
              insert={insert}
              save={(next) =>
                store(
                  readComponents(key).map((x) => (x.id === item.id ? next : x)),
                )
              }
              remove={() =>
                store(readComponents(key).filter((x) => x.id !== item.id))
              }
            />
          ))}
        </>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label={t("file")}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            if (file.size > componentLimit) throw new LibraryError("fileLimit");
            const imported = importComponent(await file.text());
            const current = readComponents(key);
            if (current.some((x) => x.name === imported.name)) {
              const base = imported.name.slice(0, 70);
              let i = 2;
              do {
                imported.name = `${base} (${i++})`;
              } while (current.some((x) => x.name === imported.name));
            }
            if (store([...current, imported])) notify("imported");
          } catch (err) {
            setError(err instanceof LibraryError ? err.key : "openFailed");
          }
        }}
      />
      <button type="button" onClick={() => picker.current?.click()}>
        {t("importComponent")}
      </button>
      {error && <small role="alert">{t(error)}</small>}
    </div>
  );
}
function Part({
  layer: l,
  included,
  index,
}: {
  layer: Layer;
  included: boolean;
  index: number;
}) {
  const { t, i18n } = useTranslation("editor");
  const [active, setActive] = useState(included);
  return (
    <div>
      <label>
        <input
          type="checkbox"
          name={l.id}
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
        />
        {index + 1}. {displayLayer(l, i18n.language)}
      </label>
      {active && (
        <div className="component-options">
          {["text", "player", "icon"].includes(l.kind) && (
            <label>
              <input type="checkbox" name={`text-${l.id}`} defaultChecked />
              {t("text")}
            </label>
          )}
          {!l.emoji && !["chat", "icon"].includes(l.kind) && (
            <label>
              <input type="checkbox" name={`color-${l.id}`} />
              {t("color")}
            </label>
          )}
        </div>
      )}
    </div>
  );
}
