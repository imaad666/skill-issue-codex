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

test("portrait previews keep the full camera height and align mirrored landmarks", () => {
  for (const [player, solo, center] of [["p1", false, .75], ["p2", false, .25], ["p1", true, .5]] as const) {
    const crop = SplitLayout.portraitWindow(player, 1920, 1080, solo);
    const half = SplitLayout.displayWindow(player, solo);
    const p = SplitLayout.project(player, 1920, 1080, 200, 250, solo, {});
    assert.ok(crop.x0 >= half.x0 && crop.x1 <= half.x1);
    assert.ok(Math.abs(p.source.width - 864) < 1e-9);
    assert.ok(Math.abs(p.mapX(crop.x0) - 200) < 1e-9);
    assert.ok(Math.abs(p.mapX(center) - 100) < 1e-9);
    assert.ok(Math.abs(p.mapX(crop.x1)) < 1e-9);
    assert.ok(Math.abs(p.mapY(0)) < 1e-9);
    assert.ok(Math.abs(p.mapY(1) - 250) < 1e-9);
  }
  assert.deepEqual(SplitLayout.portraitWindow("p2", 640, 480), { x0: 0, x1: .5 });
});

test("the portrait crop follows off-center tracking without crossing the player split", () => {
  const p = SplitLayout.project("p1", 1280, 720, 200, 250, true, { focusX: .3 });
  assert.ok(Math.abs(p.mapX(.3) - 100) < 1e-9);
  const left = SplitLayout.portraitWindow("p1", 1280, 720, false, .25);
  const right = SplitLayout.portraitWindow("p2", 1280, 720, false, .75);
  assert.equal(left.x0, .5);
  assert.equal(right.x1, .5);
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
