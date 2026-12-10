import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

export const MEASURED_MAX = 70;

export const PARTS = [
  { key: "footLine", label: "Foot placement", max: 20 },
  { key: "rhythm", label: "Rhythm", max: 12 },
  { key: "posture", label: "Posture", max: 18 },
  { key: "line", label: "Straight line", max: 6 },
  { key: "head", label: "Head steadiness", max: 6 },
  { key: "arms", label: "Arms", max: 4 },
  { key: "turn", label: "Turn", max: 4 },
] as const;

export const RULES = {
  footLine: { best: 2.5, worst: 10 },
  stepRhythm: { best: 0.05, worst: 0.2 },
  pace: { best: 0.12, worst: 0.5 },
  shoulderSway: { best: 2, worst: 6 },
  shoulderLevel: { best: 0.8, worst: 4 },
  trunkSway: { best: 2.5, worst: 5 },
  bounce: { best: 3, worst: 6 },
  neck: { best: 12, worst: 7.3 },
  gaze: { best: 1.5, worst: 4.7 },
  neckDrop: { best: 0.6, worst: 3.5 },
  gazeDrop: { best: 1.5, worst: 4 },
  headTilt: { best: 1.5, worst: 8 },
  torsoSpread: { best: 2.5, worst: 11 },
  headMovement: { best: 2, worst: 5.5 },
  armBalance: { best: 0.75, worst: 0.3 },
  turnTime: { best: 2.2, worst: 6 },
  turnWobble: { best: 12, worst: 47 },
} as const;

export class PoseScore {
  static ramp(x: number, best: number, worst: number): number {
    if (best < worst) return x <= best ? 1 : x >= worst ? 0 : (worst - x) / (worst - best);
    return x >= best ? 1 : x <= worst ? 0 : (x - worst) / (best - worst);
  }

  static armAmount(x: number): number {
    if (x < 1.2) return PoseScore.ramp(x, 1.2, 0.3);
    if (x > 20) return PoseScore.ramp(x, 20, 38);
    return 1;
  }

  private static blend(parts: Array<[number | null, number]>): number | null {
    let earned = 0;
    let weight = 0;
    for (const [quality, w] of parts) {
      if (quality === null) continue;
      weight += w;
      earned += quality * w;
    }
    return weight ? earned / weight : null;
  }

  static metricsFromFeatures(f: PlayerFeatures, energyVar: number, kneeVar: number): Record<string, number> {
    const kneeBend = 180 - Math.min(f.leftKneeAngle, f.rightKneeAngle);
    const armSwing = (Math.abs(f.leftWrist.y - f.rightWrist.y) / Math.max(0.05, f.torsoLen)) * 100;
    const armBalance = 1 - Math.min(1, Math.abs(f.leftWrist.y - f.rightWrist.y) / Math.max(0.05, f.torsoLen));
    return {
      footLine: Math.abs(f.lean) * 100,
      stepRhythm: energyVar,
      pace: energyVar * 0.85,
      shoulderSway: (1 - f.stillness) * 8,
      shoulderLevel: Math.abs(f.lean) * 5,
      trunkSway: Math.abs(f.lean) * 6,
      bounce: f.hipDrop * 100,
      neckDrop: f.hipDrop * 100,
      torsoSpread: Math.abs(f.lean) * 100,
      headMovement: (1 - f.stillness) * 100,
      armSwing,
      armBalance,
      kneeBend,
      headTilt: Math.abs(f.lean) * 12,
      turnTime: energyVar * 3,
      turnWobble: kneeVar * 100,
    };
  }

  static measuredScore(f: PlayerFeatures, energyVar: number, kneeVar: number): number {
    const m = PoseScore.metricsFromFeatures(f, energyVar, kneeVar);
    const of = (key: keyof typeof RULES) => PoseScore.ramp(m[key] ?? 0, RULES[key].best, RULES[key].worst);

    const foot = of("footLine");
    const rhythm = PoseScore.blend([
      [of("stepRhythm"), 6],
      [of("pace"), 4],
    ]);
    const posture = PoseScore.blend([
      [of("shoulderSway"), 5],
      [of("shoulderLevel"), 2],
      [of("trunkSway"), 1],
      [of("neckDrop"), 3],
      [of("bounce"), 1],
      [of("headTilt"), 2],
    ]);
    const line = of("torsoSpread");
    const head = of("headMovement");
    const arms = PoseScore.blend([
      [PoseScore.armAmount(m.armSwing ?? 0), 1],
      [of("armBalance"), 1],
    ]);
    const turn = PoseScore.blend([
      [of("turnTime"), 1],
      [of("turnWobble"), 1],
    ]);

    const parts: Array<[number | null, number]> = [
      [foot, 20],
      [rhythm, 12],
      [posture, 18],
      [line, 6],
      [head, 6],
      [arms, 4],
      [turn, 4],
    ];
    let earned = 0;
    let seenMax = 0;
    for (const [q, w] of parts) {
      if (q === null) continue;
      seenMax += w;
      earned += q * w;
    }
    if (!seenMax) return 0;
    return Math.round((earned / seenMax) * MEASURED_MAX);
  }
}

const TARGETS = ["T-POS", "GUARD", "LEAN", "SQUAT", "WAVE"] as const;

/** Timed pose holds; 2P showdown on measured score (0–70). */
export class Pose implements Mode {
  readonly id = "pose" as const;
  readonly name = "Pose";
  readonly blurb = "Hold poses on cue. Best measured score wins.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private rules!: RuleCard;
  private targetIdx = 0;
  private windowMs = 4000;
  private remaining = 4000;
  private scores: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private roundScores: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private energyHist: Record<PlayerId, number[]> = { p1: [], p2: [] };
  private kneeHist: Record<PlayerId, number[]> = { p1: [], p2: [] };
  private rounds = 0;
  private maxRounds = 5;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.targetIdx = 0;
    this.remaining = this.windowMs;
    this.scores = { p1: 0, p2: 0 };
    this.roundScores = { p1: 0, p2: 0 };
    this.energyHist = { p1: [], p2: [] };
    this.kneeHist = { p1: [], p2: [] };
    this.rounds = 0;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private target(): string {
    return TARGETS[this.targetIdx % TARGETS.length]!;
  }

  private variance(xs: number[]): number {
    if (xs.length < 3) return 0.1;
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / xs.length);
  }

  update(dtMs: number, features: PlayerFeatures[], _events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.remaining -= dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);

    for (const f of features) {
      this.energyHist[f.player].push(f.energy);
      if (this.energyHist[f.player].length > 30) this.energyHist[f.player].shift();
      const knee = Math.min(f.leftKneeAngle, f.rightKneeAngle);
      this.kneeHist[f.player].push(knee);
      if (this.kneeHist[f.player].length > 30) this.kneeHist[f.player].shift();
      const m = PoseScore.measuredScore(f, this.variance(this.energyHist[f.player]), this.variance(this.kneeHist[f.player]));
      this.roundScores[f.player] = Math.max(this.roundScores[f.player], m);
    }

    if (this.remaining <= 0) {
      this.scores.p1 += this.roundScores.p1;
      this.scores.p2 += this.roundScores.p2;
      this.notable.push(`round ${this.target()} P1=${this.roundScores.p1} P2=${this.roundScores.p2}`);
      this.rounds += 1;
      this.targetIdx += 1;
      this.remaining = this.windowMs;
      this.roundScores = { p1: 0, p2: 0 };
      this.energyHist = { p1: [], p2: [] };
      this.kneeHist = { p1: [], p2: [] };
      if (this.rounds >= this.maxRounds) {
        this.finished = true;
        const winner: PlayerId | "draw" =
          this.scores.p1 === this.scores.p2 ? "draw" : this.scores.p1 > this.scores.p2 ? "p1" : "p2";
        this.result = {
          winner,
          scores: { ...this.scores },
          notable: this.notable.slice(-6),
          sweat: Math.round(this.sweat),
        };
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 64);
    ctx.font = CanvasFonts.hud(18);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`POSE: ${this.target()}  (${this.rounds + 1}/${this.maxRounds})`, 16, 26);
    ctx.fillText(`TOTAL P1 ${this.scores.p1}  P2 ${this.scores.p2}`, 16, 50);
    ctx.fillText(`LIVE P1 ${this.roundScores.p1}  P2 ${this.roundScores.p2}`, w * 0.45, 50);
    const pct = Math.max(0, this.remaining / this.windowMs);
    ctx.fillStyle = "#0ff";
    ctx.fillRect(16, 58, (w - 32) * pct, 4);
    ctx.restore();
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return (
      this.result ?? {
        winner: "draw",
        scores: { ...this.scores },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return { target: this.target(), p1: this.scores.p1, p2: this.scores.p2 };
  }

  destroy(): void {}
}