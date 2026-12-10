import type { PlayerFeatures } from "../pose/Features";
import type { FramePoses } from "../pose/types";
import type { PoseEvent } from "../pose/EventLayer";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";
import { DanceGuide, DanceStage, type DanceRoutine } from "./DanceGuide";
import { DanceScorer } from "./DanceScorer";

export class JustDance implements Mode {
  readonly id = "just-dance" as const;
  readonly name = "JUST DANCE";
  readonly blurb = "Follow the 3D dancer through an original recorded routine.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private static readonly PLAYERS = ["p1", "p2"] as const;
  private width = 640;
  private height = 360;
  private solo = false;
  private elapsed = 0;
  private length = 30_000;
  private sweat = 0;
  private scorer?: DanceScorer;
  private routine?: DanceRoutine;
  private stage?: DanceStage;
  private loadingId = 0;
  private error = false;
  private preview = false;

  constructor(private readonly loadGuide = DanceGuide.load.bind(DanceGuide),
    private readonly makeStage = (model: NonNullable<DanceRoutine["model"]>) => new DanceStage(model)) {}

  setup(ctx: ModeContext): void {
    this.width = ctx.width;
    this.height = ctx.height;
    this.solo = ctx.solo ?? false;
    this.elapsed = this.sweat = 0;
    this.preview = false;
    void this.selectRoutine(ctx.danceRoutine ?? 1);
  }

  // Routine timing and scoring stay fixed so scores are comparable across rounds.
  applyRules(_rules: ModeContext["rules"]): void {}

  selectRoutine(index: number): Promise<void> {
    this.stage?.dispose();
    this.stage = undefined;
    this.scorer = undefined;
    this.routine = undefined;
    this.error = false;
    this.elapsed = 0;
    this.length = DanceGuide.LENGTHS[index]!;
    const load = ++this.loadingId;
    return this.loadGuide(index).then((routine) => {
      if (load !== this.loadingId) return;
      if (routine.model) this.stage = this.makeStage(routine.model);
      this.scorer = new DanceScorer(routine, this.solo);
      this.routine = routine;
      this.length = routine.end - routine.start;
    }).catch(() => {
      if (load === this.loadingId) this.error = true;
    });
  }

  previewAt(elapsed: number): void {
    this.preview = true;
    this.elapsed = elapsed % this.length;
  }

  get guideState(): "loading" | "ready" | "error" {
    return this.error ? "error" : this.routine ? "ready" : "loading";
  }

  update(dtMs: number, features: PlayerFeatures[], _events?: PoseEvent[], _poses?: FramePoses | null, sampleAgeMs?: number): void {
    if (this.isFinished() || !this.routine || !this.scorer) return;
    const step = Math.min(dtMs, this.length - this.elapsed);
    this.elapsed += step;
    const now = this.routine.start + this.elapsed;
    if (sampleAgeMs !== undefined && sampleAgeMs <= this.elapsed) {
      this.scorer.observe(now - sampleAgeMs, features);
      this.sweat += features.reduce((sum, f) => sum + (!this.solo || f.player === "p1" ? f.energy : 0), 0);
    }
    this.scorer.advance(now, this.elapsed >= this.length);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width, h = this.height;
    ctx.save();
    ctx.fillStyle = "#0a1724";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.fillStyle = "#d4faff";
    ctx.font = CanvasFonts.hud(17);
    const track = this.routine?.tracks[0];
    if (!track || !this.routine) {
      ctx.fillText(this.error ? "3D guide unavailable. Try again with WebGL enabled." : "Loading dance guide…", w / 2, h / 2);
      ctx.restore();
      return;
    }
    const pose = DanceGuide.sample(track, this.routine.start + this.elapsed);
    const imageH = h - 67;
    const imageW = imageH * 1.6;
    if (pose) this.stage?.paint(ctx, pose, track.calibration, (w - imageW) / 2, 8, imageW, imageH);
    const active = this.solo ? JustDance.PLAYERS.slice(0, 1) : JustDance.PLAYERS;
    for (const [i, id] of (this.preview ? [] : active).entries()) {
      const cell = w / active.length, center = cell * (i + .5);
      const result = this.scorer!.result(id);
      const bar = Math.min(cell - 40, 280);
      ctx.fillStyle = "#294653";
      ctx.fillRect(center - bar / 2, h - 31, bar, 7);
      const tint = i === 0 ? "#ffad85" : "#c4ff85";
      ctx.fillStyle = tint;
      ctx.fillRect(center - bar / 2, h - 31, bar * result.quality, 7);
      ctx.fillText(`${id.toUpperCase()}  ${Math.round(result.quality * 100)}%  ·  ${result.score.toLocaleString()} PTS`, center, h - 8);
      if (result.judgment) {
        ctx.fillStyle = result.judgment === "Miss" || result.judgment === "Tracking lost" ? "#ff9eab" : tint;
        ctx.fillText(`${result.judgment.toUpperCase()}${result.combo > 1 ? `  ×${result.combo}` : ""}`, center, h - 43);
      }
    }
    ctx.fillStyle = "#b3ff78";
    ctx.fillRect(0, 0, w * (this.elapsed / this.length), 4);
    ctx.restore();
  }

  isFinished(): boolean { return this.elapsed >= this.length || this.error; }

  getResult(): ModeResult {
    const p1 = this.scorer?.result("p1").score ?? 0;
    const p2 = this.scorer?.result("p2").score ?? 0;
    return {
      winner: p1 === p2 ? "draw" : p1 > p2 ? "p1" : "p2",
      scores: { p1, p2 },
      notable: this.error ? ["Dance guide failed to load"] : [], sweat: Math.round(this.sweat),
    };
  }

  getHud(): Record<string, string | number> {
    const { p1, p2 } = this.getResult().scores;
    return { p1, ...(this.solo ? {} : { p2 }), remaining: Math.max(0, this.length - this.elapsed) };
  }

  destroy(): void {
    this.loadingId++;
    this.stage?.dispose();
    this.stage = undefined;
  }
}
