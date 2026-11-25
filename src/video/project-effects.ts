export const effectKinds = [
  "outline",
  "zoom",
  "type_text",
  "click",
  "move_cursor",
  "reveal",
  "fade_in",
] as const;

export const effectCatalog = {
  outline: {
    label: "Обводка",
    example: "Обведи границы важной кнопки на первом скриншоте.",
  },
  zoom: {
    label: "Приближение",
    example: "Плавно приблизь область вокруг кнопки.",
  },
  type_text: {
    label: "Печать",
    example: "Покажи, как текст постепенно появляется в поле Bio.",
  },
  click: {
    label: "Клик курсором",
    example: "Подведи курсор к ссылке и покажи клик перед склейкой.",
  },
  move_cursor: {
    label: "Ведение курсора",
    example: "Проведи курсор от поля ввода к кнопке по нескольким точкам.",
  },
  reveal: {
    label: "Появление элементов",
    example:
      "Последовательно прояви существующие элементы GitHub с зелёным акцентом.",
  },
  fade_in: {
    label: "Затемнение",
    example: "Начни вторую сцену с короткого затемнения.",
  },
} satisfies Record<
  (typeof effectKinds)[number],
  { label: string; example: string }
>;

export const cursorPointLimit = 8;

export const defaultCursorColor = "#ffffff";
