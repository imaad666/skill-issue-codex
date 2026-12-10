import { PlayerId } from "../pose/types";

export interface RuleCard {
  version: string;
  target: PlayerId;
  changelog: string;
  reason: string;
  damageMultiplier: number;
  speedMultiplier: number;
  gravityMultiplier: number;
  allowedMoves: Array<"jab" | "cross" | "block" | "dodge" | "all">;
  blockArm: "either" | "left" | "right";
  repRangeScale: number;
  poseWindowMs: number;
  handicapLabel: string;
}

export class RuleCardFactory {
  static defaults(): RuleCard {
    return {
      version: "v0.1.0",
      target: "p2",
      changelog: "baseline rules — no patches yet",
      reason: "fresh cabinet",
      damageMultiplier: 1,
      speedMultiplier: 1,
      gravityMultiplier: 1,
      allowedMoves: ["all"],
      blockArm: "either",
      repRangeScale: 1,
      poseWindowMs: 1800,
      handicapLabel: "none",
    };
  }

  static cachedPool(): RuleCard[] {
    return [
      {
        version: "v0.1.1",
        target: "p1",
        changelog: "P1 right punches deal half damage",
        reason: "that windmill was embarrassing",
        damageMultiplier: 0.5,
        speedMultiplier: 1,
        gravityMultiplier: 1,
        allowedMoves: ["all"],
        blockArm: "either",
        repRangeScale: 1,
        poseWindowMs: 1800,
        handicapLabel: "half damage",
      },
      {
        version: "v0.1.2",
        target: "p2",
        changelog: "P2 must block with left arm only; dodges still free",
        reason: "crossed arms looked like a hug",
        damageMultiplier: 1,
        speedMultiplier: 1,
        gravityMultiplier: 1,
        allowedMoves: ["jab", "cross", "dodge", "block"],
        blockArm: "left",
        repRangeScale: 1,
        poseWindowMs: 1800,
        handicapLabel: "left-block only",
      },
      {
        version: "v0.1.3",
        target: "p1",
        changelog: "P1 rep depth nerfed (half range). Gravity feels heavier.",
        reason: "ghost reps detected",
        damageMultiplier: 1,
        speedMultiplier: 0.85,
        gravityMultiplier: 1.6,
        allowedMoves: ["all"],
        blockArm: "either",
        repRangeScale: 0.5,
        poseWindowMs: 1600,
        handicapLabel: "shallow reps",
      },
      {
        version: "v0.1.4",
        target: "p2",
        changelog: "P2 jabs only this round — crosses banned",
        reason: "too spicy, dial it back",
        damageMultiplier: 1.1,
        speedMultiplier: 1,
        gravityMultiplier: 1,
        allowedMoves: ["jab", "block", "dodge"],
        blockArm: "either",
        repRangeScale: 1,
        poseWindowMs: 1800,
        handicapLabel: "jabs only",
      },
    ];
  }
}
