import { RuleCard } from "./RuleCard";
import { PlayerId } from "../pose/types";

const MOVES = new Set(["jab", "cross", "block", "dodge", "all"]);

export class RuleCardSchema {
  static validate(input: unknown): { ok: true; card: RuleCard } | { ok: false; error: string } {
    if (!input || typeof input !== "object") {
      return { ok: false, error: "not an object" };
    }
    const o = input as Record<string, unknown>;
    const num = (k: string, min: number, max: number): number | null => {
      const v = o[k];
      if (typeof v !== "number" || Number.isNaN(v) || v < min || v > max) return null;
      return v;
    };
    const str = (k: string): string | null =>
      typeof o[k] === "string" && (o[k] as string).length > 0 ? (o[k] as string) : null;

    const version = str("version");
    const changelog = str("changelog");
    const reason = str("reason");
    const handicapLabel = str("handicapLabel");
    const target = o.target;
    if (target !== "p1" && target !== "p2") return { ok: false, error: "bad target" };
    if (!version || !changelog || !reason || !handicapLabel) {
      return { ok: false, error: "missing string fields" };
    }

    const damageMultiplier = num("damageMultiplier", 0.25, 2.5);
    const speedMultiplier = num("speedMultiplier", 0.5, 2);
    const gravityMultiplier = num("gravityMultiplier", 0.5, 3);
    const repRangeScale = num("repRangeScale", 0.35, 1.5);
    const poseWindowMs = num("poseWindowMs", 800, 4000);
    if (
      damageMultiplier == null ||
      speedMultiplier == null ||
      gravityMultiplier == null ||
      repRangeScale == null ||
      poseWindowMs == null
    ) {
      return { ok: false, error: "numeric field out of range" };
    }

    const blockArm = o.blockArm;
    if (blockArm !== "either" && blockArm !== "left" && blockArm !== "right") {
      return { ok: false, error: "bad blockArm" };
    }

    if (!Array.isArray(o.allowedMoves) || o.allowedMoves.length === 0) {
      return { ok: false, error: "allowedMoves empty" };
    }
    for (const m of o.allowedMoves) {
      if (typeof m !== "string" || !MOVES.has(m)) {
        return { ok: false, error: `illegal move ${String(m)}` };
      }
    }

    const card: RuleCard = {
      version,
      target: target as PlayerId,
      changelog,
      reason,
      damageMultiplier,
      speedMultiplier,
      gravityMultiplier,
      allowedMoves: o.allowedMoves as RuleCard["allowedMoves"],
      blockArm,
      repRangeScale,
      poseWindowMs,
      handicapLabel,
    };
    return { ok: true, card };
  }
}
