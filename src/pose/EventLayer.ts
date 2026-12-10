import { PlayerFeatures } from "./Features";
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

interface Gate {
  lastPunchMs: number;
  lastBlockMs: number;
  lastDodgeMs: number;
  lastJumpMs: number;
  squatPhase: "up" | "down";
  lastRepMs: number;
}

export class EventLayer {
  private readonly gates = new Map<PlayerId, Gate>();
  private readonly listeners = new Set<(e: PoseEvent) => void>();

  static createGate(): Gate {
    return {
      lastPunchMs: 0,
      lastBlockMs: 0,
      lastDodgeMs: 0,
      lastJumpMs: 0,
      squatPhase: "up",
      lastRepMs: 0,
    };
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
    const g = this.gate(features.player);
    const push = (e: PoseEvent) => {
      out.push(e);
      this.emit(e);
    };

    const punchThreshold = 2.8;
    if (
      features.rightWristSpeed > punchThreshold &&
      features.rightWristDir.y < 0.15 &&
      timestampMs - g.lastPunchMs > 280
    ) {
      g.lastPunchMs = timestampMs;
      push({
        type: "punch",
        player: features.player,
        timestampMs,
        strength: Math.min(1, features.rightWristSpeed / 6),
        side: "right",
      });
    }
    if (
      features.leftWristSpeed > punchThreshold &&
      features.leftWristDir.y < 0.15 &&
      timestampMs - g.lastPunchMs > 280
    ) {
      g.lastPunchMs = timestampMs;
      push({
        type: "punch",
        player: features.player,
        timestampMs,
        strength: Math.min(1, features.leftWristSpeed / 6),
        side: "left",
      });
    }

    if (features.armsCrossed && timestampMs - g.lastBlockMs > 350) {
      g.lastBlockMs = timestampMs;
      push({
        type: "block",
        player: features.player,
        timestampMs,
        strength: 1,
      });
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

    const knee = (features.leftKneeAngle + features.rightKneeAngle) / 2;
    if (g.squatPhase === "up" && knee < 120 && features.hipDrop > 0.08) {
      g.squatPhase = "down";
      push({
        type: "squat_down",
        player: features.player,
        timestampMs,
        strength: 1,
      });
    } else if (g.squatPhase === "down" && knee > 150) {
      g.squatPhase = "up";
      push({
        type: "squat_up",
        player: features.player,
        timestampMs,
        strength: 1,
      });
      if (timestampMs - g.lastRepMs > 450) {
        g.lastRepMs = timestampMs;
        push({
          type: "rep",
          player: features.player,
          timestampMs,
          strength: 1,
          meta: { exercise: "squat" },
        });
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
}
