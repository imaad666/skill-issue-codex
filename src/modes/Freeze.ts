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
    const start = 0;
    const settled = samples.slice(Math.floor((StillnessBaseline.WARMUP_MS / FREEZE_SAMPLE_MS) * start));
    const pool = settled.length >= StillnessBaseline.MIN_FRAMES ? settled : samples;
    this.headMotion = Math.max(StillnessBaseline.median(pool), 1e-6);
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

/** Stillness duel: last to move loses. */
export class Freeze implements Mode {
  private static readonly CALIBRATE_MS = 3000;
  private static readonly COUNTDOWN_MS = 3000;

  readonly id = "freeze" as const;
  readonly name = "Freeze";
  readonly blurb = "Calibrate, then hold still. Last to move loses.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private phase: Phase = "calibrate";
  private elapsed = 0;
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
    this.phase = "calibrate";
    this.elapsed = 0;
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

  private maybeSample(now: number, features: PlayerFeatures[]): void {
    if (now - this.lastSampleAt < FREEZE_SAMPLE_MS) return;
    this.lastSampleAt = now;
    for (const f of features) {
      const m = StillnessBaseline.motionFromFeatures(f);
      if (this.phase === "calibrate") this.calSamples[f.player].push(m);
      if (this.phase === "hold") this.holdSamples[f.player].push(m);
    }
  }

  private holdMean(player: PlayerId): number {
    const xs = this.holdSamples[player];
    if (!xs.length) return 0;
    return xs.reduce((a, b) => a + b, 0) / xs.length;
  }

  update(dtMs: number, features: PlayerFeatures[], _events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    const now = performance.now();
    this.maybeSample(now, features);

    if (this.phase === "calibrate") {
      if (this.elapsed >= Freeze.CALIBRATE_MS) {
        for (const p of ["p1", "p2"] as PlayerId[]) {
          this.baseline[p].computeFromSamples(this.calSamples[p]);
        }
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
      for (const f of features) {
        const usual = this.baseline[f.player].decidingMotion() ?? this.baseline[f.player].headMotion;
        const current = this.holdMean(f.player) || StillnessBaseline.motionFromFeatures(f);
        const ratio = TellFusion.motionRatio(current, usual);
        const ev = TellFusion.freezeEvidence(ratio, usual);
        this.tell[f.player] = ev.tell;
        if (TellFusion.movedEnough(ratio, usual) && this.broke[f.player] === 0) {
          this.broke[f.player] = performance.now();
          this.notable.push(`${f.player} moved`);
        }
      }

      const bothBroke = this.broke.p1 > 0 && this.broke.p2 > 0;
      const holdLong = this.elapsed > 12000;
      if (bothBroke || holdLong) {
        for (const p of ["p1", "p2"] as PlayerId[]) {
          this.baseline[p].noteHoldWindow(this.holdMean(p));
        }
        this.phase = "done";
        this.finished = true;
        let winner: PlayerId | "draw" = "draw";
        if (this.broke.p1 && this.broke.p2) {
          winner = this.broke.p1 > this.broke.p2 ? "p1" : this.broke.p2 > this.broke.p1 ? "p2" : "draw";
        } else if (this.broke.p1) winner = "p2";
        else if (this.broke.p2) winner = "p1";
        else winner = "draw";
        this.result = {
          winner,
          scores: {
            p1: Math.round(this.tell.p1 * 100),
            p2: Math.round(this.tell.p2 * 100),
          },
          notable: this.notable.slice(-6),
          sweat: Math.round(this.sweat),
        };
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, w, 72);
    ctx.font = CanvasFonts.hud(16);
    ctx.fillStyle = "#f4f4f0";

    let title = "CALIBRATING…";
    if (this.phase === "countdown") title = `FREEZE IN ${Math.ceil((Freeze.COUNTDOWN_MS - this.elapsed) / 1000)}`;
    if (this.phase === "hold") title = "HOLD STILL";
    if (this.phase === "done") title = "DONE";
    ctx.fillText(title, 16, 28);

    const meter = (label: string, v: number, y: number) => {
      ctx.fillText(label, 16, y);
      ctx.strokeStyle = "#888";
      ctx.strokeRect(120, y - 12, w - 140, 14);
      ctx.fillStyle = v > 0.6 ? "#4f4" : "#f84";
      ctx.fillRect(120, y - 12, (w - 140) * v, 14);
    };
    meter("P1 tell", this.tell.p1, 52);
    meter("P2 tell", this.tell.p2, h - 40);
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
    return { phase: this.phase, p1tell: this.tell.p1, p2tell: this.tell.p2 };
  }

  destroy(): void {}
}