import assert from "node:assert/strict";
import { test } from "node:test";
import { SplitLayout } from "./SplitConfig";
import { TrackingLock } from "./TrackingLock";
import { TrackingProfile } from "./TrackingProfile";
import { Landmark, PoseIndex } from "./types";

test("camera and landmarks share the exact mirrored and letterboxed half", () => {
  for (const player of ["p1", "p2"] as const) {
    for (const [vw, vh, w, h] of [[1280, 720, 398, 180], [641, 480, 327, 490]]) {
      const p = SplitLayout.project(player, vw, vh, w, h);
      const crop = SplitLayout.cameraWindow(player, { type: "soft", marginPct: .08 });
      const x0 = Math.round(crop.x0 * vw);
      const x1 = Math.round(crop.x1 * vw);
      const sourceX = x0 + (x1 - x0) * .61;
      const landmarkX = SplitLayout.remapX(.61, { x0: x0 / vw, x1: x1 / vw });
      const videoX = p.x + p.width - (sourceX - p.source.x) * (p.width / p.source.width);
      assert.ok(Math.abs(p.mapX(landmarkX) - videoX) < 1e-9);
      assert.equal(p.mapY(.25), p.y + p.height * .25);
      assert.equal(p.source.x, player === "p1" ? vw / 2 : 0);
      assert.ok(p.x > 0 || p.y > 0);
    }
  }
});

test("calibration needs five continuous seconds of fresh tracking to start", () => {
  const lock = new TrackingLock();
  for (let time = 100; time <= 5000; time += 100) {
    assert.equal(lock.update(time, time + 20), 5100 - time);
  }
  assert.equal(lock.update(5000, 5100), 100);
  assert.equal(lock.update(5100, 5120), 0);
});

test("losing a required player or stalling the camera restarts the countdown", () => {
  const lock = new TrackingLock();
  assert.equal(lock.update(1000, 1020), 5000);
  assert.equal(lock.update(1100, 1120), 4900);
  assert.equal(lock.update(null, 1220), null);
  assert.equal(lock.update(1300, 1320), 5000);
  assert.equal(lock.update(1300, 1600), null);
  assert.equal(lock.update(1610, 1610), 5000);
  assert.equal(lock.update(1710, 1710), 4900);
  assert.equal(lock.update(2100, 2100), 5000);
});

test("solo mirrors the complete frame without clipping either side", () => {
  const full = SplitLayout.fullWindow();
  assert.deepEqual(SplitLayout.displayWindow("p1", true), full);
  const p = SplitLayout.project("p1", 1280, 720, 800, 400, true);
  assert.deepEqual(p.source, { x: 0, width: 1280 });
  assert.equal(p.mapX(0), p.x + p.width);
  assert.equal(p.mapX(.5), 400);
  assert.equal(p.mapX(1), p.x);
  assert.equal(p.mapY(.5), 200);
});

test("enlarged panels show both edges and the entire height of each mirrored half", () => {
  for (const [player, x0, x1] of [["p1", .5, 1], ["p2", 0, .5]] as const) {
    const p = SplitLayout.project(player, 1920, 1080, 320, 360);
    assert.deepEqual(p.source, { x: x0 * 1920, width: 960 });
    assert.equal(p.mapX(x0), 320);
    assert.equal(p.mapX(x1), 0);
    assert.equal(p.mapY(0), 0);
    assert.equal(p.mapY(1), 360);
  }
});

test("tracked portrait views preserve the vertical frame and share the exact video/landmark crop", () => {
  const p = SplitLayout.project("p1", 1920, 1080, 240, 300, true, .7);
  assert.ok(Math.abs(p.width - 240) < 1e-9);
  assert.ok(Math.abs(p.height - 300) < 1e-9);
  assert.ok(Math.abs(p.mapX(.7) - 120) < 1e-9);
  assert.ok(Math.abs(p.mapY(1) - 300) < 1e-9);
  const p2 = SplitLayout.project("p2", 1920, 1080, 240, 300, false, .49);
  assert.ok(Math.abs(p2.source.x + p2.source.width - 960) < 1e-9);
  assert.ok(Math.abs(p2.mapX(.5)) < 1e-9);
});

test("calibration framing respects player assignment without accepting joints outside the detector input", () => {
  const soft = SplitLayout.cameraWindow("p1", { type: "soft", marginPct: .08 });
  assert.deepEqual(SplitLayout.framingWindow("p1", soft, false), { x0: .5, x1: 1 });
  const hard = SplitLayout.cameraWindow("p2", { type: "hard", marginPct: .08 });
  assert.deepEqual(SplitLayout.framingWindow("p2", hard, false), { x0: 0, x1: .42 });
  const full = SplitLayout.fullWindow();
  assert.deepEqual(SplitLayout.framingWindow("p1", full, true), full);
});

test("boxing can lock in waist-up while full-body modes still need both feet", () => {
  const landmarks: Landmark[] = [];
  const crop = SplitLayout.cameraWindow("p1", { type: "soft", marginPct: .08 });
  for (const id of [PoseIndex.LEFT_SHOULDER, PoseIndex.RIGHT_SHOULDER, PoseIndex.LEFT_HIP, PoseIndex.RIGHT_HIP]) {
    landmarks[id] = { x: .75, y: .7, z: 0, visibility: .9 };
  }
  assert.equal(TrackingProfile.fitsFrame("boxing", landmarks, crop, true), true);
  assert.equal(TrackingProfile.fitsFrame("boxing", landmarks, SplitLayout.fullWindow(), true), true);
  assert.equal(TrackingProfile.fitsFrame("just-dance", landmarks, crop, true), false);
  assert.equal(TrackingProfile.fitsFrame("reps", landmarks, crop, true), false);
  for (const id of [PoseIndex.LEFT_ANKLE, PoseIndex.RIGHT_ANKLE]) {
    landmarks[id] = { x: .75, y: .98, z: 0, visibility: .9 };
  }
  assert.equal(TrackingProfile.fitsFrame("just-dance", landmarks, crop, true), true);
  landmarks[PoseIndex.LEFT_HIP]!.y = 1.1;
  assert.equal(TrackingProfile.fitsFrame("boxing", landmarks, crop, true), false);
});
