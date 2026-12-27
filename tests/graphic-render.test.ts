import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { getVideoMetadata, RenderInternals } from "@remotion/renderer";
import sharp from "sharp";
import { renderVideo } from "../src/server/render-video.ts";
import { snapshot } from "../src/video/keyframes.ts";
import { createLayer } from "../src/video/layers.ts";
import type { FrameFormat } from "../src/video/project-plan.ts";

test("graphic scenes export matching MP4 and poster in all three frame formats", {
  timeout: 180_000,
}, async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "cutroom-graphic-render-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const expectations: [FrameFormat, number, number][] = [
    ["9:16", 1080, 1920],
    ["16:9", 1920, 1080],
    ["1:1", 1080, 1080],
  ];
  for (const [format, width, height] of expectations) {
    const output = join(temp, format.replace(":", "-"));
    await mkdir(output);
    const sticker = {
      ...createLayer("face"),
      x: 81,
      y: 60,
      width: 14,
      height: 14,
    };
    await renderVideo(
      {
        format,
        scenes: [
          {
            id: randomUUID(),
            materialId: null,
            durationInFrames: 6,
            actions: [],
            graphic: {
              template: "title",
              layers: [
                {
                  ...sticker,
                  rhythm: "bounce",
                  keys: [
                    snapshot({ ...sticker, emoji: "🔥" }, 0),
                    snapshot({ ...sticker, x: 66, emoji: "🚀" }, 100),
                  ],
                },
                {
                  ...createLayer("chat"),
                  statusLanguage:
                    format === "9:16"
                      ? undefined
                      : format === "16:9"
                        ? "en"
                        : "pl",
                  x: 7,
                  y: 21,
                  width: 24,
                  height: 22,
                  color: "#00b5f7",
                  dialogue: "Я: Привет 👋\nДруг: Да!",
                },
                {
                  ...createLayer("rect"),
                  x: 8,
                  y: 8,
                  width: 10,
                  height: 6,
                  color: "#ee3344",
                  motion: "move",
                  dx: 12,
                },
                {
                  ...createLayer("player"),
                  skin: "night",
                  bars: 18,
                  y: 76,
                  height: 16,
                },
                {
                  ...createLayer("face"),
                  expression: "wink",
                  accent: "sparkles",
                  x: 65,
                  y: 13,
                  width: 16,
                  height: 16,
                },
                {
                  ...createLayer("record"),
                  entrance: "pop",
                  exit: "blur",
                  fadeIn: 40,
                  fadeOut: 40,
                  x: 35,
                  y: 13,
                  width: 16,
                  height: 16,
                  accent: "rays",
                },
              ],
              title:
                "Создавайте короткие ролики из текста, уточняйте детали монтажа и сразу смотрите результат в Cutroom",
              subtitle: "Текст на первом кадре",
              background: "#142527",
              placement: "center",
            },
          },
        ],
      },
      [],
      output,
      AbortSignal.timeout(55_000),
    );
    const video = await getVideoMetadata(join(output, "video.mp4"));
    assert.deepEqual(
      [video.width, video.height, video.fps, video.durationInSeconds],
      [width, height, 30, 0.2],
    );
    assert.equal(video.audioCodec, null);
    const image = sharp(join(output, "poster.jpg"));
    const poster = await image.metadata();
    assert.deepEqual([poster.width, poster.height], [width, height]);
    const { data, info } = await image
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const sample =
      (Math.floor(height * 0.11) * width + Math.floor(width * 0.13)) *
      info.channels;
    assert.ok(
      data[sample] > 200 && data[sample + 1] < 100,
      "rendered graphic layer",
    );
    const cheek =
      (Math.floor(height * 0.21) * width + Math.floor(width * 0.73)) *
      info.channels;
    assert.ok(
      data[cheek] > 210 && data[cheek + 1] > 150 && data[cheek + 2] < 150,
      "yellow face",
    );
    let emojiPixels = 0;
    let chatPixels = 0;
    let textPixels = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * info.channels;
        if (
          x > width * 0.81 &&
          x < width * 0.95 &&
          y > height * 0.6 &&
          y < height * 0.74 &&
          data[i] > 210 &&
          data[i + 1] < 165 &&
          data[i + 2] < 85
        )
          emojiPixels++;
        if (
          x < width * 0.31 &&
          y > height * 0.21 &&
          y < height * 0.43 &&
          data[i] < 70 &&
          data[i + 1] > 130 &&
          data[i + 2] > 195
        )
          chatPixels++;
        if (data[i] < 180 || data[i + 1] < 180 || data[i + 2] < 180) continue;
        textPixels++;
        assert.ok(x > 40 && x < width - 40 && y > 40 && y < height - 40);
      }
    }
    assert.ok(emojiPixels > 80, "color emoji in first keyframe");
    assert.ok(chatPixels > 60, "dialogue bubble");
    assert.ok(textPixels > 800, "poster should contain the bright title");
  }
});

test("soundtrack is encoded in the MP4 across a scene boundary", {
  timeout: 90000,
}, async (t) => {
  const output = await mkdtemp(join(tmpdir(), "cutroom-beat-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  await renderVideo(
    {
      format: "1:1",
      audio: { style: "neon", bpm: 120, volume: 60, sync: true },
      scenes: [12, 18].map((durationInFrames) => ({
        id: randomUUID(),
        durationInFrames,
        materialId: null,
        actions: [],
        graphic: {
          template: "blank",
          layers: [{ ...createLayer("face"), rhythm: "bounce" }],
          title: "",
          subtitle: "",
          placement: "center",
          background: "#191a20",
        },
      })),
    },
    [],
    output,
    AbortSignal.timeout(60000),
  );
  const video = await getVideoMetadata(join(output, "video.mp4"));
  assert.equal(video.audioCodec, "aac");
  assert.equal(video.fps, 30);
  // AAC packets can extend the container by a fraction of a video frame.
  assert.ok(
    video.durationInSeconds && Math.abs(video.durationInSeconds - 1) < 1 / 30,
  );
});

test("uploaded PCM source is trimmed and rendered into AAC", {
  timeout: 90000,
}, async (t) => {
  const { pcmWav } = await import("../src/video/uploaded-audio.ts");
  const output = await mkdtemp(join(tmpdir(), "cutroom-upload-audio-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  const id = randomUUID();
  const samples = Float32Array.from({ length: 44100 * 2 }, (_, i) =>
    i >= 44100 ? 0.12 * Math.sin((i * 2 * Math.PI * 440) / 44100) : 0,
  );
  await renderVideo(
    {
      format: "1:1",
      audio: {
        style: "upload",
        assetId: id,
        durationFrames: 60,
        startFrame: 30,
        firstBeatFrame: 30,
        bpm: 120,
        volume: 80,
        sync: true,
      },
      scenes: [
        {
          id: randomUUID(),
          materialId: null,
          durationInFrames: 30,
          actions: [],
          graphic: {
            template: "blank",
            title: "",
            subtitle: "",
            background: "#15151a",
            placement: "center",
          },
        },
      ],
    },
    [{ id, mime: "audio/wav", bytes: new Uint8Array(pcmWav([samples])) }],
    output,
    AbortSignal.timeout(60000),
  );
  const metadata = await getVideoMetadata(join(output, "video.mp4"));
  assert.equal(metadata.audioCodec, "aac");
  const audioFile = join(output, "decoded.wav");
  await RenderInternals.callFf({
    bin: "ffmpeg",
    args: [
      "-i",
      join(output, "video.mp4"),
      "-vn",
      "-ac",
      "1",
      "-ar",
      "44100",
      "-c:a",
      "pcm_s16le",
      audioFile,
    ],
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
    cancelSignal: undefined,
  });
  const decoded = await readFile(audioFile);
  let peak = 0;
  for (let offset = 12; offset + 8 <= decoded.length; ) {
    const length = decoded.readUInt32LE(offset + 4);
    if (decoded.toString("ascii", offset, offset + 4) === "data") {
      for (
        let i = offset + 8;
        i + 1 < Math.min(decoded.length, offset + 8 + length);
        i += 2
      )
        peak = Math.max(peak, Math.abs(decoded.readInt16LE(i)));
      break;
    }
    offset += 8 + length + (length % 2);
  }
  assert.ok(peak > 1000, `Expected audible trimmed segment, peak ${peak}`);
  assert.ok(Math.abs((metadata.durationInSeconds ?? 0) - 1) < 1 / 30);
});
