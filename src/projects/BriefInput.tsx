import {
  type KeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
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
  const { t, i18n } = useTranslation("editor");
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<{ value: string; position: number } | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [limit, setLimit] = useState(false);
  const command =
    caret === null || disabled ? null : effectCommand(value, caret);
  const matches = command ? matchingEffects(command.query, i18n.language) : [];
  const active = Math.min(highlighted, matches.length - 1);

  useLayoutEffect(() => {
    const pending = pendingCaret.current;
    if (!pending || pending.value !== value) return;
    pendingCaret.current = null;
    input.current?.focus();
    input.current?.setSelectionRange(pending.position, pending.position);
  }, [value]);

  useLayoutEffect(() => {
    const popup = menu.current;
    const field = input.current;
    if (!popup || !field || !command) return;
    function place() {
      if (!popup || !field) return;
      const rect = field.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const below = bottom - rect.bottom - 4;
      const above = rect.top - top - 4;
      const useBelow =
        below >= Math.min(240, popup.scrollHeight + 2) || below >= above;
      const height = Math.min(
        240,
        Math.max(Math.min(96, bottom - top), useBelow ? below : above),
      );
      popup.style.maxHeight = `${height}px`;
      popup.style.width = `${Math.min(rect.width, (viewport?.width ?? window.innerWidth) - 16)}px`;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      popup.style.left = `${Math.max(left, Math.min(rect.left, left + (viewport?.width ?? window.innerWidth) - 16 - popup.offsetWidth))}px`;
      popup.style.top = `${Math.max(top, Math.min(useBelow ? rect.bottom + 4 : rect.top - popup.offsetHeight - 4, bottom - popup.offsetHeight))}px`;
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  });

  useLayoutEffect(() => {
    const popup = menu.current;
    const option = popup?.querySelector('[aria-current="true"]');
    if (!popup || !option) return;
    const visible = popup.getBoundingClientRect();
    const item = option.getBoundingClientRect();
    if (item.top < visible.top) popup.scrollTop += item.top - visible.top - 6;
    else if (item.bottom > visible.bottom)
      popup.scrollTop += item.bottom - visible.bottom + 6;
  });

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
      <label htmlFor={id}>{t("brief")}</label>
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
        {t("slash")}
      </p>
      {command && (
        <div ref={menu} className="slash-effects" id={`${id}-effects`}>
          {matches.length ? (
            <ul aria-label={t("available")}>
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
            <p role="status">{t("empty")}</p>
          )}
          {limit && <p role="status">{t("shorten")}</p>}
        </div>
      )}
    </div>
  );
}
