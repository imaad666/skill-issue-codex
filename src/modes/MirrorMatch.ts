import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId } from "../pose/types";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";
import { DanceGuide, DanceStage, type DanceRoutine } from "./DanceGuide";

export class MirrorMatch implements Mode {
  readonly id = "mirror" as const;
  readonly name = "just DANNCEE";
  readonly blurb = "Follow the 3D dancer through an original recorded routine.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private static readonly PLAYERS = ["p1", "p2"] as const;
  private width = 640;
  private height = 360;
  private solo = false;
  private elapsed = 0;
  private length = 30_000;
  private score = 0;
  private sweat = 0;
  private quality = [0, 0];
  private routine?: DanceRoutine;
  private stage?: DanceStage;
  private loadingId = 0;
  private error = false;
  private preview = false;
  private threshold: Record<PlayerId, number> = { p1: .6, p2: .6 };

  constructor(private readonly loadGuide = DanceGuide.load.bind(DanceGuide)) {}

  setup(ctx: ModeContext): void {
    this.width = ctx.width;
    this.height = ctx.height;
    this.solo = ctx.solo ?? false;
    this.elapsed = this.score = this.sweat = 0;
    this.preview = false;
    this.applyRules(ctx.rules);
    this.selectRoutine(ctx.danceRoutine ?? 1);
  }

  applyRules(rules: ModeContext["rules"]): void {
    this.threshold = { p1: rules.target === "p1" ? .65 : .6, p2: rules.target === "p2" ? .65 : .6 };
  }

  selectRoutine(index: number): Promise<void> {
    this.stage?.dispose();
    this.stage = undefined;
    this.routine = undefined;
    this.error = false;
    this.elapsed = 0;
    this.length = DanceGuide.LENGTHS[index]!;
    const load = ++this.loadingId;
    return this.loadGuide(index, this.solo).then((routine) => {
      if (load !== this.loadingId) return;
      this.routine = routine;
      this.length = routine.end - routine.start;
      if (routine.model) {
        try { this.stage = new DanceStage(routine.model); }
        catch { /* Use the exact recorded joints when WebGL is unavailable. */ }
      }
    }, () => {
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

  update(dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished() || !this.routine) return;
    const step = Math.min(dtMs, this.length - this.elapsed);
    this.elapsed += step;
    const players = (this.solo ? MirrorMatch.PLAYERS.slice(0, 1) : MirrorMatch.PLAYERS);
    this.quality = players.map((id, i) => {
      const f = features.find((sample) => sample.player === id);
      const track = this.routine?.tracks[i];
      if (!f || !track) return 0;
      this.sweat += f.energy * step / 16.67;
      const pose = DanceGuide.sample(track, this.routine!.start + this.elapsed);
      return pose ? DanceGuide.match(pose, track.calibration.inputWidth / track.calibration.inputHeight, f) : 0;
    });
    if (players.every((id, i) => this.quality[i]! >= this.threshold[id])) {
      this.score += Math.min(...this.quality) * step / 10;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width, h = this.height;
    ctx.save();
    ctx.fillStyle = "#0a1724";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.fillStyle = "#d4faff";
    ctx.font = CanvasFonts.hud(17);
    ctx.fillText(this.routine ? (this.preview ? "FOLLOW THE DANCER" : `${Math.floor(this.score)} PTS`) :
      this.error ? "Could not load the routine" : "Loading dance guide…", w / 2, 25);
    const count = this.solo ? 1 : 2;
    for (const [i, track] of (this.routine?.tracks ?? []).entries()) {
      const cell = w / count, center = cell * (i + .5);
      const pose = DanceGuide.sample(track, this.routine!.start + this.elapsed);
      ctx.fillStyle = "#142b3a";
      ctx.fillRect(center - cell / 2 + 10, 37, cell - 20, h - 85);
      if (pose) {
        const imageW = (h - 85) * 1.6;
        if (this.stage) this.stage.paint(ctx, pose, track.calibration, center - imageW / 2, 36, imageW, h - 85);
        else this.drawRecordedFigure(ctx, pose, center, h, track.calibration.inputWidth / track.calibration.inputHeight);
      }
      const bar = Math.min(cell - 40, 286);
      ctx.fillStyle = "#294653";
      ctx.fillRect(center - bar / 2, h - 31, bar, 7);
      ctx.fillStyle = "#82efff";
      ctx.fillRect(center - bar / 2, h - 31, bar * (this.preview ? 1 : this.quality[i] ?? 0), 7);
      ctx.fillText(this.preview ? `P${i + 1} GUIDE` : `P${i + 1}  ${Math.round((this.quality[i] ?? 0) * 100)}%`, center, h - 8);
    }
    ctx.fillStyle = "#b3ff78";
    ctx.fillRect(0, 0, w * (this.elapsed / this.length), 4);
    ctx.restore();
  }

  private drawRecordedFigure(ctx: CanvasRenderingContext2D, p: NonNullable<ReturnType<typeof DanceGuide.sample>>,
    center: number, h: number, aspect: number): void {
    const hip = DanceGuide.mid(p, 23, 24), shoulder = DanceGuide.mid(p, 11, 12);
    const scale = 66 / Math.max(.025, Math.hypot((hip.x - shoulder.x) * aspect, hip.y - shoulder.y));
    const px = (id: number) => center - (p[id]!.x - hip.x) * scale * aspect;
    const py = (id: number) => h * .49 + (p[id]!.y - hip.y) * scale;
    ctx.strokeStyle = "#84ecfa";
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const [a, b] of [...DanceGuide.PARTS, [11, 23], [12, 24]] as const) {
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
    }
    ctx.stroke();
    ctx.fillStyle = "#84ecfa";
    ctx.beginPath();
    ctx.arc(px(0), py(0), 13, 0, Math.PI * 2);
    ctx.fill();
  }

  isFinished(): boolean { return this.elapsed >= this.length || this.error; }

  getResult(): ModeResult {
    return {
      winner: this.solo ? (this.isFinished() && this.score > 0 ? "p1" : "draw") : this.error ? "draw" : "coop",
      scores: { p1: Math.floor(this.score), p2: this.solo ? 0 : Math.floor(this.score) },
      notable: this.error ? ["Dance guide failed to load"] : [], sweat: Math.round(this.sweat),
    };
  }

  getHud(): Record<string, string | number> {
    return { score: Math.floor(this.score), remaining: Math.max(0, this.length - this.elapsed) };
  }

  destroy(): void {
    this.loadingId++;
    this.stage?.dispose();
    this.stage = undefined;
  }
}
