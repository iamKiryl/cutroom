import {
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  effectCommand,
  insertEffect,
  matchingEffects,
} from "./effect-commands";

export default function BriefInput({
  value,
  change,
  disabled,
}: {
  value: string;
  change: (value: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<{ value: string; position: number } | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [limit, setLimit] = useState(false);
  const command =
    caret === null || disabled ? null : effectCommand(value, caret);
  const matches = command ? matchingEffects(command.query) : [];
  const active = Math.min(highlighted, matches.length - 1);

  useLayoutEffect(() => {
    const pending = pendingCaret.current;
    if (!pending || pending.value !== value) return;
    pendingCaret.current = null;
    input.current?.focus();
    input.current?.setSelectionRange(pending.position, pending.position);
  }, [value]);

  function showAt(index: number) {
    setCaret(index);
    setHighlighted(0);
    setLimit(false);
  }

  function pick(label: string) {
    if (!command) return;
    const next = insertEffect(value, command, label);
    if (next.value.length > 2000) {
      setLimit(true);
      return;
    }
    pendingCaret.current = { value: next.value, position: next.caret };
    change(next.value);
    setCaret(null);
    setLimit(false);
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || !command) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setCaret(null);
    } else if (
      matches.length &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")
    ) {
      event.preventDefault();
      setHighlighted(
        (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) %
          matches.length,
      );
    } else if (event.key === "Enter" && matches[active] && !event.shiftKey) {
      event.preventDefault();
      pick(matches[active].label);
    }
  }

  return (
    <div className="brief-composer">
      <label htmlFor={id}>Бриф</label>
      <textarea
        id={id}
        ref={input}
        maxLength={2000}
        value={value}
        required
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        aria-controls={command ? `${id}-effects` : undefined}
        aria-activedescendant={
          command && matches[active]
            ? `${id}-${matches[active].kind}`
            : undefined
        }
        onChange={(event) => {
          change(event.currentTarget.value);
          showAt(event.currentTarget.selectionStart);
        }}
        onKeyDown={keyDown}
        onKeyUp={(event) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
            showAt(event.currentTarget.selectionStart);
        }}
        onClick={(event) => showAt(event.currentTarget.selectionStart)}
        onBlur={() => setCaret(null)}
      />
      <p id={`${id}-hint`} className="muted">
        Введите /, чтобы выбрать эффект.
      </p>
      {command && (
        <div className="slash-effects" id={`${id}-effects`}>
          {matches.length ? (
            <ul aria-label="Доступные эффекты">
              {matches.map(({ kind, label, example }, index) => (
                <li key={kind}>
                  <button
                    id={`${id}-${kind}`}
                    type="button"
                    aria-current={index === active}
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pick(label)}
                  >
                    <strong>{label}</strong>
                    <span>{example}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status">Эффекты не найдены.</p>
          )}
          {limit && (
            <p role="status">
              Сократите бриф, чтобы добавить название эффекта.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
