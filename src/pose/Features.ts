import { Landmark, PlayerId, PoseIndex, Vec2 } from "./types";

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
}

interface PrevState {
  leftWrist: Vec2;
  rightWrist: Vec2;
  hipY: number;
  timestampMs: number;
  stillnessAccum: number;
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

  static angle(a: Vec2, b: Vec2, c: Vec2): number {
    const abx = a.x - b.x;
    const aby = a.y - b.y;
    const cbx = c.x - b.x;
    const cby = c.y - b.y;
    const dot = abx * cbx + aby * cby;
    const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby) || 1e-6;
    return (Math.acos(Math.min(1, Math.max(-1, dot / mag))) * 180) / Math.PI;
  }

  static lm(list: Landmark[], i: number): Landmark {
    return list[i] ?? { x: 0.5, y: 0.5, z: 0, visibility: 0 };
  }

  extract(player: PlayerId, landmarks: Landmark[], timestampMs: number): PlayerFeatures {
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

    const shoulder = FeatureExtractor.mid(ls, rs);
    const hip = FeatureExtractor.mid(lh, rh);
    const torsoLen = Math.max(FeatureExtractor.dist(shoulder, hip), 1e-3);

    const leftWrist = { x: lw.x, y: lw.y };
    const rightWrist = { x: rw.x, y: rw.y };

    const prev = this.prev.get(player);
    let leftWristSpeed = 0;
    let rightWristSpeed = 0;
    let leftWristDir: Vec2 = { x: 0, y: 0 };
    let rightWristDir: Vec2 = { x: 0, y: 0 };
    let jumpSignal = 0;
    let stillness = 1;
    let energy = 0;

    if (prev) {
      const dt = Math.max((timestampMs - prev.timestampMs) / 1000, 1 / 60);
      const ldx = leftWrist.x - prev.leftWrist.x;
      const ldy = leftWrist.y - prev.leftWrist.y;
      const rdx = rightWrist.x - prev.rightWrist.x;
      const rdy = rightWrist.y - prev.rightWrist.y;
      leftWristSpeed = Math.hypot(ldx, ldy) / (torsoLen * dt);
      rightWristSpeed = Math.hypot(rdx, rdy) / (torsoLen * dt);
      leftWristDir = { x: ldx / dt, y: ldy / dt };
      rightWristDir = { x: rdx / dt, y: rdy / dt };
      jumpSignal = Math.max(0, (prev.hipY - hip.y) / (torsoLen * dt));
      const move =
        FeatureExtractor.dist(leftWrist, prev.leftWrist) +
        FeatureExtractor.dist(rightWrist, prev.rightWrist) +
        Math.abs(hip.y - prev.hipY);
      const normMove = move / torsoLen;
      stillness = Math.max(0, 1 - normMove * 8);
      energy = (leftWristSpeed + rightWristSpeed + jumpSignal) * 0.25;
      this.prev.set(player, {
        leftWrist,
        rightWrist,
        hipY: hip.y,
        timestampMs,
        stillnessAccum: prev.stillnessAccum * 0.85 + stillness * 0.15,
      });
      stillness = this.prev.get(player)!.stillnessAccum;
    } else {
      this.prev.set(player, {
        leftWrist,
        rightWrist,
        hipY: hip.y,
        timestampMs,
        stillnessAccum: 1,
      });
    }

    const armsCrossed =
      Math.abs(lw.x - rw.x) < torsoLen * 0.55 &&
      Math.abs(lw.y - shoulder.y) < torsoLen * 0.85 &&
      Math.abs(rw.y - shoulder.y) < torsoLen * 0.85;

    const lean = (shoulder.x - hip.x) / torsoLen;
    const hipDrop = Math.max(0, (hip.y - shoulder.y) / torsoLen - 1.05);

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
      leftKneeAngle: FeatureExtractor.angle(
        { x: lh.x, y: lh.y },
        { x: lk.x, y: lk.y },
        { x: la.x, y: la.y },
      ),
      rightKneeAngle: FeatureExtractor.angle(
        { x: rh.x, y: rh.y },
        { x: rk.x, y: rk.y },
        { x: ra.x, y: ra.y },
      ),
      leftElbowAngle: FeatureExtractor.angle(
        { x: ls.x, y: ls.y },
        { x: le.x, y: le.y },
        leftWrist,
      ),
      rightElbowAngle: FeatureExtractor.angle(
        { x: rs.x, y: rs.y },
        { x: re.x, y: re.y },
        rightWrist,
      ),
      stillness,
      jumpSignal,
      energy,
    };
  }

  reset(): void {
    this.prev.clear();
  }
}
