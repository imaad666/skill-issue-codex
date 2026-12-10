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
    return usual !== null && motionRatio >= TellFusion.FREEZE_RATIO;
  }
}

/** Canvas translation of the source Calibration lock/progress, TellHUD gauge, and BluffMeter fill. */
class FreezeGauge {
  static draw(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    tracked: boolean,
    color: string,
    status: string,
    progress: number | null,
    ratio: number | null,
    id: PlayerId,
  ): void {
    const h = 119;
    ctx.fillStyle = "#272a36";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = "#55586e";
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.font = CanvasFonts.title(18);
    ctx.fillStyle = color;
    ctx.fillText(id.toUpperCase(), x + 15, y + 28);

    const lock = tracked ? "TRACKING LOCK" : "NO TRACKING";
    ctx.font = CanvasFonts.label(13);
    const pillW = ctx.measureText(lock).width + 18;
    ctx.fillStyle = tracked ? color : "#f46d83";
    ctx.beginPath();
    ctx.roundRect(x + w - pillW - 13, y + 11, pillW, 24, 12);
    ctx.fill();
    ctx.fillStyle = "#161925";
    ctx.textAlign = "center";
    ctx.fillText(lock, x + w - 13 - pillW / 2, y + 27);

    const isCalibrating = progress !== null;
    const meterX = x + 15;
    const meterW = w - 30;
    const meterY = y + 66;
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.label(16);
    ctx.textAlign = "left";
    ctx.fillText(isCalibrating ? "Baseline" : "Movement", meterX, y + 57);
    ctx.textAlign = "right";
    const display = !tracked ? "—" : progress !== null ? `${Math.round(progress * 100)}%` :
      ratio === null ? "—" : `${ratio.toFixed(1)}×`;
    ctx.fillText(display, x + w - 15, y + 57);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(meterX, meterY, meterW, 10, 5);
    ctx.clip();
    ctx.fillStyle = "#161925";
    ctx.fillRect(meterX, meterY, meterW, 10);
    if (tracked) {
      const value = Math.round(Math.min(1, Math.max(0, progress ?? ratio ?? 0)) * 100) / 100;
      const levelW = meterW * value;
      if (isCalibrating) ctx.fillStyle = color;
      else {
        const fill = ctx.createLinearGradient(meterX, 0, meterX + meterW, 0);
        fill.addColorStop(0, "#d1fa62");
        fill.addColorStop(.5, "#ff9866");
        fill.addColorStop(1, "#f46d83");
        ctx.fillStyle = fill;
      }
      ctx.fillRect(meterX, meterY, levelW, 10);
    }
    ctx.restore();
    if (!isCalibrating) {
      ctx.fillStyle = "#f4f4f0";
      ctx.fillRect(meterX + meterW * TellFusion.FREEZE_RATIO - 1, meterY - 3, 2, 16);
    }
    ctx.font = CanvasFonts.label(15);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(status, x + w / 2, y + 103, w - 30);
  }
}

/** Stillness duel: first to move loses. */
export class Freeze implements Mode {
  private static readonly CALIBRATE_MS = 3000;
  private static readonly COUNTDOWN_MS = 3000;
  private static readonly HOLD_MS = 12000;
  private static readonly TRACKING_GRACE_MS = 1000;
  private static readonly SOLO_TIMEOUT_MS = 25000;

  readonly id = "freeze" as const;
  readonly name = "Freeze";
  readonly blurb = "Move naturally to calibrate, then freeze. First to move loses.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private solo = false;
  private activePlayers: readonly PlayerId[] = ["p1", "p2"];
  private started = false;
  private roundMs = 0;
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
  private ratio: Record<PlayerId, number | null> = { p1: null, p2: null };
  private broke: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;

  static guideMarkup(): string {
    return `<figure style="margin:0;text-align:center"><img width="230" height="80" alt="Example of a locked movement meter below the freeze line" style="display:block;margin:auto;max-width:100%" src="${import.meta.env?.BASE_URL ?? "/"}guides/freeze/stillness-meter.svg"><figcaption>Keep movement below the marker</figcaption></figure>`;
  }

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.solo = ctx.solo ?? false;
    this.activePlayers = this.solo ? ["p1"] : ["p1", "p2"];
    this.started = false;
    this.roundMs = 0;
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
    this.ratio = { p1: null, p2: null };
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
    const observed = this.activePlayers.flatMap((id) => features.find((f) =>
      f.player === id && f.limbDirections[8] && f.arms.left && f.arms.right &&
      Number.isFinite(f.stillness) && Number.isFinite(f.energy),
    ) ?? []);
    this.tracked = {
      p1: observed.some((f) => f.player === "p1"),
      p2: observed.some((f) => f.player === "p2"),
    };
    if (this.solo) {
      this.started ||= this.tracked.p1;
      if (this.started) this.roundMs += dtMs;
      if (this.roundMs >= Freeze.SOLO_TIMEOUT_MS) {
        this.notable.push("round void: incomplete tracking");
        this.finish("draw");
        return;
      }
    }
    if (!this.activePlayers.every((id) => this.tracked[id])) {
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
          this.activePlayers.every((id) => this.baseline[id].computeFromSamples(this.calSamples[id]))) {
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
        this.ratio[f.player] = ratio;
        if (samples.length >= StillnessBaseline.MIN_DECISION_FRAMES &&
            TellFusion.movedEnough(ratio, usual) && this.broke[f.player] === 0) {
          this.broke[f.player] = this.elapsed;
          this.notable.push(`${f.player} moved`);
        }
      }

      const bothBroke = this.broke.p1 > 0 && this.broke.p2 > 0;
      const holdLong = this.elapsed >= Freeze.HOLD_MS;
      if (this.solo) {
        if (this.broke.p1) this.finish("draw");
        else if (holdLong) {
          this.notable.push("hold complete");
          this.finish("p1");
        }
        return;
      }
      if (bothBroke || holdLong) {
        for (const p of this.activePlayers) {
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

  private stillness(id: PlayerId): number | null {
    const ratio = this.ratio[id];
    return ratio === null ? null : 1 - Math.min(1, ratio);
  }

  private finish(winner: PlayerId | "draw"): void {
    this.phase = "done";
    this.finished = true;
    this.result = {
      winner,
      scores: {
        p1: Math.round((this.stillness("p1") ?? 0) * 100),
        p2: Math.round((this.stillness("p2") ?? 0) * 100),
      },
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

    const tracking = this.activePlayers.every((id) => this.tracked[id]);
    const title = this.finished ? this.solo && this.result?.winner === "p1" ? "HOLD COMPLETE" :
      this.solo && this.broke.p1 ? "HOLD BROKEN" : "ROUND OVER" : !tracking ? "STEP INTO FRAME" :
      this.phase === "calibrate" ? "MOVE NATURALLY" : this.phase === "countdown" ? "GET READY TO FREEZE" : "HOLD STILL";
    const detail = this.finished ? "" : !tracking ? (this.solo ? "Stay visible to continue" : "Both players must stay visible") :
      this.phase === "calibrate" ? "Shift and move your arms to measure normal motion" :
      this.phase === "countdown" ? `Freeze in ${Math.max(1, Math.ceil((Freeze.COUNTDOWN_MS - this.elapsed) / 1000))}…` :
      `${Math.max(0, Math.ceil((Freeze.HOLD_MS - this.elapsed) / 1000))}s  ·  ${this.solo ? "Stay below the marker" : "First to move loses"}`;
    ctx.fillText(title, w / 2, h * 0.23, w - 32);
    ctx.font = CanvasFonts.label(19);
    ctx.fillText(detail, w / 2, h * 0.23 + 35, w - 32);

    this.activePlayers.forEach((id, i) => {
      const color = i ? "#d1fa62" : "#ff9866";
      const cardW = this.solo ? Math.min(380, w - 44) : w / 2 - 44;
      const left = this.solo ? (w - cardW) / 2 : w / 2 * i + 22;
      const moved = this.broke[id] > 0;
      const ratio = this.ratio[id];
      const status = !this.tracked[id] ? "NOT TRACKED" : moved ? "! MOVED" :
        this.phase === "calibrate" ? "MEASURING" : this.phase === "countdown" ? "READY" :
        ratio === null ? "MEASURING" : ratio >= TellFusion.FREEZE_RATIO ? "OVER LIMIT" : "STILL";
      const progress = this.phase === "calibrate" ? Math.min(1, this.calSamples[id].length / (Freeze.CALIBRATE_MS / FREEZE_SAMPLE_MS)) :
        this.phase === "countdown" ? 1 : null;
      FreezeGauge.draw(ctx, left, h * .47, cardW, this.tracked[id], color, status, progress, ratio, id);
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
    const value = (id: PlayerId): string => {
      const stillness = this.stillness(id);
      return stillness === null || !this.tracked[id] ? "—" : `${Math.round(stillness * 100)}%`;
    };
    return this.solo ? { phase: this.phase, p1tell: value("p1") } :
      { phase: this.phase, p1tell: value("p1"), p2tell: value("p2") };
  }

  destroy(): void {}
}
