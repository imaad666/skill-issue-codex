import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RuleCardFactory } from "../patch/RuleCard";
import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import { JustDance } from "./JustDance";
import { Pose, MEASURED_MAX } from "./Pose";
import { Rhythm, RhythmEngine } from "./Rhythm";
import type { GameFeedback } from "./Mode";
import { Saber } from "./Saber";
import { RepRival } from "./RepRival";
import { Runner } from "./Runner";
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

}

const loadDance = async (index: number): Promise<DanceRoutine> => {
  const root = new URL("../../public/guides/just-dance/", import.meta.url);
  type Metadata = Pick<DanceRoutine, "start" | "end"> &
    { tracks: { file: string; calibration: DanceRoutine["tracks"][number]["calibration"] }[] };
  const meta = (JSON.parse(await readFile(new URL("routines.json", root), "utf8")) as Metadata[])[index]!;
  const tracks = await Promise.all(meta.tracks.map(async ({ file, calibration }) => {
    const bytes = await readFile(new URL(file, root));
    return { calibration, frames: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) };
  }));
  return { ...meta, tracks, model: null };
};

test("the same dancer scores exact copying higher than standing still and handles solo or duo", async () => {
  const routine = await loadDance(1);
  const track = routine.tracks[0]!;
  const p1 = PracticeSamples.features("p1");
  const p2 = PracticeSamples.features("p2");
  const aspect = track.calibration.inputWidth / track.calibration.inputHeight;
  const standing = DanceGuide.directions(DanceGuide.sample(track, 1000)!, aspect);
  let soloScore = 0;
  for (const practice of [true, false]) {
    const mode = new JustDance(() => Promise.resolve(routine));
    mode.setup({ ...PracticeSamples.ctx, solo: practice });
    await mode.selectRoutine(1);
    for (let time = 25; time <= 8000; time += 25) {
      const sample = DanceGuide.sample(track, time);
      if (sample) p1.limbDirections = DanceGuide.directions(sample, aspect);
      mode.update(25, sample ? [p1, { ...p2, limbDirections: standing }] : [], [], null, 0);
    }
    const score = mode.getResult().scores;
    assert(score.p1 > 50_000);
    if (practice) {
      assert.equal(score.p2, 0);
      soloScore = score.p1;
    } else {
      assert.equal(score.p1, soloScore);
      assert(score.p1 > score.p2 * 1.3);
      mode.update(1000, [], [], null, 0);
      const settled = mode.getHud().p2;
      mode.update(1000, [], [], null, 0);
      assert.equal(mode.getHud().p2, settled);
    }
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

test("Rhythm leaves a full second between moves and puts every practice note on P1", () => {
  const solo = RhythmEngine.chart(5000, true);
  const duo = RhythmEngine.chart(5000);
  assert.deepEqual(solo.map((note) => note.time), duo.map((note) => note.time));
  assert(solo.every((note) => note.player === "p1"));
  assert(duo.every((note, i) => note.player === (i % 2 === 0 ? "p1" : "p2")));
  assert.equal(solo[1]!.time - solo[0]!.time, 1000);
  assert.equal(RhythmEngine.hit(solo, "p1", "uppercut", solo[1]!.time - 155, true).judgment, "Great");
  assert.equal(solo[0]!.resolved, false);
  assert.equal(solo[1]!.resolved, true);
});

test("Rhythm reports scored perfects and expired notes only for tracked players", () => {
  const mode = new Rhythm();
  const calls: GameFeedback[] = [];
  mode.setup({ ...PracticeSamples.ctx, solo: false, reportFeedback: (event) => calls.push(event) });
  const p1 = PracticeSamples.features("p1");
  const p2 = PracticeSamples.features("p2");
  const arm = { ...p1.arms.left!, elbowAngle: 100 };
  const block = { ...p1, armsCrossed: true, arms: { left: arm, right: arm } };
  const [first, second, third] = RhythmEngine.chart(6000);
  mode.update(first!.time, [block, p2]);
  mode.update(second!.time - first!.time + RhythmEngine.GOOD + 1, [block, p2]);
  mode.update(third!.time - second!.time, [p2]);
  assert.deepEqual(calls, [
    { player: "p1", kind: "rhythm-perfect" },
    { player: "p2", kind: "rhythm-miss" },
  ]);
});

test("Reps exposes the current exercise and resets its countdown on advance", () => {
  const mode = new RepRival();
  mode.setup(PracticeSamples.ctx);
  assert.equal(mode.getHud().exercise, "Squats");
  mode.update(RepRival.SET_MS, [], [], null);
  assert.equal(mode.getHud().exercise, "Jumping Jacks");
  assert.equal(mode.getHud().set, 2);
  assert.equal(mode.getHud().remaining, RepRival.SET_MS);
});

test("Saber practice registers both bare-hand and phone-marker swings on the target", () => {
  for (const phone of [false, true]) {
    const mode = new Saber();
    mode.setup(PracticeSamples.ctx);
    for (const [i, x] of [0.31, 0.35, 0.4, 0.45, 0.45].entries()) {
      const f = PracticeSamples.features("p1");
      if (phone) mode.setMarkers(true, { p1: { hand: "right", point: { x, y: 0.4 }, at: i * 50 } });
      else {
        f.rightWrist = { x, y: 0.4 };
        f.rightWristSpeed = i > 0 && i < 4 ? 5 : 0;
      }
      mode.update(50, [f], [], null);
    }
    assert.equal(mode.getHud().p2hp, 85);
    assert.match(String(mode.getHud().message), /15 damage/);
    assert.equal(mode.getResult().scores.p1, 15);
  }
});

test("Runner awards P2 pickup points for a timed punch in the matching lane", () => {
  const mode = new Runner();
  const p1 = PracticeSamples.features("p1");
  const p2 = PracticeSamples.features("p2");
  const punch = { type: "punch", player: "p2", timestampMs: 2316, strength: 1 } as const;
  mode.setup({ ...PracticeSamples.ctx, solo: false });
  mode.update(1800, [p1, p2], [], null);
  mode.update(500, [p1, p2], [], null);
  mode.update(16, [p1, p2], [punch], null);
  assert.equal(mode.getHud().p2items, 1);
  assert.equal(mode.getHud().casts, 0);
  assert.equal(mode.getResult().scores.p2, 50);
  assert.equal(mode.getResult().winner, "p2");
  mode.update(16, [p1, p2], [punch], null);
  assert.equal(mode.getResult().scores.p2, 50);
  mode.update(60_000, [], [], null);
  assert.equal(mode.getResult().scores.p2, 50);
  assert.equal(mode.getResult().winner, "p2");
});

test("Runner still casts in a different lane and leaves the pickup for P1", () => {
  const mode = new Runner();
  const p1 = PracticeSamples.features("p1");
  const p2 = { ...PracticeSamples.features("p2"), lean: .3 };
  mode.setup({ ...PracticeSamples.ctx, solo: false });
  mode.update(1800, [p1, p2], [], null);
  mode.update(500, [p1, p2], [], null);
  mode.update(16, [p1, p2], [{ type: "punch", player: "p2", timestampMs: 2316, strength: 1 }], null);
  assert.equal(mode.getHud().casts, 1);
  assert.equal(mode.getHud().p2items, 0);
  for (let i = 0; i < 18; i++) mode.update(100, [p1, p2], [], null);
  assert.equal(mode.getHud().items, 1);
  assert.equal(mode.getResult().scores.p2, 0);
});

test("all nine practice modes finish from P1 tracking alone, without any P2 samples", async () => {
  const modes = ModeRegistry.list().map((mode) => mode.id === "just-dance" ? new JustDance(loadDance) : mode);
  assert.deepEqual(modes.map((mode) => mode.id), ["boxing", "reps", "just-dance", "rhythm", "saber", "platformer", "runner", "freeze", "pose"]);
  for (const mode of modes) {
    mode.setup(PracticeSamples.ctx);
    if (mode instanceof JustDance) await mode.selectRoutine(1);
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
