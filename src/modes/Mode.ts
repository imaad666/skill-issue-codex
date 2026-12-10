import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";

export type ModeId =
  | "boxing"
  | "reps"
  | "mirror"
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

export interface ModeContext {
  width: number;
  height: number;
  rules: RuleCard;
  localSplit: boolean;
  solo?: boolean;
  danceRoutine?: number;
  cameraAspect?: number;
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
  ): void;
  draw(ctx: CanvasRenderingContext2D): void;
  isFinished(): boolean;
  getResult(): ModeResult;
  getHud(): Record<string, string | number>;
  applyRules(rules: RuleCard): void;
  destroy(): void;
}
