import type { Area } from "./project-plan.ts";

export const typingFonts = {
  sans: "Roboto",
  serif: "Noto Serif",
  mono: "Roboto Mono",
};

export function textContrast(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179 ? "#000000" : "#ffffff";
}

export function fieldColor(
  area: Area,
  sample: (x: number, y: number) => string,
) {
  const counts = new Map<string, number>();
  for (let i = 0; i < 12; i++) {
    const t = (i + 0.5) / 12;
    for (const [u, v] of [
      [t, 0.1],
      [t, 0.9],
      [0.1, t],
      [0.9, t],
    ]) {
      const color = sample(area.x + area.width * u, area.y + area.height * v);
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

export function imageSampler(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Не удалось прочитать цвета изображения.");
  context.fillStyle = "#121916";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  return (x: number, y: number) => {
    const coord = (value: number, limit: number) =>
      Math.max(0, Math.min(limit - 1, Math.floor(value * limit)));
    const { data } = context.getImageData(
      coord(x, canvas.width),
      coord(y, canvas.height),
      1,
      1,
    );
    return (
      "#" +
      Array.from(data.slice(0, 3), (n) => n.toString(16).padStart(2, "0")).join(
        "",
      )
    );
  };
}
