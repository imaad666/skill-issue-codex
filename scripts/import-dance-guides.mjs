import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.argv[2];
if (!root) throw new Error("Pass the path to the upstream source checkout.");
const output = new URL("../public/guides/just-dance/", import.meta.url);
mkdirSync(output, { recursive: true });
copyFileSync(resolve(root, "packages/character/assets/aero-character.glb"), new URL("dancer.glb", output));

const routines = ["e7d42e51", "e7d42e52", "8cb776c2"].map((id, index) => {
  const c = JSON.parse(readFileSync(resolve(root, `client/public/songs/song-${id}/choreography.json`), "utf8"));
  const tracks = c.tracks.slice(0, 1).map(({ playerId, calibration, unscorableIntervals }) => {
    const frames = c.samples.filter((s) => s.poses.some((p) => p.playerId === playerId));
    const bytes = Buffer.alloc(frames.length * 133 * 4);
    let offset = 0;
    const write = (x) => { bytes.writeFloatLE(x, offset); offset += 4; };
    for (const frame of frames) {
      write(frame.songTimeMs);
      const eligible = frame.quality.find((q) => q.playerId === playerId)?.scoreEligible;
      for (const [i, p] of frame.poses.find((p) => p.playerId === playerId).landmarks.entries()) {
        write(p.x);
        write(p.y);
        write(p.z);
        write(eligible?.[i] ? 1 : 0);
      }
    }
    const file = `routine-${index + 1}.bin`;
    writeFileSync(new URL(file, output), bytes);
    return { file, calibration, unscorableIntervals };
  });
  return { start: c.playableStartMs, end: c.playableEndMs, tracks };
});
writeFileSync(new URL("routines.json", output), JSON.stringify(routines, null, 2) + "\n");
