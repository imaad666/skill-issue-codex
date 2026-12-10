import assert from "node:assert/strict";
import { test } from "node:test";
import { RuleCardFactory } from "../patch/RuleCard";
import { FistFight } from "../modes/FistFight";
import { RepRival } from "../modes/RepRival";
import { EventLayer, type ExerciseId, type PoseEvent } from "./EventLayer";
import { FeatureExtractor } from "./Features";
import type { Landmark, PlayerId } from "./types";

const aspect = 16 / 9;
const joint = (x: number, y: number, z = 0): Landmark => ({ x: 0.5 + x / aspect, y, z: z / aspect, visibility: 1 });
const standing = (): Landmark[] => {
  const lm: Landmark[] = [];
  lm[11] = joint(-0.08, 0.29);
  lm[12] = joint(0.08, 0.29);
  lm[13] = joint(-0.09, 0.4);
  lm[14] = joint(0.09, 0.4);
  lm[15] = joint(-0.1, 0.51);
  lm[16] = joint(0.1, 0.51);
  lm[23] = joint(-0.06, 0.49);
  lm[24] = joint(0.06, 0.49);
  lm[25] = joint(-0.065, 0.68);
  lm[26] = joint(0.065, 0.68);
  lm[27] = joint(-0.065, 0.87);
  lm[28] = joint(0.065, 0.87);
  return lm;
};

const squat = () => {
  const lm = standing();
  lm[11].y = lm[12].y = 0.44;
  lm[23] = joint(-0.06, 0.64, 0.03);
  lm[24] = joint(0.06, 0.64, 0.03);
  lm[25] = joint(-0.065, 0.7, -0.15);
  lm[26] = joint(0.065, 0.7, -0.15);
  return lm;
};

const jack = () => {
  const lm = standing();
  lm[15] = joint(-0.08, 0.15);
  lm[16] = joint(0.08, 0.15);
  lm[27] = joint(-0.15, 0.87);
  lm[28] = joint(0.15, 0.87);
  return lm;
};

const highKnee = () => {
  const lm = standing();
  lm[25] = joint(-0.065, 0.49, -0.17);
  lm[27] = joint(-0.065, 0.65, -0.10);
  return lm;
};

const lunge = () => {
  const lm = standing();
  lm[11].y = lm[12].y = 0.41;
  lm[23].y = lm[24].y = 0.61;
  lm[25] = joint(-0.065, 0.64, -0.17);
  lm[26] = joint(0.065, 0.80, 0.02);
  lm[27] = joint(-0.065, 0.87, -0.18);
  lm[28] = joint(0.065, 0.87, 0.17);
  return lm;
};

const guard = () => {
  const lm = standing();
  lm[15] = joint(-0.05, 0.26, -0.065);
  lm[16] = joint(0.05, 0.26, -0.065);
  return lm;
};

const punch = () => {
  const lm = guard();
  lm[14] = joint(0.08, 0.30, -0.10);
  lm[16] = joint(0.08, 0.30, -0.21);
  return lm;
};

const stream = () => {
  const extractor = new FeatureExtractor();
  const events = new EventLayer();
  const frame = (lm: Landmark[], ms: number, player: PlayerId = "p1") =>
    events.ingest(extractor.extract(player, lm, ms, aspect), ms);
  return { extractor, events, frame };
};

const exerciseReps = (events: PoseEvent[], exercise: ExerciseId) =>
  events.filter((e) => e.type === "rep" && e.meta?.exercise === exercise);

for (const [exercise, motion] of [
  ["squat", squat], ["jumping_jack", jack], ["high_knees", highKnee], ["lunge", lunge],
] as const) {
  test(`${exercise}: counts one camera-space movement after returning to ready`, () => {
    const { frame } = stream();
    frame(standing(), 0);
    frame(standing(), 80);
    assert.equal(exerciseReps(frame(motion(), 220), exercise).length, 0);
    assert.equal(exerciseReps(frame(motion(), 390), exercise).length, 0);
    assert.equal(exerciseReps(frame(standing(), 530), exercise).length, 1);
    assert.equal(exerciseReps(frame(standing(), 600), exercise).length, 0);
  });
}

test("partial jacks, vertical bounces and reacquisition cannot complete reps", () => {
  const { extractor, events, frame } = stream();
  const armsOnly = jack();
  armsOnly[27] = standing()[27];
  armsOnly[28] = standing()[28];
  const bounce = standing().map((p) => ({ ...p, y: p.y - 0.05 }));
  frame(standing(), 0);
  frame(armsOnly, 190);
  assert.equal(frame(standing(), 350).some((e) => e.type === "rep"), false);
  frame(bounce, 420);
  assert.equal(frame(standing(), 580).some((e) => e.type === "rep"), false);
  frame(squat(), 750);
  extractor.forget("p1");
  events.forget("p1");
  assert.equal(frame(standing(), 900).some((e) => e.type === "rep"), false);
});

test("squat depth alone cannot count a knee tuck or missing-ankle frame", () => {
  const { frame } = stream();
  const tuck = squat().map((p) => ({ ...p, y: p.y - 0.16 }));
  frame(standing(), 0);
  frame(tuck, 180);
  frame(tuck, 360);
  assert.equal(exerciseReps(frame(standing(), 520), "squat").length, 0);
  frame(squat(), 710);
  const obscured = squat();
  obscured[27].visibility = 0.2;
  frame(obscured, 860);
  assert.equal(exerciseReps(frame(standing(), 1010), "squat").length, 0);
});

test("front-facing punch requires extension and return, and only fires once per arm cycle", () => {
  const { frame } = stream();
  const preExtended = punch();
  preExtended[15] = standing()[15];
  assert.equal(frame(preExtended, 0).some((e) => e.type === "punch"), false);
  const blocks = frame(guard(), 100).filter((e) => e.type === "block");
  assert.deepEqual(blocks.map((e) => e.side), ["left", "right"]);
  const extension = frame(punch(), 185);
  assert.deepEqual(extension.filter((e) => e.type === "punch").map((e) => e.side), ["right"]);
  assert.equal(exerciseReps(extension, "air_punch").length, 0);
  assert.equal(frame(punch(), 255).some((e) => e.type === "punch"), false);
  assert.equal(exerciseReps(frame(guard(), 325), "air_punch").length, 1);
});

test("boxing reads same-frame guard and never reapplies a duplicated punch snapshot", () => {
  const mode = new FistFight();
  const rules = { ...RuleCardFactory.defaults(), blockArm: "left" as const };
  const feedback: { player: string; kind: string }[] = [];
  mode.setup({ width: 640, height: 360, rules, localSplit: true, reportFeedback: (event) => feedback.push(event) });
  const { extractor } = stream();
  const p2Guard = extractor.extract("p2", guard(), 100, aspect);
  const hit: PoseEvent = { type: "punch", player: "p1", strength: 1, timestampMs: 100, side: "right" };
  mode.update(16, [p2Guard], [hit], null);
  assert.equal(mode.getHud().p2hp, 193);
  mode.update(16, [p2Guard], [hit], null);
  assert.equal(mode.getHud().p2hp, 193);
  const rightOnly = guard();
  rightOnly[15] = standing()[15];
  const p2WrongArm = extractor.extract("p2", rightOnly, 700, aspect);
  mode.update(16, [p2WrongArm], [{ ...hit, timestampMs: 700 }], null);
  assert.equal(mode.getHud().p2hp, 158);
  const dodge: PoseEvent = { type: "dodge", player: "p1", strength: 1, timestampMs: 1300 };
  mode.update(16, [], [dodge, { ...hit, player: "p2", timestampMs: 1300 }], null);
  assert.deepEqual(feedback, [
    { player: "p2", kind: "boxing-block" },
    { player: "p2", kind: "boxing-hit" },
    { player: "p1", kind: "boxing-dodge" },
  ]);
});

test("rep mode ignores generic motion events and repeated snapshots", () => {
  const mode = new RepRival();
  mode.setup({ width: 640, height: 360, rules: RuleCardFactory.defaults(), localSplit: true });
  mode.setExercise("high_knees");
  const rep: PoseEvent = {
    type: "rep", player: "p1", strength: 1, timestampMs: 400,
    meta: { exercise: "high_knees", startedAt: 100 },
  };
  mode.update(16, [], [{ ...rep, type: "jump", timestampMs: 300 }], null);
  mode.update(16, [], [rep], null);
  mode.update(16, [], [rep], null);
  assert.equal(mode.getHud().p1reps, 1);
});
