// npm install --prefix /tmp/roast-voice --no-save mespeak@2.0.2
// NODE_PATH=/tmp/roast-voice/node_modules node --import tsx scripts/generate-roast-voice.mjs
// Requires ffmpeg. Only the generated audio and timing data ship with the app.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { RoastClips } from "../src/commentator/RoastClips.ts";

const require = createRequire(import.meta.url);
const voice = require("mespeak");
voice.loadConfig(require("mespeak/src/mespeak_config.json"));
voice.loadVoice(require("mespeak/voices/en/en-us.json"));

const rate = 22_050;
const gap = Buffer.alloc(Math.round(rate * 0.09) * 2);
const chunks = [];
const timing = {};
let offset = 0;

for (const { id, text } of RoastClips.all()) {
  const wav = Buffer.from(voice.speak(text, { rawdata: "buffer", speed: 205, pitch: 58 }));
  if (wav.toString("ascii", 8, 12) !== "WAVE" || wav.readUInt16LE(22) !== 1 || wav.readUInt32LE(24) !== rate || wav.readUInt16LE(34) !== 16) {
    throw new Error(`Unexpected audio format for ${id}`);
  }
  let pos = 12;
  while (pos + 8 <= wav.length && wav.toString("ascii", pos, pos + 4) !== "data") {
    const size = wav.readUInt32LE(pos + 4);
    pos += 8 + size + size % 2;
  }
  if (pos + 8 > wav.length) throw new Error(`Missing audio data for ${id}`);
  const data = wav.subarray(pos + 8, pos + 8 + wav.readUInt32LE(pos + 4));
  let first = 0;
  let last = data.length - 2;
  while (first < last && Math.abs(data.readInt16LE(first)) < 100) first += 2;
  while (last > first && Math.abs(data.readInt16LE(last)) < 100) last -= 2;
  if (first === last) throw new Error(`Silent audio for ${id}`);
  const samples = data.subarray(Math.max(0, first - 440), Math.min(data.length, last + 880));
  timing[id] = { offset: offset / (rate * 2), duration: samples.length / (rate * 2) };
  chunks.push(samples, gap);
  offset += samples.length + gap.length;
}

execFileSync("ffmpeg", [
  "-hide_banner", "-loglevel", "error", "-y", "-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0",
  "-c:a", "libmp3lame", "-b:a", "40k", fileURLToPath(new URL("../src/assets/roast-voice.mp3", import.meta.url)),
], { input: Buffer.concat(chunks) });
writeFileSync(new URL("../src/commentator/roast-voice.json", import.meta.url), `${JSON.stringify(timing, null, 2)}\n`);
