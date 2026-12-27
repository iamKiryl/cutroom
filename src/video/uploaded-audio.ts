export const audioSampleRate = 44100;
export const maxAudioSeconds = 300;
export const maxAudioBytes = 44 + audioSampleRate * maxAudioSeconds * 4;

// A canonical PCM WAV lets the browser and offline renderer decode the same samples.
export function pcmWav(channels: Float32Array[], rate = audioSampleRate) {
  const count = channels[0].length;
  const bytes = new ArrayBuffer(44 + count * channels.length * 2);
  const view = new DataView(bytes);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels.length * 2, true);
  view.setUint16(32, channels.length * 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, bytes.byteLength - 44, true);
  for (let i = 0; i < count; i++)
    for (let c = 0; c < channels.length; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(
        44 + (i * channels.length + c) * 2,
        Math.round(sample * (sample < 0 ? 32768 : 32767)),
        true,
      );
    }
  return bytes;
}

export function wavFrames(
  bytes: Uint8Array,
  fps = 30,
  totalBytes = bytes.length,
) {
  if (bytes.length < 44 || totalBytes > maxAudioBytes) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (i: number, n: number) =>
    String.fromCharCode(...bytes.subarray(i, i + n));
  const channels = v.getUint16(22, true);
  const length = v.getUint32(40, true);
  if (
    ascii(0, 4) !== "RIFF" ||
    ascii(8, 8) !== "WAVEfmt " ||
    ascii(36, 4) !== "data" ||
    v.getUint32(4, true) !== totalBytes - 8 ||
    v.getUint32(16, true) !== 16 ||
    v.getUint16(20, true) !== 1 ||
    ![1, 2].includes(channels) ||
    v.getUint32(24, true) !== audioSampleRate ||
    v.getUint32(28, true) !== audioSampleRate * channels * 2 ||
    v.getUint16(32, true) !== channels * 2 ||
    v.getUint16(34, true) !== 16 ||
    length !== totalBytes - 44 ||
    length % (channels * 2)
  )
    return null;
  const frames = Math.floor((length / (channels * 2 * audioSampleRate)) * fps);
  return frames >= 1 && frames <= maxAudioSeconds * fps ? frames : null;
}
