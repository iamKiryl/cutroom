import type { z } from "zod";
import type { audioSchema } from "./project-schema.ts";

export type BeatTrack = z.infer<typeof audioSchema>;
export const defaultBeat: BeatTrack = {
  style: "neon",
  bpm: 120,
  volume: 55,
  sync: true,
};
export const maxBeatSeconds = 300;
export function beatPhase(frame: number, bpm: number, fps: number, origin = 0) {
  frame -= origin;
  if (frame < 0 && origin >= 0) return 1;
  // Use the same nearest-frame rounding as the marker lane.
  const beatFrame = (index: number) => Math.round((index * 60 * fps) / bpm);
  let index = Math.floor((frame * bpm) / (60 * fps));
  if (beatFrame(index + 1) <= frame) index++;
  const start = beatFrame(index);
  return (frame - start) / (beatFrame(index + 1) - start);
}
export function beatFrames(
  frames: number,
  bpm: number,
  fps: number,
  origin = 0,
) {
  const marks: number[] = [];
  for (let i = Math.max(0, Math.floor((-origin * bpm) / (60 * fps))); ; i++) {
    const frame = origin + Math.round((i * 60 * fps) / bpm);
    if (frame >= frames) break;
    if (frame >= 0) marks.push(frame);
  }
  return marks;
}

// Mono PCM. Derive every onset from the absolute sample index to avoid drift.
export function beatWav(
  style: "neon" | "drums",
  bpm: number,
  frames: number,
  fps: number,
) {
  const rate = 22050;
  if (
    !Number.isSafeInteger(frames) ||
    frames < 1 ||
    frames > maxBeatSeconds * fps
  )
    throw new Error("Недопустимая длина аудиодорожки.");
  const count = Math.ceil((frames * rate) / fps);
  const bytes = new Uint8Array(44 + count * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, s: string) =>
    bytes.set(new TextEncoder().encode(s), offset);
  ascii(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, count * 2, true);
  const tau = Math.PI * 2;
  const period = 60 / bpm;
  const notes = [110, 110, 164.81, 130.81, 87.31, 130.81, 98, 146.83];
  let seed = 127;
  let previous = 0;
  for (let i = 0; i < count; i++) {
    const position = i / (rate * period);
    const n = Math.floor(position);
    const t = (position - n) * period;
    const half = t % (period / 2);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    const high = noise - previous;
    previous = noise;
    const kick =
      Math.sin(tau * (54 * t + 2.7 * (1 - Math.exp(-45 * t)))) *
      Math.exp(-15 * t);
    const clap = n % 2 ? noise * Math.exp(-21 * t) : 0;
    const hat = high * Math.exp(-85 * half) * (t >= period / 2 ? 0.12 : 0.045);
    const freq = notes[n % notes.length];
    const pluck =
      (Math.sin(tau * freq * t) + 0.4 * Math.sin(tau * 3 * freq * t)) *
      Math.exp(-7 * t);
    const fade = Math.min(1, (period - t) * 200, (count - i) / 300);
    const sample =
      style === "neon"
        ? 0.56 * kick + 0.22 * pluck + 0.21 * clap + hat
        : 0.68 * kick + 0.32 * clap + hat;
    view.setInt16(
      44 + i * 2,
      Math.round(30000 * fade * Math.max(-1, Math.min(1, sample))),
      true,
    );
  }
  return bytes;
}

export function beatOrigin(audio: BeatTrack) {
  return audio.style === "upload" ? audio.firstBeatFrame - audio.startFrame : 0;
}
export function audibleFrames(audio: BeatTrack, frames: number) {
  return audio.style === "upload"
    ? Math.min(frames, audio.durationFrames - audio.startFrame)
    : frames;
}
