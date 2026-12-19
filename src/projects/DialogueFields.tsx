import { dialogueFrames, parseDialogue } from "../video/dialogue";
import { type Layer, layerSchema } from "../video/layers";
import { projectVideo } from "../video/project-plan";

export function DialogueFields({
  layer,
  patch,
  frames,
  resize,
}: {
  layer: Layer;
  patch: (changes: Partial<Layer>) => void;
  frames: number;
  resize: (n: number) => void;
}) {
  const text = layer.dialogue ?? "";
  const { error, messages } = parseDialogue(text);
  const duration = dialogueFrames(text, 1, projectVideo.fps);
  const fraction = ((layer.end ?? 100) - (layer.start ?? 0)) / 100;
  const seconds = (n: number) => (n / projectVideo.fps).toFixed(1);
  const suggested = Math.ceil(duration / Math.max(0.001, fraction));
  return (
    <>
      <label>
        Диалог
        <textarea
          rows={6}
          id="layer-text"
          aria-label="Диалог"
          value={text}
          placeholder="Имя: сообщение"
          onChange={(e) => patch({ dialogue: e.currentTarget.value })}
        />
      </label>
      {error ? (
        <small role="alert">{error}</small>
      ) : (
        <small>
          Реплик — {messages.length}. Каждая строка в формате «Имя: текст».
          Первый участник {layer.flip ? "слева" : "справа"}.
        </small>
      )}
      <label>
        Оформление
        <select
          value={layer.theme ?? "dark"}
          onChange={(e) =>
            patch({
              theme: layerSchema.shape.theme.parse(e.currentTarget.value),
            })
          }
        >
          <option value="dark">Ночь</option>
          <option value="light">Свет</option>
          <option value="glass">Только облачка</option>
        </select>
      </label>
      <div className="prop-grid">
        <label>
          Слева
          <input
            type="color"
            value={
              layer.incoming ??
              (layer.theme === "light" ? "#ffffff" : "#30394d")
            }
            onChange={(e) => patch({ incoming: e.currentTarget.value })}
          />
        </label>
        <label>
          Справа
          <input
            type="color"
            value={layer.color}
            onChange={(e) => patch({ color: e.currentTarget.value })}
          />
        </label>
      </div>
      <button type="button" onClick={() => patch({ flip: !layer.flip })}>
        Поменять стороны
      </button>
      <label className="chat-toggle">
        <input
          type="checkbox"
          checked={layer.typing !== false}
          onChange={(e) => patch({ typing: e.currentTarget.checked })}
        />
        Индикатор печати
      </label>
      <label className="chat-toggle">
        <input
          type="checkbox"
          checked={layer.emojiMotion !== false}
          onChange={(e) => patch({ emojiMotion: e.currentTarget.checked })}
        />
        Анимация эмоджи
      </label>
      <details>
        <summary>Темп · сцена {seconds(frames)} с</summary>
        <small>
          Сообщения укладываются в длительность слоя. Изменение темпа меняет
          длину всей сцены.
        </small>
        <label>
          Длительность сцены, с
          <input
            type="number"
            key={frames}
            min={0.1}
            step={0.1}
            defaultValue={seconds(frames)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              if (e.currentTarget.value === seconds(frames)) return;
              const n = e.currentTarget.valueAsNumber;
              if (
                n >= 0.1 &&
                Number.isSafeInteger(Math.round(n * projectVideo.fps))
              )
                resize(Math.round(n * projectVideo.fps));
              else e.currentTarget.value = seconds(frames);
            }}
          />
        </label>
        <button
          type="button"
          disabled={!!error || fraction <= 0}
          onClick={() => resize(suggested)}
        >
          Подобрать по тексту · {seconds(suggested)} с
        </button>
      </details>
    </>
  );
}
