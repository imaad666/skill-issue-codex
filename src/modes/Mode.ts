import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";

export type ModeId =
  | "boxing"
  | "reps"
  | "just-dance"
  | "rhythm"
  | "saber"
  | "platformer"
  | "runner"
  | "spells"
  | "freeze"
  | "pose"
  | "keys";

export interface ModeResult {
  winner: PlayerId | "draw" | "coop";
  scores: Record<PlayerId, number>;
  notable: string[];
  sweat: number;
}

export interface GameFeedback {
  player: PlayerId;
  kind: "boxing-hit" | "boxing-block" | "boxing-dodge" | "rhythm-perfect" | "rhythm-miss";
}

export interface ModeContext {
  width: number;
  height: number;
  rules: RuleCard;
  localSplit: boolean;
  solo?: boolean;
  danceRoutine?: number;
  cameraAspect?: number;
  reportFeedback?: (feedback: GameFeedback) => void;
}

export interface Mode {
  readonly id: ModeId;
  readonly name: string;
  readonly blurb: string;
  readonly players: 1 | 2;
  readonly split: { type: "hard" | "soft"; marginPct: number };

  setup(ctx: ModeContext): void;
  update(
    dtMs: number,
    features: PlayerFeatures[],
    events: PoseEvent[],
    poses: FramePoses | null,
    sampleAgeMs?: number,
  ): void;
  draw(ctx: CanvasRenderingContext2D): void;
  isFinished(): boolean;
  getResult(): ModeResult;
  getHud(): Record<string, string | number>;
  applyRules(rules: RuleCard): void;
  destroy(): void;
}
