import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

type Phase = "calibrate" | "countdown" | "hold" | "done";

export const FREEZE_SAMPLE_MS = 250;

/** Motion samples during calibration / hold windows (stillness + energy proxies). */
export class StillnessBaseline {
  static readonly CALIBRATE_MS = 10000;
  static readonly WARMUP_MS = 2500;
  static readonly MIN_FRAMES = 8;
  static readonly RECENT_WINDOWS = 7;
  static readonly MIN_DECISION_FRAMES = 4;

  headMotion = 1e-3;
  recentMotion: number[] = [];
  calibratedAt = 0;

  private static median(xs: number[]): number {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  }

  static motionFromFeatures(f: PlayerFeatures): number {
    return Math.max(0, 1 - f.stillness + f.energy * 0.12);
  }

  computeFromSamples(samples: number[]): boolean {
    if (samples.length < StillnessBaseline.MIN_FRAMES) return false;
    this.headMotion = Math.max(StillnessBaseline.median(samples), 1e-6);
    this.calibratedAt = performance.now();
    return true;
  }

  decidingMotion(): number | null {
    if (!this.recentMotion.length) return null;
    const usual = StillnessBaseline.median(this.recentMotion);
    return usual < 1e-5 ? null : usual;
  }

  noteHoldWindow(meanMotion: number): void {
    if (!Number.isFinite(meanMotion)) return;
    this.recentMotion = [...this.recentMotion, meanMotion].slice(-StillnessBaseline.RECENT_WINDOWS);
  }
}

export class TellFusion {
  static readonly FREEZE_RATIO = 0.4;

  static motionRatio(current: number, usual: number | null): number {
    if (usual === null) return 1;
    return current / Math.max(usual, 1e-5);
  }

  static freezeEvidence(motionRatio: number, usual: number | null): { frozen: boolean; strength: number; tell: number } {
    if (usual === null) return { frozen: false, strength: 0, tell: 0.5 };
    const frozen = motionRatio < TellFusion.FREEZE_RATIO;
    const strength = frozen ? Math.min(0.7, (TellFusion.FREEZE_RATIO - motionRatio) / TellFusion.FREEZE_RATIO) : 0;
    const tell = Math.max(0, Math.min(1, frozen ? 0.85 + strength * 0.15 : 1 - Math.min(1, motionRatio)));
    return { frozen, strength, tell };
  }

  static movedEnough(motionRatio: number, usual: number | null): boolean {
    if (usual === null) return motionRatio >= TellFusion.FREEZE_RATIO;
    return motionRatio >= TellFusion.FREEZE_RATIO;
  }
}

/** Stillness duel: first to move loses. */
export class Freeze implements Mode {
  private static readonly CALIBRATE_MS = 3000;
  private static readonly COUNTDOWN_MS = 3000;
  private static readonly HOLD_MS = 12000;
  private static readonly TRACKING_GRACE_MS = 1000;

  readonly id = "freeze" as const;
  readonly name = "Freeze";
  readonly blurb = "Move naturally to calibrate, then freeze. First to move loses.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private phase: Phase = "calibrate";
  private width = 0;
  private height = 0;
  private tracked = { p1: false, p2: false };
  private elapsed = 0;
  private trackingLostMs = 0;
  private baseline: Record<PlayerId, StillnessBaseline> = { p1: new StillnessBaseline(), p2: new StillnessBaseline() };
  private calSamples: Record<PlayerId, number[]> = { p1: [], p2: [] };
  private holdSamples: Record<PlayerId, number[]> = { p1: [], p2: [] };
  private lastSampleAt = 0;
  private tell: Record<PlayerId, number> = { p1: 1, p2: 1 };
  private broke: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.width = ctx.width;
    this.height = ctx.height;
    this.tracked = { p1: false, p2: false };
    this.phase = "calibrate";
    this.elapsed = 0;
    this.trackingLostMs = 0;
    this.baseline = { p1: new StillnessBaseline(), p2: new StillnessBaseline() };
    this.calSamples = { p1: [], p2: [] };
    this.holdSamples = { p1: [], p2: [] };
    this.lastSampleAt = 0;
    this.tell = { p1: 1, p2: 1 };
    this.broke = { p1: 0, p2: 0 };
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private maybeSample(features: PlayerFeatures[]): void {
    if (this.elapsed - this.lastSampleAt < FREEZE_SAMPLE_MS) return;
    this.lastSampleAt = this.elapsed;
    for (const f of features) {
      const m = StillnessBaseline.motionFromFeatures(f);
      if (this.phase === "calibrate") this.calSamples[f.player].push(m);
      if (this.phase === "hold") {
        this.holdSamples[f.player].push(m);
        if (this.holdSamples[f.player].length > StillnessBaseline.MIN_DECISION_FRAMES) this.holdSamples[f.player].shift();
      }
    }
  }

  private holdMean(player: PlayerId): number {
    const xs = this.holdSamples[player];
    if (!xs.length) return 0;
    return xs.reduce((a, b) => a + b, 0) / xs.length;
  }

  update(dtMs: number, features: PlayerFeatures[], _events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    const observed = features.filter((f) => f.limbDirections[8] && f.arms.left && f.arms.right);
    this.tracked = {
      p1: observed.some((f) => f.player === "p1"),
      p2: observed.some((f) => f.player === "p2"),
    };
    if (!this.tracked.p1 || !this.tracked.p2) {
      if (this.phase === "hold") {
        this.trackingLostMs += dtMs;
        if (this.trackingLostMs >= Freeze.TRACKING_GRACE_MS) {
          this.notable.push("round void: tracking lost");
          this.finish("draw");
        }
      }
      return;
    }
    this.trackingLostMs = 0;
    this.elapsed += dtMs;
    this.sweat += observed.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    this.maybeSample(observed);

    if (this.phase === "calibrate") {
      if (this.elapsed >= Freeze.CALIBRATE_MS &&
          this.baseline.p1.computeFromSamples(this.calSamples.p1) &&
          this.baseline.p2.computeFromSamples(this.calSamples.p2)) {
        this.phase = "countdown";
        this.elapsed = 0;
        this.holdSamples = { p1: [], p2: [] };
      }
      return;
    }

    if (this.phase === "countdown") {
      if (this.elapsed >= Freeze.COUNTDOWN_MS) {
        this.phase = "hold";
        this.elapsed = 0;
        this.holdSamples = { p1: [], p2: [] };
        this.lastSampleAt = 0;
      }
      return;
    }

    if (this.phase === "hold") {
      for (const f of observed) {
        const usual = this.baseline[f.player].decidingMotion() ?? this.baseline[f.player].headMotion;
        const latest = StillnessBaseline.motionFromFeatures(f);
        const samples = this.holdSamples[f.player];
        const current = samples.length ? (this.holdMean(f.player) * samples.length + latest) / (samples.length + 1) : latest;
        const ratio = TellFusion.motionRatio(current, usual);
        const ev = TellFusion.freezeEvidence(TellFusion.motionRatio(latest, usual), usual);
        this.tell[f.player] = ev.tell;
        if (TellFusion.movedEnough(ratio, usual) && this.broke[f.player] === 0) {
          this.broke[f.player] = this.elapsed;
          this.notable.push(`${f.player} moved`);
        }
      }

      const bothBroke = this.broke.p1 > 0 && this.broke.p2 > 0;
      const holdLong = this.elapsed >= Freeze.HOLD_MS;
      if (bothBroke || holdLong) {
        for (const p of ["p1", "p2"] as PlayerId[]) {
          this.baseline[p].noteHoldWindow(this.holdMean(p));
        }
        let winner: PlayerId | "draw" = "draw";
        if (this.broke.p1 && this.broke.p2) {
          winner = this.broke.p1 > this.broke.p2 ? "p1" : this.broke.p2 > this.broke.p1 ? "p2" : "draw";
        } else if (this.broke.p1) winner = "p2";
        else if (this.broke.p2) winner = "p1";
        else winner = "draw";
        this.finish(winner);
      }
    }
  }

  private finish(winner: PlayerId | "draw"): void {
    this.phase = "done";
    this.finished = true;
    this.result = {
      winner,
      scores: { p1: Math.round(this.tell.p1 * 100), p2: Math.round(this.tell.p2 * 100) },
      notable: this.notable.slice(-6),
      sweat: Math.round(this.sweat),
    };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.fillStyle = "#14151c";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.font = CanvasFonts.title(30);
    ctx.fillStyle = "#f4f4f0";

    const tracking = this.tracked.p1 && this.tracked.p2;
    const title = this.finished ? "ROUND OVER" : !tracking ? "STEP INTO FRAME" :
      this.phase === "calibrate" ? "MOVE NATURALLY" : this.phase === "countdown" ? "GET READY TO FREEZE" : "HOLD STILL";
    const detail = this.finished ? "" : !tracking ? "Both players must stay visible" :
      this.phase === "calibrate" ? "Shift and move your arms to measure normal motion" :
      this.phase === "countdown" ? `Freeze in ${Math.max(1, Math.ceil((Freeze.COUNTDOWN_MS - this.elapsed) / 1000))}…` :
      `${Math.max(0, Math.ceil((Freeze.HOLD_MS - this.elapsed) / 1000))}s  ·  First to move loses`;
    ctx.fillText(title, w / 2, h * 0.23, w - 32);
    ctx.font = CanvasFonts.label(19);
    ctx.fillText(detail, w / 2, h * 0.23 + 35, w - 32);

    (["p1", "p2"] as const).forEach((id, i) => {
      const color = i ? "#d1fa62" : "#ff9866";
      const left = w / 2 * i + 22;
      const cardW = w / 2 - 44;
      const y = h * 0.48;
      const moved = this.broke[id] > 0;
      const status = !this.tracked[id] ? "NOT TRACKED" : moved ? "! MOVED" :
        this.phase === "calibrate" ? "MEASURING" : this.phase === "countdown" ? "READY" : "• STILL";
      const value = this.phase === "calibrate" ? Math.min(1, this.calSamples[id].length / (Freeze.CALIBRATE_MS / FREEZE_SAMPLE_MS)) :
        this.phase === "countdown" ? 1 : this.tell[id];
      ctx.fillStyle = "#272a36";
      ctx.fillRect(left, y, cardW, h * 0.35);
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.title(23);
      ctx.fillText(`P${i + 1}`, left + cardW / 2, y + 32);
      ctx.fillStyle = moved ? "#f46d83" : "#f4f4f0";
      ctx.font = CanvasFonts.label(17);
      ctx.fillText(status, left + cardW / 2, y + 60);
      ctx.fillStyle = "#414454";
      ctx.fillRect(left + 16, y + 76, cardW - 32, 12);
      if (this.tracked[id]) {
        ctx.fillStyle = moved ? "#f46d83" : color;
        ctx.fillRect(left + 16, y + 76, (cardW - 32) * value, 12);
      }
    });
    ctx.restore();
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return (
      this.result ?? {
        winner: "draw",
        scores: { p1: 0, p2: 0 },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return { phase: this.phase, p1tell: `${Math.round(this.tell.p1 * 100)}%`, p2tell: `${Math.round(this.tell.p2 * 100)}%` };
  }

  destroy(): void {}
}
