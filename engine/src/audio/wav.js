import fs from "node:fs";
import path from "node:path";

export function readWav(filePath) {
  const buffer = fs.readFileSync(filePath);
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`Not a RIFF/WAVE file: ${filePath}`);
  }

  let offset = 12;
  let format = null;
  let pcm = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = {
        audioFormat: buffer.readUInt16LE(body),
        channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4),
        blockAlign: buffer.readUInt16LE(body + 12),
        bitsPerSample: buffer.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      pcm = buffer.subarray(body, body + size);
    }
    offset = body + size + (size % 2);
  }

  if (!format || !pcm) throw new Error(`Missing WAV chunks: ${filePath}`);
  if (format.audioFormat !== 1 || format.bitsPerSample !== 16) {
    throw new Error(`Only PCM16 WAV is supported: ${filePath}`);
  }

  const frames = Math.floor(pcm.length / format.blockAlign);
  const channels = Array.from({ length: format.channels }, () => new Float32Array(frames));
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < format.channels; channel += 1) {
      channels[channel][frame] =
        pcm.readInt16LE(frame * format.blockAlign + channel * 2) / 32768;
    }
  }
  return { ...format, frames, channels };
}

export function findAudibleStart(channels, thresholdRatio = 0.025) {
  const frames = channels[0].length;
  let peak = 0;
  for (let index = 0; index < frames; index += 1) {
    let value = 0;
    for (const channel of channels) value = Math.max(value, Math.abs(channel[index]));
    peak = Math.max(peak, value);
  }
  const threshold = peak * thresholdRatio;
  for (let index = 0; index < frames; index += 1) {
    let value = 0;
    for (const channel of channels) value = Math.max(value, Math.abs(channel[index]));
    if (value >= threshold) return Math.max(0, index - 64);
  }
  return 0;
}

export function writeWav(filePath, channels, sampleRate) {
  const channelCount = channels.length;
  const frames = channels[0].length;
  const dataBytes = frames * channelCount * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channelCount, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channelCount * 2, 28);
  buffer.writeUInt16LE(channelCount * 2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel][frame]));
      buffer.writeInt16LE(Math.round(sample * 32767), offset);
      offset += 2;
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buffer);
  return { bytes: buffer.length, frames, sampleRate };
}
