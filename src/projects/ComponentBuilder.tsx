import { useState } from "react";
import { type Layer, layerNames } from "../video/layers";
import {
  type ComponentPreset,
  componentSchema,
  instantiate,
  readComponents,
} from "./components";

export function ComponentBuilder({
  viewerId,
  layers,
  selected,
  insert,
  notify,
}: {
  viewerId: string;
  layers: Layer[];
  selected?: Layer;
  insert: (layers: Layer[]) => void;
  notify: (message: string) => void;
}) {
  const key = `cutroom:components:v1:${viewerId}`;
  const [items, setItems] = useState(() => readComponents(key));
  const [error, setError] = useState("");
  const available = layers.filter((l) => !l.hidden && !l.locked && !l.assetId);
  function store(next: ComponentPreset[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setError("");
      return true;
    } catch {
      setError("Не удалось сохранить компоненты в этом браузере.");
      return false;
    }
  }
  return (
    <div className="component-builder">
      {layers.length > 0 && (
        <details>
          <summary>Создать компонент</summary>
          <small>
            Выберите минимум два видимых незаблокированных слоя без изображений.
            Отметьте, что можно менять при вставке.
          </small>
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
                  setError(
                    parts.length < 2
                      ? "Выберите хотя бы два слоя."
                      : "Проверьте название и параметры слоёв.",
                  );
                  return;
                }
                if (store([...readComponents(key), parsed.data])) {
                  form.reset();
                  form.closest("details")?.removeAttribute("open");
                  notify(
                    "Компонент сохранён в этом браузере. Откройте «＋ Объект» → «Мои компоненты».",
                  );
                }
              }}
            >
              <input
                name="name"
                aria-label="Название компонента"
                placeholder="Название компонента"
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
              <button type="submit">Сохранить компонент</button>
            </form>
          )}
        </details>
      )}
      {items.length > 0 && (
        <>
          <strong className="library-title">Мои компоненты</strong>
          {items.map((item) => (
            <details key={item.id}>
              <summary>
                {item.name} · {item.parts.length}
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  insert(
                    instantiate(
                      item,
                      new FormData(e.currentTarget),
                      layers.length,
                    ),
                  );
                }}
              >
                {item.parts.map(({ layer: l, text, color }, i) => (
                  <div key={l.id}>
                    {text && (
                      <label>
                        {i + 1}. {l.name} · текст
                        <input
                          name={`text-${l.id}`}
                          defaultValue={l.text}
                          maxLength={220}
                        />
                      </label>
                    )}
                    {color && (
                      <label>
                        {i + 1}. {l.name} · цвет
                        <input
                          name={`color-${l.id}`}
                          type="color"
                          defaultValue={l.color}
                        />
                      </label>
                    )}
                    {color && l.keys && (
                      <small>
                        Новый цвет заменит цвет во всех ключевых кадрах слоя.
                      </small>
                    )}
                  </div>
                ))}
                {layers.length + item.parts.length > 30 ? (
                  <small>Недостаточно места в сцене. Максимум 30 слоёв.</small>
                ) : (
                  <button type="submit">Вставить компонент</button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Удалить компонент «${item.name}» из библиотеки?`,
                      )
                    )
                      store(
                        readComponents(key).filter((x) => x.id !== item.id),
                      );
                  }}
                >
                  Удалить из библиотеки
                </button>
              </form>
            </details>
          ))}
        </>
      )}
      {error && <small role="alert">{error}</small>}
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
        {index + 1}. {l.name || layerNames[l.kind]}
      </label>
      {active && (
        <div className="component-options">
          {["text", "player", "icon"].includes(l.kind) && (
            <label>
              <input type="checkbox" name={`text-${l.id}`} defaultChecked />
              Текст
            </label>
          )}
          {!l.emoji && !["chat", "icon"].includes(l.kind) && (
            <label>
              <input type="checkbox" name={`color-${l.id}`} />
              Цвет
            </label>
          )}
        </div>
      )}
    </div>
  );
}
