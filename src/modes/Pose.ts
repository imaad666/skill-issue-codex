import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId } from "../pose/types";
import type { RuleCard } from "../patch/RuleCard";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import type { FigureRig } from "./MotionFigure";
import { PoseTargetGuide } from "./PoseTargetGuide";

export const MEASURED_MAX = 70;

/** Score the whole hold, not a peak frame or stillness in an unrelated pose. */
export class Pose implements Mode {
  readonly id = "pose" as const;
  readonly name = "Pose";
  readonly blurb = "Hold each ghost pose. Better, steadier matches earn more points.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private static readonly WINDOW_MS = 4000;
  private static readonly SETUP_MS = 700;
  static readonly MOVES = [
    PoseTargetGuide.TARGETS.t, PoseTargetGuide.TARGETS.guard, PoseTargetGuide.TARGETS.left,
    PoseTargetGuide.TARGETS.squat, PoseTargetGuide.TARGETS.wave,
  ] as const;
  private width = 640;
  private height = 360;
  private solo = false;
  private remaining = Pose.WINDOW_MS;
  private rounds = 0;
  private scores = { p1: 0, p2: 0 };
  private accumulated = { p1: 0, p2: 0 };
  private live: Partial<Record<PlayerId, number>> = {};
  private rigs: Partial<Record<PlayerId, FigureRig>> = {};
  private notable: string[] = [];
  private sweat = 0;

  setup(ctx: ModeContext): void {
    this.width = ctx.width;
    this.height = ctx.height;
    this.solo = ctx.solo ?? false;
    this.remaining = Pose.WINDOW_MS;
    this.rounds = 0;
    this.scores = { p1: 0, p2: 0 };
    this.accumulated = { p1: 0, p2: 0 };
    this.live = {};
    this.rigs = {};
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(_rules: RuleCard): void {}

  private target() {
    return Pose.MOVES[Math.min(this.rounds, Pose.MOVES.length - 1)]!;
  }

  update(dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished()) return;
    const holdDuration = Pose.WINDOW_MS - Pose.SETUP_MS;
    const measuredMs = Math.max(0, Math.min(this.remaining, holdDuration) - Math.max(0, this.remaining - dtMs));
    this.remaining -= dtMs;
    this.live = {};
    const players = this.solo ? ["p1"] as const : PoseTargetGuide.PLAYERS;
    for (const player of players) {
      const f = features.find((sample) => sample.player === player);
      this.rigs[player] = f ? PoseTargetGuide.tracked(f, this.rigs[player], dtMs) : undefined;
      if (!f) continue;
      this.sweat += f.energy;
      const { score, tracked } = PoseTargetGuide.match(this.target(), f);
      if (!tracked) continue;
      const quality = Math.max(0, (score - 0.5) * 2) * (0.7 + f.stillness * 0.3);
      this.live[f.player] = quality;
      this.accumulated[f.player] += quality * measuredMs;
    }
    if (this.remaining <= 0) {
      const earned = (p: PlayerId) => Math.round(this.accumulated[p] / holdDuration * MEASURED_MAX);
      const p1 = earned("p1");
      const p2 = earned("p2");
      this.scores.p1 += p1;
      this.scores.p2 += p2;
      this.notable.push(`${this.target().label}: P1 +${p1}${this.solo ? "" : `, P2 +${p2}`}`);
      this.rounds += 1;
      this.remaining = Pose.WINDOW_MS;
      this.accumulated = { p1: 0, p2: 0 };
      this.live = {};
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const meter = (p: PlayerId) => ({ value: this.live[p] ?? 0, rig: this.rigs[p] });
    const elapsed = Pose.WINDOW_MS - this.remaining;
    const previous = this.isFinished() ? this.target() : Pose.MOVES[this.rounds - 1];
    PoseTargetGuide.draw(ctx, this.width, this.height,
      `${Math.min(this.rounds + 1, Pose.MOVES.length)}/${Pose.MOVES.length}  ·  P1 ${this.scores.p1}${this.solo ? "" : `  ·  P2 ${this.scores.p2}`}`,
      this.target(), previous, elapsed, this.remaining / Pose.WINDOW_MS, { p1: meter("p1"), p2: meter("p2") },
      this.solo, Math.max(0, elapsed - Pose.SETUP_MS) / (Pose.WINDOW_MS - Pose.SETUP_MS));
  }

  isFinished(): boolean { return this.rounds >= Pose.MOVES.length; }

  getResult(): ModeResult {
    const { p1, p2 } = this.scores;
    const winner = !this.isFinished() || p1 === p2 ? "draw" : p1 > p2 ? "p1" : "p2";
    return { winner, scores: { ...this.scores }, notable: this.notable.slice(-6), sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    return { p1: this.scores.p1, ...(this.solo ? {} : { p2: this.scores.p2 }) };
  }

  destroy(): void {}
}
