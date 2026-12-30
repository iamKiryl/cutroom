import {
  audioSampleRate,
  maxAudioBytes,
  maxAudioSeconds,
  pcmWav,
} from "../video/uploaded-audio";
import { api } from "./api";
import type { AudioAsset } from "./types";
export async function uploadAudio(projectId: string, file: File) {
  if (file.size > maxAudioBytes) throw new Error("audioInvalid");
  const context = new AudioContext({ sampleRate: audioSampleRate });
  let bytes: ArrayBuffer;
  try {
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    if (
      audio.duration > maxAudioSeconds ||
      audio.duration < 1 / 30 ||
      audio.numberOfChannels > 2
    )
      throw new Error("audioInvalid");
    bytes = pcmWav(
      Array.from({ length: audio.numberOfChannels }, (_, index) =>
        audio.getChannelData(index),
      ),
    );
  } finally {
    await context.close();
  }
  const body = new FormData();
  body.append("audio", new Blob([bytes], { type: "audio/wav" }), "track.wav");
  body.append("name", file.name);
  return api<AudioAsset>(`/workspace/${projectId}/audio`, {
    method: "POST",
    body,
  });
}
