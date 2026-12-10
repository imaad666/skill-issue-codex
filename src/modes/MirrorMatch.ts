import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId } from "../pose/types";
import type { RuleCard } from "../patch/RuleCard";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import { PoseTargetGuide } from "./PoseTargetGuide";

export class MirrorMatch implements Mode {
  readonly id = "mirror" as const;
  readonly name = "Mirror";
  readonly blurb = "Match the ghost together. Only simultaneous holds score.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private static readonly BEATS = 12;
  private static readonly HOLD_MS = 240;
  private static readonly MOVES = Object.values(PoseTargetGuide.TARGETS);
  private rules!: RuleCard;
  private width = 640;
  private height = 360;
  private windowMs = 1800;
  private remaining = 1800;
  private score = 0;
  private combo = 0;
  private beats = 0;
  private heldMs = 0;
  private notable: string[] = [];
  private sweat = 0;
  private matches = MirrorMatch.emptyMatches();
  private feedback = "";
  private feedbackMs = 0;

  private static emptyMatches(): Record<PlayerId, { score: number; tracked: boolean }> {
    return { p1: { score: 0, tracked: false }, p2: { score: 0, tracked: false } };
  }

  setup(ctx: ModeContext): void {
    this.width = ctx.width;
    this.height = ctx.height;
    this.score = this.combo = this.beats = this.heldMs = this.sweat = 0;
    this.feedback = "";
    this.feedbackMs = 0;
    this.notable = [];
    this.matches = MirrorMatch.emptyMatches();
    this.applyRules(ctx.rules);
    this.remaining = this.windowMs;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
    this.windowMs = Math.max(800, rules.poseWindowMs);
    this.remaining = Math.min(this.remaining, this.windowMs);
  }

  private target() {
    return MirrorMatch.MOVES[this.beats % MirrorMatch.MOVES.length]!;
  }

  private threshold(player: PlayerId): number {
    return this.rules.target === player ? 0.65 : 0.6;
  }

  update(dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished()) return;
    this.feedbackMs -= dtMs;
    this.sweat += features.reduce((sum, f) => sum + f.energy, 0);
    const windowTime = Math.min(dtMs, this.remaining / this.rules.speedMultiplier);
    this.remaining -= dtMs * this.rules.speedMultiplier;
    this.matches = MirrorMatch.emptyMatches();
    for (const f of features) this.matches[f.player] = PoseTargetGuide.match(this.target(), f);
    const synced = PoseTargetGuide.PLAYERS.every((p) => this.matches[p].score >= this.threshold(p));
    this.heldMs = synced ? this.heldMs + windowTime : 0;
    if (this.heldMs >= MirrorMatch.HOLD_MS) {
      this.combo += 1;
      this.score += 100 + this.combo * 15;
      this.notable.push(`synced ${this.target().label}`);
      this.advance("SYNCED");
    } else if (this.remaining <= 0) {
      this.combo = 0;
      this.notable.push(`missed ${this.target().label}`);
      this.advance("MISSED");
    }
  }

  private advance(feedback: "SYNCED" | "MISSED"): void {
    this.beats += 1;
    this.feedback = feedback;
    this.feedbackMs = 450;
    this.matches = MirrorMatch.emptyMatches();
    this.heldMs = 0;
    if (feedback === "SYNCED") this.windowMs = Math.max(800, this.windowMs - 40);
    this.remaining = this.windowMs;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const meter = (p: PlayerId) => {
      const { score, tracked } = this.matches[p];
      const mark = this.threshold(p);
      return { value: score, mark, text: !tracked ? "STEP INTO FRAME" : `${Math.round(score * 100)}%${score >= mark ? "  HOLD" : ""}` };
    };
    const status = this.feedbackMs > 0 ? `  ·  ${this.feedback}` : "";
    PoseTargetGuide.draw(ctx, this.width, this.height, "SYNC",
      `${this.score} PTS  ·  x${this.combo}  ·  ${Math.min(this.beats + 1, MirrorMatch.BEATS)}/${MirrorMatch.BEATS}${status}`,
      this.target(), this.remaining / this.windowMs, { p1: meter("p1"), p2: meter("p2") });
  }

  isFinished(): boolean { return this.beats >= MirrorMatch.BEATS; }

  getResult(): ModeResult {
    return { winner: "coop", scores: { p1: this.score, p2: this.score }, notable: this.notable.slice(-6), sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    return { score: this.score, combo: this.combo, pose: this.target().label, beat: `${Math.min(this.beats + 1, MirrorMatch.BEATS)}/${MirrorMatch.BEATS}` };
  }

  destroy(): void {}
}
