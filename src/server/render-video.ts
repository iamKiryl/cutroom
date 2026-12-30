import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beatWav } from "../video/beat.ts";
import type { EditablePlan } from "../video/project-plan.ts";
import { planDuration, projectVideo } from "../video/project-plan.ts";

export type RenderVideo = (
  plan: EditablePlan,
  images: { id: string; mime: string; bytes: Uint8Array }[],
  output: string,
  signal: AbortSignal,
) => Promise<void>;

export const renderVideo: RenderVideo = async (
  plan,
  images,
  output,
  signal,
) => {
  const [
    { bundle },
    { makeCancelSignal, renderMedia, renderStill, selectComposition },
  ] = await Promise.all([
    import("@remotion/bundler"),
    import("@remotion/renderer"),
  ]);
  const temp = await mkdtemp(join(tmpdir(), "cutroom-remotion-"));
  const { cancelSignal, cancel } = makeCancelSignal();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const publicDir = join(temp, "images");
    await mkdir(publicDir);
    const files = Object.fromEntries(
      await Promise.all(
        images.map(async ({ id, mime, bytes }, index) => {
          const extension =
            mime === "audio/wav"
              ? "wav"
              : mime === "image/png"
                ? "png"
                : mime === "image/jpeg"
                  ? "jpeg"
                  : "webp";
          const name = `image-${index}.${extension}`;
          await writeFile(join(publicDir, name), bytes);
          return [id, name];
        }),
      ),
    );
    if (plan.audio?.volume && plan.audio.style !== "upload") {
      files.beat = "beat.wav";
      await writeFile(
        join(publicDir, files.beat),
        beatWav(
          plan.audio.style,
          plan.audio.bpm,
          planDuration(plan),
          projectVideo.fps,
        ),
      );
    }
    const serveUrl = await bundle({
      entryPoint: resolve("src/video/export-entry.tsx"),
      outDir: join(temp, "bundle"),
      publicDir,
    });
    signal.throwIfAborted();
    const inputProps = { plan, files };
    const composition = await selectComposition({
      serveUrl,
      id: "ProjectVideo",
      inputProps,
    });
    signal.throwIfAborted();
    await renderMedia({
      composition,
      serveUrl,
      inputProps,
      codec: "h264",
      outputLocation: join(output, "video.mp4"),
      concurrency: 2,
      cancelSignal,
    });
    signal.throwIfAborted();
    await renderStill({
      composition,
      serveUrl,
      inputProps,
      frame: 0,
      imageFormat: "jpeg",
      output: join(output, "poster.jpg"),
      cancelSignal,
    });
  } finally {
    signal.removeEventListener("abort", cancel);
    await rm(temp, { recursive: true, force: true });
  }
};
