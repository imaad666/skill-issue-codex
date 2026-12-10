import assert from "node:assert/strict";
import test from "node:test";
import { RuleCardFactory } from "../patch/RuleCard";
import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import { MirrorMatch } from "./MirrorMatch";
import { Pose, MEASURED_MAX } from "./Pose";
import { RhythmEngine } from "./Rhythm";
import { Spells } from "./Spells";
import { ModeRegistry } from "./registry";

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

test("Mirror practice scores a lone hold; duo still requires both players", () => {
  const solo = new MirrorMatch();
  const duo = new MirrorMatch();
  solo.setup(PracticeSamples.ctx);
  duo.setup({ ...PracticeSamples.ctx, solo: false });
  const p1 = PracticeSamples.features("p1");
  const p2 = PracticeSamples.features("p2");
  solo.update(240, [p1, p2]);
  duo.update(240, [p1]);
  assert.deepEqual(solo.getResult().scores, { p1: 115, p2: 0 });
  assert.equal(solo.getResult().sweat, 0);
  assert.deepEqual(duo.getResult().scores, { p1: 0, p2: 0 });
  duo.update(240, [p1, p2]);
  assert.deepEqual(duo.getResult().scores, { p1: 115, p2: 115 });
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

test("all eleven practice modes finish from P1 tracking alone, without any P2 samples", () => {
  const modes = ModeRegistry.list();
  assert.equal(modes.length, 11);
  for (const mode of modes) {
    mode.setup(PracticeSamples.ctx);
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
