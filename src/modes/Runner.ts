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
  | { player: "runner"; action: "left" | "right" | "jump" }
  | { player: "saboteur"; action: "aim"; lane: Lane }
  | { player: "saboteur"; action: "fire" };

interface Obstacle {
  lane: number;
  x: number;
}

export class Runner implements Mode {
  readonly id = "runner" as const;
  readonly name = "Runner";
  readonly blurb = "P1 runs and dodges; P2 punches to place obstacles. 60s round.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private stage: StageId = "Stage1";
  private lane = 1;
  private laneTarget = 1;
  private jumpUntil = 0;
  private runnerX = 0;
  private items = 0;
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
    this.stage = "Stage1";
    this.lane = 1;
    this.laneTarget = 1;
    this.runnerX = 0;
    this.items = 0;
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
        if (ev.action === "right") this.laneTarget = 2;
        if (ev.action === "jump") this.jumpUntil = performance.now() + 550;
      } else if (ev.player === "saboteur") {
        if (ev.action === "aim") {
          /* lane chosen on fire */
          void ev.lane;
        }
        if (ev.action === "fire") {
          const aim = inputs.find(
            (i): i is Extract<RunnerInputEvent, { action: "aim" }> =>
              i.player === "saboteur" && i.action === "aim",
          );
          const lane = aim?.lane ?? 1;
          this.obstacles.push({ lane, x: this.runnerX + 400 });
          this.saboteurHits += 1;
        }
      }
    }
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    const speed = 180 * this.stageSpeed();

    if (this.elapsed > 20000 && this.stage === "Stage1") this.stage = "Stage2";
    if (this.elapsed > 40000 && this.stage === "Stage2") this.stage = "Stage3";

    const inputs: RunnerInputEvent[] = [];
    const p1 = features.find((f) => f.player === "p1");
    if (p1) {
      if (p1.lean < -0.12) inputs.push({ player: "runner", action: "left" });
      else if (p1.lean > 0.12) inputs.push({ player: "runner", action: "right" });
      if (p1.jumpSignal > 0.3) inputs.push({ player: "runner", action: "jump" });
    }
    for (const e of events) {
      if (e.player === "p2" && e.type === "punch" && e.timestampMs - this.lastPunchMs > 400) {
        this.lastPunchMs = e.timestampMs;
        const p2 = features.find((f) => f.player === "p2");
        const lane = (p2 && p2.lean < -0.1 ? 0 : p2 && p2.lean > 0.1 ? 2 : 1) as Lane;
        inputs.push({ player: "saboteur", action: "aim", lane });
        inputs.push({ player: "saboteur", action: "fire" });
      }
    }
    this.applyInputs(inputs);
    this.lane += (this.laneTarget - this.lane) * Math.min(1, dtMs / 120);

    this.runnerX += (speed * dtMs) / 1000;
    if (Math.random() < 0.002 * this.stageSpeed()) {
      this.items += 1;
      this.notable.push("item");
    }

    this.obstacles = this.obstacles.filter((o) => o.x > this.runnerX - 200);
    for (const o of this.obstacles) {
      o.x -= (speed * dtMs) / 1000;
      if (Math.abs(o.x - this.runnerX) < 35 && Math.abs(o.lane - Math.round(this.lane)) < 0.6) {
        const jumping = performance.now() < this.jumpUntil;
        if (!jumping) {
          this.runnerX *= 0.92;
          this.notable.push("runner hit");
        }
      }
    }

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

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 56);
    ctx.font = CanvasFonts.hud(14);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`${this.stage}  RUN ${Math.round(this.runnerX / 10)}  ITEMS ${this.items}`, 16, 22);
    ctx.fillText(`SABOTEUR HITS ${this.saboteurHits}`, 16, 42);

    const laneY = [h * 0.55, h * 0.68, h * 0.81];
    const rx = w * 0.25;
    const ry = laneY[Math.round(this.lane)] ?? laneY[1]!;
    const jumping = performance.now() < this.jumpUntil;
    ctx.fillStyle = "#ff5a00";
    ctx.fillRect(rx, ry - (jumping ? 30 : 0), 36, 36);

    for (const o of this.obstacles) {
      const ox = w * 0.25 + (o.x - this.runnerX) * 0.15;
      if (ox < 0 || ox > w) continue;
      ctx.fillStyle = "#f44";
      ctx.fillRect(ox, laneY[o.lane]! - 10, 30, 30);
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
    return { stage: this.stage, distance: Math.round(this.runnerX / 10), items: this.items, hits: this.saboteurHits };
  }

  destroy(): void {}
}