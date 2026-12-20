import { useRef, useState } from "react";
import { isEmoji } from "../video/keyframes";
import { expressions, type Layer, layerSchema } from "../video/layers";

const choices =
  "😀 😅 😂 🥹 😍 😎 🥳 🤩 🤔 🤯 😱 🥶 😭 🫠 😴 🤫 😈 🤡 👽 👻 🤖 🐱 🐶 🦊 🐼 🐸 🐥 🦄 👀 💪 👍 👏 🙌 👋 🫶 🤝 ❤️ 🩷 💔 💯 🔥 ✨ ⚡ 🌈 🎧 🎵 🚀 🎉".split(
    " ",
  );
export function EmojiFields({
  layer,
  patch,
}: {
  layer: Layer;
  patch: (p: Partial<Layer>) => void;
}) {
  const picker = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const choose = (emoji: string) => {
    const value = emoji.trim();
    if (!isEmoji(value)) {
      setInvalid(!!value);
      return;
    }
    setInvalid(false);
    patch({ emoji: value });
  };
  return (
    <>
      <label>
        Выражение
        <select
          value={layer.emoji ? "emoji" : (layer.expression ?? "smile")}
          onChange={(e) => {
            setInvalid(false);
            if (e.currentTarget.value === "emoji") {
              choose("😀");
              if (picker.current) picker.current.open = true;
              requestAnimationFrame(() => input.current?.focus());
            } else
              patch({
                emoji: undefined,
                expression: layerSchema.shape.expression.parse(
                  e.currentTarget.value,
                ),
              });
          }}
        >
          {Object.entries(expressions).map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
          <option value="emoji">Эмодзи с клавиатуры</option>
        </select>
      </label>
      <details ref={picker} className="emoji-choices">
        <summary>{layer.emoji ?? "☺"}　Выбрать эмодзи</summary>
        <label>
          Эмодзи с клавиатуры
          <input
            ref={input}
            aria-label="Свой эмодзи"
            placeholder="Вставьте один эмодзи"
            value={layer.emoji ?? ""}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              if (
                e.nativeEvent instanceof InputEvent &&
                e.nativeEvent.isComposing
              )
                return;
              const value = e.currentTarget.value;
              if (!value) {
                patch({ emoji: undefined });
                setInvalid(false);
                return;
              }
              choose(
                layer.emoji &&
                  value !== layer.emoji &&
                  value.startsWith(layer.emoji) &&
                  !isEmoji(value)
                  ? value.slice(layer.emoji.length)
                  : value,
              );
            }}
            onPaste={(e) => {
              e.preventDefault();
              choose(e.clipboardData.getData("text"));
            }}
          />
        </label>
        {invalid ? (
          <small role="alert">Выберите один эмодзи, например 👩🏽‍🚀.</small>
        ) : (
          <small>
            На Mac нажмите Ctrl + ⌘ + пробел, в Windows — Win + точка.
          </small>
        )}
        <div className="emoji-palette">
          {choices.map((emoji) => (
            <button
              type="button"
              aria-pressed={layer.emoji === emoji}
              onClick={() => choose(emoji)}
              key={emoji}
            >
              {emoji}
            </button>
          ))}
        </div>
      </details>
    </>
  );
}
