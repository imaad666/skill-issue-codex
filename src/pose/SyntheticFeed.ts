import { FramePoses, Landmark, PlayerId, PoseIndex } from "./types";

/** Generates two stick-figure poses so the arcade is demoable without a webcam. */
export class SyntheticFeed {
  private t0 = performance.now();
  private enabled = false;

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.t0 = performance.now();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private static blank(): Landmark[] {
    return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  }

  private static put(list: Landmark[], i: number, x: number, y: number): void {
    list[i] = { x, y, z: 0, visibility: 0.95 };
  }

  private static figure(
    cx: number,
    t: number,
    style: "fighter" | "squatter" | "mirroring",
  ): Landmark[] {
    const lm = SyntheticFeed.blank();
    const bob = Math.sin(t * 2.2) * 0.01;
    const punch = Math.max(0, Math.sin(t * 3.1));
    const squat = (Math.sin(t * 1.6) + 1) / 2;
    const armsUp = Math.max(0, Math.sin(t * 1.8));

    const hipY = style === "squatter" ? 0.55 + squat * 0.12 : 0.58 + bob;
    const kneeY = style === "squatter" ? hipY + 0.12 + squat * 0.05 : hipY + 0.16;
    const ankleY = 0.88;
    const shoulderY = hipY - 0.22;

    SyntheticFeed.put(lm, PoseIndex.NOSE, cx, shoulderY - 0.1);
    SyntheticFeed.put(lm, PoseIndex.LEFT_SHOULDER, cx - 0.06, shoulderY);
    SyntheticFeed.put(lm, PoseIndex.RIGHT_SHOULDER, cx + 0.06, shoulderY);
    SyntheticFeed.put(lm, PoseIndex.LEFT_HIP, cx - 0.04, hipY);
    SyntheticFeed.put(lm, PoseIndex.RIGHT_HIP, cx + 0.04, hipY);
    SyntheticFeed.put(lm, PoseIndex.LEFT_KNEE, cx - 0.05, kneeY);
    SyntheticFeed.put(lm, PoseIndex.RIGHT_KNEE, cx + 0.05, kneeY);
    SyntheticFeed.put(lm, PoseIndex.LEFT_ANKLE, cx - 0.05, ankleY);
    SyntheticFeed.put(lm, PoseIndex.RIGHT_ANKLE, cx + 0.05, ankleY);

    if (style === "fighter") {
      SyntheticFeed.put(lm, PoseIndex.LEFT_ELBOW, cx - 0.12, shoulderY + 0.08);
      SyntheticFeed.put(lm, PoseIndex.RIGHT_ELBOW, cx + 0.1, shoulderY + 0.05);
      SyntheticFeed.put(lm, PoseIndex.LEFT_WRIST, cx - 0.14, shoulderY + 0.02);
      SyntheticFeed.put(
        lm,
        PoseIndex.RIGHT_WRIST,
        cx + 0.08 + punch * 0.16,
        shoulderY - 0.02 - punch * 0.04,
      );
    } else if (style === "mirroring") {
      SyntheticFeed.put(lm, PoseIndex.LEFT_ELBOW, cx - 0.1, shoulderY - armsUp * 0.12);
      SyntheticFeed.put(lm, PoseIndex.RIGHT_ELBOW, cx + 0.1, shoulderY - armsUp * 0.12);
      SyntheticFeed.put(lm, PoseIndex.LEFT_WRIST, cx - 0.12, shoulderY - 0.05 - armsUp * 0.18);
      SyntheticFeed.put(lm, PoseIndex.RIGHT_WRIST, cx + 0.12, shoulderY - 0.05 - armsUp * 0.18);
    } else {
      SyntheticFeed.put(lm, PoseIndex.LEFT_ELBOW, cx - 0.1, shoulderY + 0.1);
      SyntheticFeed.put(lm, PoseIndex.RIGHT_ELBOW, cx + 0.1, shoulderY + 0.1);
      SyntheticFeed.put(lm, PoseIndex.LEFT_WRIST, cx - 0.11, shoulderY + 0.18);
      SyntheticFeed.put(lm, PoseIndex.RIGHT_WRIST, cx + 0.11, shoulderY + 0.18);
    }

    return lm;
  }

  frame(style: "fighter" | "squatter" | "mirroring" = "fighter"): FramePoses {
    const t = (performance.now() - this.t0) / 1000;
    const mk = (player: PlayerId, cx: number, phase: number): FramePoses["players"][0] => {
      const landmarks = SyntheticFeed.figure(cx, t + phase, style);
      const lh = landmarks[PoseIndex.LEFT_HIP];
      const rh = landmarks[PoseIndex.RIGHT_HIP];
      return {
        player,
        landmarks,
        hipX: (lh.x + rh.x) / 2,
      };
    };

    return {
      timestampMs: performance.now(),
      source: "synthetic",
      players: [mk("p1", 0.28, 0), mk("p2", 0.72, 0.7)],
    };
  }
}
