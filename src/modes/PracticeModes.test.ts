import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RuleCardFactory } from "../patch/RuleCard";
import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import { MirrorMatch } from "./MirrorMatch";
import { Pose, MEASURED_MAX } from "./Pose";
import { RhythmEngine } from "./Rhythm";
import { Spells } from "./Spells";
import { ModeRegistry } from "./registry";
import { DanceGuide, type DanceRoutine } from "./DanceGuide";

class PracticeSamples {
  static readonly ctx = { width: 800, height: 360, rules: RuleCardFactory.defaults(), localSplit: false, solo: true };

  static features(player: PlayerId): PlayerFeatures {
    const direction = (x: number, y: number): Vec2 => ({ x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) });
    const arm = { elbowAngle: 180, reach: 1, extensionSpeed: 0, horizontalReach: 1, wristHeight: 0, guarding: false };
    return {
      player, torsoLen: 0.16, leftWrist: { x: 0.7, y: 0.4 }, rightWrist: { x: 0.3, y: 0.4 },
      leftWristSpeed: 0, rightWristSpeed: 0, leftWristDir: { x: 0, y: 0 }, rightWristDir: { x: 0, y: 0 },
      armsCrossed: false, lean: 0, hipDrop: 0, leftKneeAngle: 180, rightKneeAngle: 180, leftElbowAngle: 180,
      rightElbowAngle: 180, stillness: 1, jumpSignal: 0, energy: player === "p1" ? 0 : 100,
      arms: { left: arm, right: arm }, legs: { left: null, right: null },
      shoulderWidth: 1, footSpacing: 1, lateralFootSpacing: 1,
      limbDirections: [
        direction(1, 0), direction(1, 0), direction(-1, 0), direction(-1, 0),
        direction(2, 44), direction(3, 41), direction(-2, 44), direction(-3, 41), direction(0, 1), direction(-1, 0),
      ],
    };
  }

  static line(spells: Spells, player: PlayerId, x: number): void {
    const f = PracticeSamples.features(player);
    for (let i = 0; i < 16; i++) {
      spells.update(32, [{
        ...f,
        leftWrist: { x: x + Math.min(i, 7) * 0.04, y: 0.4 },
        leftWristSpeed: i > 0 && i <= 7 ? 7 : 0,
      }]);
    }
    spells.update(320, []);
  }

  static canvas(translations: Vec2[]): CanvasRenderingContext2D {
    const noop = () => {};
    return new Proxy({
      translate: (x: number, y: number) => translations.push({ x, y }),
      createRadialGradient: () => ({ addColorStop: noop }),
    }, { get: (target, key) => Reflect.get(target, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  }
}

const loadDance = async (index: number): Promise<DanceRoutine> => {
  const root = new URL("../../public/guides/mirror/", import.meta.url);
  type Metadata = Pick<DanceRoutine, "start" | "end"> &
    { tracks: { file: string; calibration: DanceRoutine["tracks"][number]["calibration"] }[] };
  const meta = (JSON.parse(await readFile(new URL("routines.json", root), "utf8")) as Metadata[])[index]!;
  const tracks = await Promise.all(meta.tracks.map(async ({ file, calibration }) => {
    const bytes = await readFile(new URL(file, root));
    return { calibration, frames: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) };
  }));
  return { ...meta, tracks, model: null };
};

test("Dance playback scores the actual recorded frame and needs no P2 in solo", async () => {
  const routine = await loadDance(1);
  const track = routine.tracks[0]!;
  const time = 1000;
  const sample = DanceGuide.sample(track, time)!;
  const p1 = PracticeSamples.features("p1");
  const direction = (a: typeof sample[number], b: typeof sample[number]) => {
    const x = (b.x - a.x) * track.calibration.inputWidth / track.calibration.inputHeight, y = b.y - a.y;
    return { x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) };
  };
  p1.limbDirections = [
    ...DanceGuide.PARTS.slice(0, 8).map(([a, b]) => direction(sample[a]!, sample[b]!)),
    direction(DanceGuide.mid(sample, 11, 12), DanceGuide.mid(sample, 23, 24)), direction(sample[11]!, sample[12]!),
  ];
  for (const practice of [true, false]) {
    const mode = new MirrorMatch(() => Promise.resolve(routine));
    mode.setup({ ...PracticeSamples.ctx, solo: practice });
    await mode.selectRoutine(1);
    mode.update(time, [p1]);
    assert.equal(mode.getResult().scores.p1 > 0, practice);
    assert.equal(mode.getResult().scores.p2, 0);
  }
});

test("Pose practice measures P1 only and finishes after all poses", () => {
  const pose = new Pose();
  pose.setup(PracticeSamples.ctx);
  pose.update(4000, [PracticeSamples.features("p1"), PracticeSamples.features("p2")]);
  for (let i = 0; i < 4; i++) pose.update(4000, []);
  assert.equal(pose.isFinished(), true);
  assert.equal(pose.getResult().winner, "p1");
  assert.equal(pose.getResult().sweat, 0);
  assert.deepEqual(pose.getResult().scores, { p1: MEASURED_MAX, p2: 0 });
});

test("Rhythm practice assigns every note to P1 while duo alternates, including nearby notes", () => {
  const solo = RhythmEngine.chart(5000, true);
  const duo = RhythmEngine.chart(5000);
  assert.deepEqual(solo.map((note) => note.time), duo.map((note) => note.time));
  assert(solo.every((note) => note.player === "p1"));
  assert(duo.every((note, i) => note.player === (i % 2 === 0 ? "p1" : "p2")));
  assert.equal(RhythmEngine.hit(solo, "p1", "uppercut", 1610, true).judgment, "Great");
  assert.equal(solo[0]!.resolved, false);
  assert.equal(solo[1]!.resolved, true);
});

test("Spell practice accepts strokes in either half, ignores P2, and can beat the target", () => {
  const spells = new Spells();
  spells.setup(PracticeSamples.ctx);
  PracticeSamples.line(spells, "p2", 0.6);
  assert.deepEqual(spells.getResult().scores, { p1: 100, p2: 100 });
  PracticeSamples.line(spells, "p1", 0.6);
  assert.deepEqual(spells.getResult().scores, { p1: 100, p2: 85 });
  for (let i = 0; i < 6; i++) PracticeSamples.line(spells, "p1", 0.1);
  assert.equal(spells.isFinished(), true);
  assert.equal(spells.getResult().winner, "p1");
});

test("Spell practice times out without awarding a win; duo has no practice timer", () => {
  const spells = new Spells();
  spells.setup(PracticeSamples.ctx);
  spells.update(45_000, []);
  assert.equal(spells.isFinished(), true);
  assert.equal(spells.getResult().winner, "draw");
  spells.setup({ ...PracticeSamples.ctx, solo: false });
  spells.update(45_000, []);
  assert.equal(spells.isFinished(), false);
});

test("Spell practice projects both hand positions across a single full-frame viewport", () => {
  const spells = new Spells();
  spells.setup(PracticeSamples.ctx);
  const f = PracticeSamples.features("p1");
  spells.update(16, [{
    ...f, leftWrist: { x: 0.05, y: 0.4 }, rightWrist: { x: 0.95, y: 0.4 },
  }]);
  const translations: Vec2[] = [];
  spells.draw(PracticeSamples.canvas(translations));
  const wands = translations.filter(({ y }) => Math.abs(y - (112 + 0.4 * (360 - 176))) < 0.01);
  assert.equal(wands.length, 2);
  assert(Math.abs(wands[0]!.x + wands[1]!.x - 800) < 0.01);
  assert(Math.abs(Math.abs(wands[0]!.x - wands[1]!.x) - 0.9 * (360 - 176) * 16 / 9) < 0.01);
});

test("all eleven practice modes finish from P1 tracking alone, without any P2 samples", async () => {
  const modes = ModeRegistry.list().map((mode) => mode.id === "mirror" ? new MirrorMatch(loadDance) : mode);
  assert.equal(modes.length, 11);
  for (const mode of modes) {
    mode.setup(PracticeSamples.ctx);
    if (mode instanceof MirrorMatch) await mode.selectRoutine(1);
    for (let elapsed = 0; elapsed < 150_000 && !mode.isFinished(); elapsed += 50) {
      const sample = PracticeSamples.features("p1");
      // Move for freeze's baseline, then hold during its measured phase.
      if (mode.id === "freeze" && mode.getHud().phase === "calibrate") {
        sample.stillness = 0.45;
        sample.energy = 2;
      }
      mode.update(50, [sample], [], null);
    }
    assert.equal(mode.isFinished(), true, mode.id);
    assert(Number.isFinite(mode.getResult().scores.p1), mode.id);
    mode.destroy();
  }
});
