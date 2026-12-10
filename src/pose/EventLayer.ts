import { BodySide, PlayerFeatures } from "./Features";
import { PlayerId } from "./types";

export type PoseEventType =
  | "punch"
  | "block"
  | "dodge"
  | "squat_down"
  | "squat_up"
  | "jump"
  | "lean"
  | "still"
  | "pose_hit"
  | "rep";

export interface PoseEvent {
  type: PoseEventType;
  player: PlayerId;
  timestampMs: number;
  strength: number;
  side?: "left" | "right";
  meta?: Record<string, number | string | boolean>;
}

export type ExerciseId = "squat" | "jumping_jack" | "high_knees" | "air_punch" | "lunge";

interface Cycle {
  readyAt?: number;
  activeAt?: number;
}

interface SquatCycle extends Cycle {
  leftFloorY?: number;
  rightFloorY?: number;
}

interface PunchCycle extends Cycle {
  startReach: number;
  peakSpeed: number;
  guarding: boolean;
}

interface Gate {
  timestampMs: number;
  lastDodgeMs: number;
  lastJumpMs: number;
  squat: SquatCycle;
  jack: Cycle;
  lunge: Cycle;
  knee: Record<BodySide, Cycle>;
  punch: Record<BodySide, PunchCycle>;
}

export class EventLayer {
  private static readonly SIDES = ["left", "right"] as const;
  private readonly gates = new Map<PlayerId, Gate>();
  private readonly listeners = new Set<(e: PoseEvent) => void>();

  static createGate(): Gate {
    return {
      timestampMs: -Infinity,
      lastDodgeMs: -Infinity,
      lastJumpMs: -Infinity,
      squat: {},
      jack: {},
      lunge: {},
      knee: { left: {}, right: {} },
      punch: { left: EventLayer.punchCycle(), right: EventLayer.punchCycle() },
    };
  }

  private static punchCycle(): PunchCycle {
    return { startReach: 0, peakSpeed: 0, guarding: false };
  }

  on(listener: (e: PoseEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: PoseEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private gate(player: PlayerId): Gate {
    let g = this.gates.get(player);
    if (!g) {
      g = EventLayer.createGate();
      this.gates.set(player, g);
    }
    return g;
  }

  ingest(features: PlayerFeatures, timestampMs: number): PoseEvent[] {
    const out: PoseEvent[] = [];
    let g = this.gate(features.player);
    if (timestampMs === g.timestampMs) return out;
    if (timestampMs < g.timestampMs || timestampMs - g.timestampMs > 250) {
      g = EventLayer.createGate();
      this.gates.set(features.player, g);
    }
    g.timestampMs = timestampMs;
    const push = (e: PoseEvent) => {
      out.push(e);
      this.emit(e);
    };

    const emit = (type: PoseEventType, strength = 1, side?: BodySide, meta?: PoseEvent["meta"]) =>
      push({ type, player: features.player, timestampMs, strength, side, meta });
    const rep = (exercise: ExerciseId, startedAt: number, side?: BodySide) =>
      emit("rep", 1, side, { exercise, startedAt });

    for (const side of EventLayer.SIDES) {
      const arm = features.arms[side];
      if (!arm) {
        g.punch[side] = EventLayer.punchCycle();
        continue;
      }
      const p = g.punch[side];
      if (arm.guarding && !p.guarding) emit("block", 1, side);
      p.guarding = arm.guarding;
      if (p.readyAt !== undefined && timestampMs - p.readyAt > (p.activeAt === undefined ? 550 : 1250)) {
        p.readyAt = p.activeAt = undefined;
      }
      const chambered = arm.elbowAngle < 117 && arm.reach < 0.86 && Math.abs(arm.wristHeight) < 0.65;
      if (chambered) {
        if (p.activeAt !== undefined && p.readyAt !== undefined && timestampMs - p.activeAt >= 65) {
          rep("air_punch", p.readyAt, side);
        }
        p.activeAt = undefined;
        p.readyAt = timestampMs;
        p.startReach = arm.reach;
        p.peakSpeed = 0;
      } else if (p.readyAt !== undefined && p.activeAt === undefined) {
        p.peakSpeed = Math.max(p.peakSpeed, arm.extensionSpeed);
        if (arm.elbowAngle >= 145 && arm.reach >= 0.8 && arm.reach - p.startReach >= 0.29 &&
          arm.horizontalReach >= 0.62 && arm.wristHeight >= -0.48 && arm.wristHeight <= 0.56 &&
          p.peakSpeed >= 2.8) {
          p.activeAt = timestampMs;
          emit("punch", Math.min(1, p.peakSpeed / 6), side);
        }
      }
    }

    if (Math.abs(features.lean) > 0.35 && timestampMs - g.lastDodgeMs > 400) {
      g.lastDodgeMs = timestampMs;
      push({
        type: "dodge",
        player: features.player,
        timestampMs,
        strength: Math.min(1, Math.abs(features.lean)),
        side: features.lean < 0 ? "left" : "right",
      });
      push({
        type: "lean",
        player: features.player,
        timestampMs,
        strength: Math.min(1, Math.abs(features.lean)),
        side: features.lean < 0 ? "left" : "right",
      });
    }

    if (features.jumpSignal > 1.6 && timestampMs - g.lastJumpMs > 500) {
      g.lastJumpMs = timestampMs;
      push({
        type: "jump",
        player: features.player,
        timestampMs,
        strength: Math.min(1, features.jumpSignal / 3),
      });
    }

    const { left, right } = features.legs;
    if (!left || !right) {
      g.squat = g.lunge = g.jack = {};
      g.knee = { left: {}, right: {} };
    } else {
      const { left: leftArm, right: rightArm } = features.arms;
      const feetLevel = Math.abs(left.ankle.y - right.ankle.y) <= 0.23 * features.torsoLen;
      const benchWidth = Math.max(features.shoulderWidth, 0.58);
      const upright = Math.min(left.kneeAngle, right.kneeAngle) >= 153 && features.hipDrop < 0.14;
      const together = features.footSpacing < Math.max(0.88, benchWidth * 1.2);
      const depth = (left.kneeBelowHip + right.kneeBelowHip) / 2;
      const leftFloor = g.squat.leftFloorY;
      const rightFloor = g.squat.rightFloorY;
      const feetPlanted = leftFloor !== undefined && rightFloor !== undefined &&
        Math.abs(leftFloor - left.ankle.y) < features.torsoLen * 0.22 &&
        Math.abs(rightFloor - right.ankle.y) < features.torsoLen * 0.22;
      if (!feetPlanted) g.squat = {};
      if (upright && feetLevel) {
        g.squat.leftFloorY = left.ankle.y;
        g.squat.rightFloorY = right.ankle.y;
      }
      const squatDown = Math.max(left.kneeAngle, right.kneeAngle) <= 120 &&
        Math.abs(left.kneeAngle - right.kneeAngle) < 25 && features.hipDrop >= 0.32 &&
        Math.max(left.kneeAnkleOffset, right.kneeAnkleOffset) < 0.38 &&
        depth < 0.44 && features.footSpacing < benchWidth * 1.7 && feetLevel && feetPlanted;
      EventLayer.advance(g.squat, timestampMs, upright && feetLevel, squatDown, 420, 200, 7000,
        () => emit("squat_down"), (start) => {
          emit("squat_up");
          rep("squat", start);
        });

      const splitStance = features.footSpacing > Math.max(1.12, benchWidth * 1.58);
      const rearKneeLow = Math.min(left.ankleBelowHip - left.kneeBelowHip, right.ankleBelowHip - right.kneeBelowHip) < 0.48;
      const lungeDown = splitStance && features.hipDrop >= 0.28 && rearKneeLow && feetLevel &&
        Math.abs(left.kneeBelowHip - right.kneeBelowHip) > 0.27 &&
        Math.min(left.kneeAngle, right.kneeAngle) <= 110 && Math.max(left.kneeAngle, right.kneeAngle) <= 135;
      EventLayer.advance(g.lunge, timestampMs, upright && together && feetLevel, lungeDown, 380, 100, 6500,
        undefined, (start) => rep("lunge", start));

      if (!leftArm || !rightArm) g.jack = {};
      else {
        const jackClosed = features.lateralFootSpacing < benchWidth * 1.18 &&
          leftArm.wristHeight < -0.63 && rightArm.wristHeight < -0.63;
        const jackOpen = features.lateralFootSpacing > Math.max(1.05, benchWidth * 1.55) &&
          leftArm.wristHeight > 0.28 && rightArm.wristHeight > 0.28;
        EventLayer.advance(g.jack, timestampMs, jackClosed && feetLevel, jackOpen && feetLevel, 180, 55, 3500,
          undefined, (start) => rep("jumping_jack", start));
      }

      for (const side of EventLayer.SIDES) {
        const lift = side === "left" ? left : right;
        const support = side === "left" ? right : left;
        const footAtFloor = lift.ankle.y >= support.ankle.y - 0.20 * features.torsoLen;
        const kneeDown = lift.kneeBelowHip > 0.45 && lift.kneeAngle >= 144 && footAtFloor;
        const kneeUp = lift.kneeBelowHip < 0.22 && lift.kneeAngle < 115 &&
          support.kneeBelowHip >= 0.43 && support.kneeAngle >= 137 &&
          support.ankle.y - lift.ankle.y > 0.34 * features.torsoLen;
        EventLayer.advance(g.knee[side], timestampMs, kneeDown, kneeUp, 145, 50, 2500,
          undefined, (start) => rep("high_knees", start, side));
      }
    }

    if (features.stillness > 0.92) {
      push({
        type: "still",
        player: features.player,
        timestampMs,
        strength: features.stillness,
      });
    }

    return out;
  }

  reset(): void {
    this.gates.clear();
  }

  forget(player: PlayerId): void {
    this.gates.delete(player);
  }

  private static advance(
    cycle: Cycle,
    now: number,
    ready: boolean,
    active: boolean,
    minimumCycleMs: number,
    minimumReturnMs: number,
    maximumCycleMs: number,
    onActive: (() => void) | undefined,
    onRep: (start: number) => void,
  ): void {
    if (cycle.readyAt !== undefined && now - cycle.readyAt > maximumCycleMs) {
      cycle.readyAt = cycle.activeAt = undefined;
    }
    if (ready) {
      if (cycle.readyAt !== undefined && cycle.activeAt !== undefined &&
        now - cycle.readyAt >= minimumCycleMs && now - cycle.activeAt >= minimumReturnMs) {
        onRep(cycle.readyAt);
      }
      cycle.readyAt = now;
      cycle.activeAt = undefined;
    } else if (active && cycle.readyAt !== undefined && cycle.activeAt === undefined) {
      cycle.activeAt = now;
      onActive?.();
    }
  }
}
