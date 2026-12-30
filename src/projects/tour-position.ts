type Box = { left: number; top: number; width: number; height: number };

export function positionTour(
  target: Box,
  viewport: { width: number; height: number },
  card: { width: number; height: number },
) {
  const gap = 16,
    padding = 12;
  const room = [
    {
      side: "bottom",
      space: viewport.height - target.top - target.height,
      size: card.height,
    },
    { side: "top", space: target.top, size: card.height },
    {
      side: "right",
      space: viewport.width - target.left - target.width,
      size: card.width,
    },
    { side: "left", space: target.left, size: card.width },
  ];
  const selected =
    room.find((r) => r.space >= r.size + gap + padding) ??
    room.slice(0, 2).sort((a, b) => b.space - a.space)[0];
  const { side } = selected;
  const maxHeight = Math.max(
    0,
    (side === "top" || side === "bottom"
      ? selected.space - gap
      : viewport.height - padding) - padding,
  );
  const height = Math.min(card.height, maxHeight);
  const x =
    side === "right"
      ? target.left + target.width + gap
      : side === "left"
        ? target.left - card.width - gap
        : target.left + (target.width - card.width) / 2;
  const y =
    side === "bottom"
      ? target.top + target.height + gap
      : side === "top"
        ? target.top - height - gap
        : target.top + (target.height - height) / 2;
  return {
    left: Math.max(padding, Math.min(viewport.width - card.width - padding, x)),
    top: Math.max(padding, Math.min(viewport.height - height - padding, y)),
    maxHeight,
  };
}
