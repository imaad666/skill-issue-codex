import { Landmark, PlayerId, PoseIndex, Vec2 } from "./types";

export type BodySide = "left" | "right";

interface Vec3 extends Vec2 {
  z: number;
}

export interface ArmMotion {
  elbowAngle: number;
  reach: number;
  extensionSpeed: number;
  horizontalReach: number;
  wristHeight: number;
  guarding: boolean;
}

export interface LegMotion {
  kneeAngle: number;
  /** Vertical difference below the corresponding hip, in torso lengths. */
  kneeBelowHip: number;
  ankleBelowHip: number;
  kneeAnkleOffset: number;
  ankle: Vec3;
}

export interface PlayerFeatures {
  player: PlayerId;
  torsoLen: number;
  leftWrist: Vec2;
  rightWrist: Vec2;
  leftWristSpeed: number;
  rightWristSpeed: number;
  leftWristDir: Vec2;
  rightWristDir: Vec2;
  armsCrossed: boolean;
  lean: number;
  hipDrop: number;
  leftKneeAngle: number;
  rightKneeAngle: number;
  leftElbowAngle: number;
  rightElbowAngle: number;
  stillness: number;
  jumpSignal: number;
  energy: number;
  arms: Record<BodySide, ArmMotion | null>;
  legs: Record<BodySide, LegMotion | null>;
  shoulderWidth: number;
  footSpacing: number;
  lateralFootSpacing: number;
  /** Left arm, right arm, left leg, right leg (two segments each), torso, shoulders. */
  limbDirections: Array<Vec2 | null>;
}

interface PrevState {
  leftWrist: Vec2;
  rightWrist: Vec2;
  hipY: number;
  timestampMs: number;
  stillnessAccum: number;
  standingLegHeight?: number;
  standingTorso?: number;
  reach: Record<BodySide, number | undefined>;
}

export class FeatureExtractor {
  private readonly prev = new Map<PlayerId, PrevState>();

  static mid(a: Landmark, b: Landmark): Vec2 {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  static dist(a: Vec2, b: Vec2): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  static angle(a: Vec2 & { z?: number }, b: Vec2 & { z?: number }, c: Vec2 & { z?: number }): number {
    const abx = a.x - b.x;
    const aby = a.y - b.y;
    const cbx = c.x - b.x;
    const cby = c.y - b.y;
    const abz = (a.z ?? 0) - (b.z ?? 0);
    const cbz = (c.z ?? 0) - (b.z ?? 0);
    const dot = abx * cbx + aby * cby + abz * cbz;
    const mag = Math.hypot(abx, aby, abz) * Math.hypot(cbx, cby, cbz) || 1e-6;
    return (Math.acos(Math.min(1, Math.max(-1, dot / mag))) * 180) / Math.PI;
  }

  static lm(list: Landmark[], i: number): Landmark {
    return list[i] ?? { x: 0.5, y: 0.5, z: 0, visibility: 0 };
  }

  private static visible(...joints: Landmark[]): boolean {
    return joints.every(({ x, y, visibility }) =>
      x >= 0 && x <= 1 && y >= 0 && y <= 1 && (visibility ?? 1) >= 0.55,
    );
  }

  /** Aspect is frame width / height; x and z use the full frame width as their unit. */
  extract(player: PlayerId, landmarks: Landmark[], timestampMs: number, aspect = 1): PlayerFeatures {
    const ls = FeatureExtractor.lm(landmarks, PoseIndex.LEFT_SHOULDER);
    const rs = FeatureExtractor.lm(landmarks, PoseIndex.RIGHT_SHOULDER);
    const lh = FeatureExtractor.lm(landmarks, PoseIndex.LEFT_HIP);
    const rh = FeatureExtractor.lm(landmarks, PoseIndex.RIGHT_HIP);
    const lw = FeatureExtractor.lm(landmarks, PoseIndex.LEFT_WRIST);
    const rw = FeatureExtractor.lm(landmarks, PoseIndex.RIGHT_WRIST);
    const le = FeatureExtractor.lm(landmarks, PoseIndex.LEFT_ELBOW);
    const re = FeatureExtractor.lm(landmarks, PoseIndex.RIGHT_ELBOW);
    const lk = FeatureExtractor.lm(landmarks, PoseIndex.LEFT_KNEE);
    const rk = FeatureExtractor.lm(landmarks, PoseIndex.RIGHT_KNEE);
    const la = FeatureExtractor.lm(landmarks, PoseIndex.LEFT_ANKLE);
    const ra = FeatureExtractor.lm(landmarks, PoseIndex.RIGHT_ANKLE);
    const scale = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    const metric = (p: Landmark): Vec3 => ({ x: p.x * scale, y: p.y, z: Number.isFinite(p.z) ? p.z * scale : 0 });
    const shoulder = FeatureExtractor.mid(metric(ls), metric(rs));
    const hip = FeatureExtractor.mid(metric(lh), metric(rh));
    const torsoLen = Math.max(FeatureExtractor.dist(shoulder, hip), 1e-3);
    const torsoVisible = torsoLen > 0.035 && FeatureExtractor.visible(ls, rs, lh, rh);

    const previous = this.prev.get(player);
    const delta = previous ? timestampMs - previous.timestampMs : 0;
    const prev = torsoVisible && delta > 0 && delta <= 250 ? previous : undefined;
    const dt = Math.max(delta / 1000, 1 / 120);

    const leftWrist = { x: lw.x, y: lw.y };
    const rightWrist = { x: rw.x, y: rw.y };
    const leg = (h: Landmark, k: Landmark, a: Landmark): LegMotion | null => {
      if (!torsoVisible || !FeatureExtractor.visible(h, k, a)) return null;
      const hm = metric(h), km = metric(k), am = metric(a);
      return {
        kneeAngle: FeatureExtractor.angle(hm, km, am),
        kneeBelowHip: (k.y - h.y) / torsoLen,
        ankleBelowHip: (a.y - h.y) / torsoLen,
        kneeAnkleOffset: Math.abs(km.x - am.x) / torsoLen,
        ankle: am,
      };
    };
    const legs = { left: leg(lh, lk, la), right: leg(rh, rk, ra) };
    const legHeight = (la.y + ra.y) / 2 - hip.y;
    const lateralFootSpacing = Math.abs(la.x - ra.x) * scale / torsoLen;
    const footSpacing = Math.hypot((la.x - ra.x) * scale, metric(la).z - metric(ra).z) / torsoLen;
    const shoulderWidth = Math.abs(ls.x - rs.x) * scale / torsoLen;
    const standing = legs.left && legs.right && legs.left.kneeAngle > 155 && legs.right.kneeAngle > 155 &&
      legHeight > 0.75 * torsoLen && Math.abs(la.y - ra.y) < 0.2 * torsoLen &&
      footSpacing < Math.max(0.9, shoulderWidth * 1.25);
    let standingLegHeight = legs.left && legs.right ? prev?.standingLegHeight : undefined;
    let standingTorso = legs.left && legs.right ? prev?.standingTorso : undefined;
    if (standing) {
      standingLegHeight = (standingLegHeight ?? legHeight) * 0.9 + legHeight * 0.1;
      standingTorso = (standingTorso ?? torsoLen) * 0.9 + torsoLen * 0.1;
    }
    // Measure actual hip travel against the player's standing height above their ankles.
    const hipDrop = standingLegHeight === undefined ? 0 : (standingLegHeight - legHeight) / (standingTorso ?? torsoLen);

    const arm = (side: BodySide, s: Landmark, e: Landmark, w: Landmark): ArmMotion | null => {
      if (!torsoVisible || !FeatureExtractor.visible(s, e, w)) return null;
      const sm = metric(s), em = metric(e), wm = metric(w);
      const dx = wm.x - sm.x, dy = wm.y - sm.y, dz = wm.z - sm.z;
      const reach = Math.hypot(dx, dy, dz) / torsoLen;
      const lastReach = prev?.reach[side];
      const elbowAngle = FeatureExtractor.angle(sm, em, wm);
      const wristHeight = (shoulder.y - wm.y) / torsoLen;
      return {
        elbowAngle,
        reach,
        extensionSpeed: lastReach === undefined ? 0 : (reach - lastReach) / dt,
        horizontalReach: Math.hypot(dx, dz) / torsoLen,
        wristHeight,
        guarding: elbowAngle < 112 && wristHeight > -0.24 && wristHeight < 0.65 &&
          Math.abs(wm.x - shoulder.x) < torsoLen * 0.62 && reach < 0.9,
      };
    };
    const arms = { left: arm("left", ls, le, lw), right: arm("right", rs, re, rw) };
    const direction = (a: Vec2, b: Vec2): Vec2 | null => {
      const x = b.x - a.x, y = b.y - a.y;
      const length = Math.hypot(x, y);
      return length > 0.005 ? { x: x / length, y: y / length } : null;
    };
    const segment = (a: Landmark, b: Landmark) => FeatureExtractor.visible(a, b)
      ? direction(metric(a), metric(b)) : null;
    const limbDirections = [
      segment(ls, le), segment(le, lw), segment(rs, re), segment(re, rw),
      segment(lh, lk), segment(lk, la), segment(rh, rk), segment(rk, ra),
      torsoVisible ? direction(shoulder, hip) : null, segment(ls, rs),
    ];
    let leftWristSpeed = 0;
    let rightWristSpeed = 0;
    let leftWristDir: Vec2 = { x: 0, y: 0 };
    let rightWristDir: Vec2 = { x: 0, y: 0 };
    let jumpSignal = 0;
    let stillness = 1;
    let energy = 0;

    if (prev) {
      const ldx = leftWrist.x - prev.leftWrist.x;
      const ldy = leftWrist.y - prev.leftWrist.y;
      const rdx = rightWrist.x - prev.rightWrist.x;
      const rdy = rightWrist.y - prev.rightWrist.y;
      leftWristSpeed = arms.left && prev.reach.left !== undefined ? Math.hypot(ldx * scale, ldy) / (torsoLen * dt) : 0;
      rightWristSpeed = arms.right && prev.reach.right !== undefined ? Math.hypot(rdx * scale, rdy) / (torsoLen * dt) : 0;
      leftWristDir = { x: ldx / dt, y: ldy / dt };
      rightWristDir = { x: rdx / dt, y: rdy / dt };
      jumpSignal = Math.max(0, (prev.hipY - hip.y) / (torsoLen * dt));
      const move =
        Math.hypot(ldx * scale, ldy) +
        Math.hypot(rdx * scale, rdy) +
        Math.abs(hip.y - prev.hipY);
      const normMove = move / torsoLen;
      stillness = Math.max(0, 1 - normMove * 8);
      energy = (leftWristSpeed + rightWristSpeed + jumpSignal) * 0.25;
      stillness = prev.stillnessAccum * 0.85 + stillness * 0.15;
    }
    if (torsoVisible) {
      this.prev.set(player, {
        leftWrist,
        rightWrist,
        hipY: hip.y,
        timestampMs,
        stillnessAccum: stillness,
        standingLegHeight,
        standingTorso,
        reach: { left: arms.left?.reach, right: arms.right?.reach },
      });
    } else this.forget(player);

    const armsCrossed =
      FeatureExtractor.visible(ls, rs, lw, rw) &&
      Math.abs(lw.x - rw.x) * scale < torsoLen * 0.55 &&
      Math.abs(lw.y - shoulder.y) < torsoLen * 0.85 &&
      Math.abs(rw.y - shoulder.y) < torsoLen * 0.85;

    const lean = (shoulder.x - hip.x) / torsoLen;

    return {
      player,
      torsoLen,
      leftWrist,
      rightWrist,
      leftWristSpeed,
      rightWristSpeed,
      leftWristDir,
      rightWristDir,
      armsCrossed,
      lean,
      hipDrop,
      leftKneeAngle: legs.left?.kneeAngle ?? 180,
      rightKneeAngle: legs.right?.kneeAngle ?? 180,
      leftElbowAngle: arms.left?.elbowAngle ?? 180,
      rightElbowAngle: arms.right?.elbowAngle ?? 180,
      stillness,
      jumpSignal,
      energy,
      arms,
      legs,
      shoulderWidth,
      footSpacing,
      lateralFootSpacing,
      limbDirections,
    };
  }

  forget(player: PlayerId): void {
    this.prev.delete(player);
  }

  reset(): void {
    this.prev.clear();
  }
}
