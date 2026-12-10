import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

type StageId = "Stage1" | "Stage2" | "Stage3";
type Lane = 0 | 1 | 2;

/**
 * Unified input contract: vision and keys both produce these.
 * Game code only reads them.
 */
export type RunnerInputEvent =
  | { player: "runner"; action: "left" | "center" | "right" | "jump" }
  | { player: "saboteur"; action: "aim"; lane: Lane }
  | { player: "saboteur"; action: "fire" };

interface Obstacle {
  lane: Lane;
  x: number;
  warningUntil: number;
}

export class Runner implements Mode {
  readonly id = "runner" as const;
  readonly name = "Runner";
  readonly blurb = "P1 runs and dodges; P2 punches to place obstacles. 60s round.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private stage: StageId = "Stage1";
  private width = 0;
  private height = 0;
  private lane = 1;
  private laneTarget = 1;
  private aimLane: Lane = 1;
  private aimMarker = 1;
  private tracked = { p1: false, p2: false };
  private jumpUntil = 0;
  private lastJumpMs = -Infinity;
  private hitUntil = 0;
  private runnerX = 0;
  private items = 0;
  private nextItem = 360;
  private casts = 0;
  private saboteurHits = 0;
  private obstacles: Obstacle[] = [];
  private elapsed = 0;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private readonly durationMs = 60000;
  private lastPunchMs = 0;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.width = ctx.width;
    this.height = ctx.height;
    this.stage = "Stage1";
    this.lane = 1;
    this.laneTarget = 1;
    this.aimLane = 1;
    this.aimMarker = 1;
    this.tracked = { p1: false, p2: false };
    this.jumpUntil = 0;
    this.lastJumpMs = -Infinity;
    this.lastPunchMs = -Infinity;
    this.hitUntil = 0;
    this.runnerX = 0;
    this.items = 0;
    this.nextItem = 360;
    this.casts = 0;
    this.saboteurHits = 0;
    this.obstacles = [];
    this.elapsed = 0;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private stageSpeed(): number {
    if (this.stage === "Stage2") return 1.15;
    if (this.stage === "Stage3") return 1.3;
    return 1;
  }

  private applyInputs(inputs: RunnerInputEvent[]): void {
    for (const ev of inputs) {
      if (ev.player === "runner") {
        if (ev.action === "left") this.laneTarget = 0;
        if (ev.action === "center") this.laneTarget = 1;
        if (ev.action === "right") this.laneTarget = 2;
        if (ev.action === "jump" && this.elapsed >= this.jumpUntil) this.jumpUntil = this.elapsed + 550;
      } else if (ev.action === "aim") {
        this.aimLane = ev.lane;
      } else {
        // Lock the warning to the cast lane; subsequent aim moves don't steer it.
        this.obstacles.push({ lane: this.aimLane, x: this.runnerX + 260, warningUntil: this.elapsed + 650 });
        this.casts++;
      }
    }
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    if (this.elapsed > 20000 && this.stage === "Stage1") this.stage = "Stage2";
    if (this.elapsed > 40000 && this.stage === "Stage2") this.stage = "Stage3";
    const speed = 180 * this.stageSpeed();

    const inputs: RunnerInputEvent[] = [];
    const p1 = features.find((f) => f.player === "p1" && f.limbDirections[8]);
    const p2 = features.find((f) => f.player === "p2" && f.limbDirections[8]);
    this.tracked = { p1: !!p1, p2: !!p2 };
    // Pose coordinates are unmirrored; the player sees a mirrored camera.
    if (p1) {
      inputs.push({ player: "runner", action: p1.lean > 0.12 ? "left" : p1.lean < -0.12 ? "right" : "center" });
    }
    if (p2) inputs.push({ player: "saboteur", action: "aim", lane: p2.lean > 0.1 ? 0 : p2.lean < -0.1 ? 2 : 1 });
    for (const e of events) {
      if (p1 && e.player === "p1" && e.type === "jump" && e.timestampMs > this.lastJumpMs) {
        this.lastJumpMs = e.timestampMs;
        inputs.push({ player: "runner", action: "jump" });
      }
      if (p2 && e.player === "p2" && e.type === "punch" && this.elapsed - this.lastPunchMs >= 1150) {
        this.lastPunchMs = this.elapsed;
        inputs.push({ player: "saboteur", action: "fire" });
      }
    }
    this.applyInputs(inputs);
    this.lane += (this.laneTarget - this.lane) * Math.min(1, dtMs / 120);
    this.aimMarker += (this.aimLane - this.aimMarker) * Math.min(1, dtMs / 180);

    const advance = p1 ? (speed * dtMs) / 1000 : 0;
    this.runnerX += advance;
    if (this.runnerX >= this.nextItem) {
      if (Math.round(this.lane) === this.itemLane()) {
        this.items++;
        this.notable.push("item");
      }
      this.nextItem += 360;
    }

    this.obstacles = this.obstacles.filter((o) => {
      if (this.elapsed < o.warningUntil) {
        o.x += advance;
        return true;
      }
      if (o.x <= this.runnerX) {
        if (p1 && o.lane === Math.round(this.lane) && this.elapsed >= this.jumpUntil) {
          this.saboteurHits++;
          this.hitUntil = this.elapsed + 450;
          this.notable.push("runner hit");
        }
        return false;
      }
      return true;
    });

    if (this.elapsed >= this.durationMs) {
      this.finished = true;
      const runScore = Math.round(this.runnerX / 10 + this.items * 50);
      this.result = {
        winner: runScore > this.saboteurHits * 30 ? "p1" : "p2",
        scores: { p1: runScore, p2: this.saboteurHits },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  private itemLane(): number {
    return Math.floor(this.nextItem / 360) % 3;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.fillStyle = "#14151c";
    ctx.fillRect(0, 0, w, h);
    ctx.font = CanvasFonts.title(21);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`STAGE ${this.stage.slice(-1)}  ·  ${Math.max(0, Math.ceil((this.durationMs - this.elapsed) / 1000))}s`, w / 2, 31);

    ctx.font = CanvasFonts.label(18);
    ctx.fillStyle = "#ff9866";
    ctx.fillText(this.tracked.p1 ? "P1 RUNNER  ·  ← LEAN →  /  ↑ JUMP" : "P1 RUNNER  ·  STEP INTO FRAME", w * 0.25, 61, w * 0.48);
    ctx.fillStyle = "#d1fa62";
    ctx.fillText(this.tracked.p2 ? "P2 SABOTEUR  ·  ← AIM →  /  PUNCH TO FIRE" : "P2 SABOTEUR  ·  STEP INTO FRAME", w * 0.75, 61, w * 0.48);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`${Math.round(this.runnerX / 10)} DISTANCE  ·  ${this.items} ITEMS`, w * 0.25, 84);
    const cooldown = Math.max(0, this.lastPunchMs + 1150 - this.elapsed);
    ctx.fillText(`${this.casts} CASTS · ${this.saboteurHits} HITS · ${cooldown ? "RECHARGING" : "READY"}`, w * 0.75, 84, w * 0.49);

    const laneY = [h * 0.45, h * 0.64, h * 0.83];
    const rx = w * 0.29;
    const ry = laneY[0]! + (laneY[1]! - laneY[0]!) * this.lane;
    const jump = this.elapsed < this.jumpUntil ? Math.sin(Math.PI * (this.jumpUntil - this.elapsed) / 550) * 26 : 0;
    ctx.textAlign = "left";
    for (const [index, y] of laneY.entries()) {
      ctx.fillStyle = "#272a36";
      ctx.fillRect(12, y - 22, w - 24, 44);
      if (this.tracked.p2 && index === this.aimLane) {
        ctx.fillStyle = "rgba(209, 250, 98, .18)";
        ctx.fillRect(w * .54, y - 22, w * .46 - 12, 44);
      }
      ctx.fillStyle = index === this.laneTarget ? "#ff9866" : "#c1c3d0";
      ctx.fillText(["← LEFT", "• CENTER", "RIGHT →"][index]!, 22, y + 6, w * 0.2);
      if (this.tracked.p2 && index === this.aimLane) {
        ctx.fillStyle = "#d1fa62";
        ctx.textAlign = "right";
        ctx.fillText("⊕ P2 AIM", w - 22, y + 6);
        ctx.textAlign = "left";
      }
    }
    if (this.tracked.p2) {
      ctx.fillStyle = "#d1fa62";
      ctx.fillRect(w - 34, laneY[0]! + (laneY[1]! - laneY[0]!) * this.aimMarker - 3, 12, 6);
    }
    ctx.fillStyle = this.elapsed < this.hitUntil ? "#f46d83" : "#ff9866";
    ctx.fillRect(rx - 18, ry - 16 - jump, 36, 32);

    const itemX = rx + (this.nextItem - this.runnerX) * (w * 0.52 / 400);
    if (itemX < w - 16) {
      ctx.fillStyle = "#ffe176";
      ctx.fillRect(itemX - 7, laneY[this.itemLane()]! - 7, 14, 14);
    }
    for (const o of this.obstacles) {
      const ox = rx + (o.x - this.runnerX) * (w * 0.52 / 400);
      if (ox < 0 || ox > w) continue;
      ctx.fillStyle = "#f46d83";
      ctx.beginPath();
      ctx.moveTo(ox, laneY[o.lane]! - 16);
      ctx.lineTo(ox + 16, laneY[o.lane]!);
      ctx.lineTo(ox, laneY[o.lane]! + 16);
      ctx.lineTo(ox - 16, laneY[o.lane]!);
      ctx.closePath();
      if (this.elapsed < o.warningUntil) {
        ctx.strokeStyle = "#ffafad";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillText("INCOMING", ox + 22, laneY[o.lane]! + 6, w - ox - 26);
      } else ctx.fill();
    }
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
    return { stage: this.stage, distance: Math.round(this.runnerX / 10), items: this.items, casts: this.casts, hits: this.saboteurHits };
  }

  destroy(): void {}
}
