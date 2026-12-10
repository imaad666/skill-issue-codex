import assert from "node:assert/strict";
import { test } from "node:test";
import { SplitLayout } from "./SplitConfig";
import { ThumbLock } from "./ThumbLock";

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

test("calibration requires a full hold from each player and clears broken holds", () => {
  const lock = new ThumbLock();
  assert.equal(lock.update({ p1: true }, 800).bothLocked, false);
  lock.update({ p2: true }, 700);
  lock.update({}, 1);
  assert.equal(lock.update({ p2: true }, 100).p2, .125);
  assert.equal(lock.update({ p2: true }, 700).bothLocked, true);
  lock.reset("p1");
  assert.deepEqual(lock.update({}, 0), { p1: 0, p2: 1, bothLocked: false });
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
