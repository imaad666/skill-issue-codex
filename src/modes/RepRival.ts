import { ExerciseId, PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import { Mode, ModeContext, ModeResult } from "./Mode";

export type { ExerciseId };

export class ExerciseMenu {
  static readonly ALL: Array<{ id: ExerciseId; label: string }> = [
    { id: "squat", label: "Squats" },
    { id: "jumping_jack", label: "Jumping Jacks" },
    { id: "high_knees", label: "High Knees" },
    { id: "air_punch", label: "Air Punches" },
    { id: "lunge", label: "Lunges" },
  ];
}

type Joint = readonly [number, number];
type Figure = readonly [Joint, Joint, Joint, Joint, Joint, Joint, Joint, Joint, Joint, Joint];

class ExerciseDemo {
  private static readonly STAND: Figure = [
    [0, 0], [0, 16], [0, 40], [-15, 26], [15, 26], [-21, 45], [21, 45],
    [-9, 57], [9, 57], [0, 73],
  ];
  private static readonly GUARD: Figure = [
    [0, 0], [0, 16], [0, 40], [-15, 28], [15, 28], [-9, 8], [9, 8],
    [-9, 57], [9, 57], [0, 73],
  ];
  private static readonly POSES: Record<ExerciseId, { ready: Figure; active: Figure; alternate?: Figure; cue: string }> = {
    squat: {
      ready: ExerciseDemo.STAND,
      active: [[-9, 19], [-8, 32], [7, 56], [-21, 37], [5, 37], [-30, 31], [-8, 31], [-14, 60], [14, 60], [0, 73]],
      cue: "Hips down · stand all the way up",
    },
    jumping_jack: {
      ready: ExerciseDemo.STAND,
      active: [[0, -3], [0, 13], [0, 36], [-16, 0], [16, 0], [-8, -15], [8, -15], [-18, 53], [18, 53], [12, 73]],
      cue: "Feet out + hands overhead · close",
    },
    high_knees: {
      ready: ExerciseDemo.STAND,
      active: [[0, -1], [0, 15], [0, 39], [-14, 26], [17, 27], [-10, 13], [22, 38], [-23, 37], [9, 57], [0, 73]],
      alternate: [[0, -1], [0, 15], [0, 39], [-17, 27], [14, 26], [-22, 38], [10, 13], [-9, 57], [23, 37], [0, 73]],
      cue: "Lift one knee to hip height · switch",
    },
    air_punch: {
      ready: ExerciseDemo.GUARD,
      active: [[-2, 0], [-2, 16], [0, 40], [-21, 16], [14, 29], [-34, 15], [9, 8], [-9, 56], [10, 57], [0, 73]],
      alternate: [[2, 0], [2, 16], [0, 40], [-14, 29], [21, 16], [-9, 8], [34, 15], [-10, 57], [9, 56], [0, 73]],
      cue: "One quick extension · pull back to guard",
    },
    lunge: {
      ready: ExerciseDemo.STAND,
      active: [[4, 13], [4, 28], [2, 49], [-9, 39], [16, 41], [-14, 50], [20, 49], [-16, 64], [24, 52], [15, 73]],
      alternate: [[-4, 13], [-4, 28], [-2, 49], [-16, 41], [9, 39], [-20, 49], [14, 50], [-24, 52], [16, 64], [-15, 73]],
      cue: "Step long · bend both knees · step in",
    },
  };

  static draw(ctx: CanvasRenderingContext2D, id: ExerciseId, x: number, y: number, w: number): void {
    const now = performance.now() / 1250;
    const demo = ExerciseDemo.POSES[id];
    const moving = !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const active = moving && demo.alternate && Math.floor(now) % 2 ? demo.alternate : demo.active;
    const phase = moving ? (1 - Math.cos(now * 2 * Math.PI)) / 2 : 1;
    const p = demo.ready.map(([jx, jy], i): Joint => [
      jx + (active[i][0] - jx) * phase,
      jy + (active[i][1] - jy) * phase,
    ]);
    const bottom = p[9][1];
    const leftFoot: Joint = [p[7][0] - (id === "lunge" ? 11 * phase : 0), bottom];
    const rightFoot: Joint = [p[8][0] + (id === "lunge" ? 8 * phase : p[9][0]), bottom];
    const kneeLift = id === "high_knees" ? 18 * phase : 0;
    const arm = (i: number): Joint => [p[i][0], p[i][1]];
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(15,15,14,0.87)";
    ctx.fillRect(-w / 2, -42, w, 124);
    ctx.strokeStyle = "#f4f4f0";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(p[0][0], p[0][1] * 0.86 - 19, 5, 0, 2 * Math.PI);
    const line = (...points: Joint[]) => {
      points.forEach(([px, py], i) => {
        if (!i) ctx.moveTo(px, py * 0.86 - 20);
        else ctx.lineTo(px, py * 0.86 - 20);
      });
    };
    line(p[0], p[1], p[2]);
    line(arm(5), arm(3), p[1], arm(4), arm(6));
    line([leftFoot[0], leftFoot[1] - (active === demo.alternate ? 0 : kneeLift)], p[7], p[2], p[8],
      [rightFoot[0], rightFoot[1] - (active === demo.alternate ? kneeLift : 0)]);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#c8ff00";
    ctx.font = CanvasFonts.label(10);
    ctx.fillText("MOVE DEMO", 0, -28, w - 10);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(12);
    ctx.fillText(demo.cue, 0, 68, w - 14);
    ctx.restore();
  }
}

/** Head-to-head race; only completed cycles of the selected exercise score. */
export class RepRival implements Mode {
  readonly id = "reps" as const;
  readonly name = "Reps";
  readonly blurb = "Rep race. Loser picks the next move — and wears it as a handicap.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private exercise: ExerciseId = "squat";
  private readonly targetReps = 10;
  private reps: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private pulseAt: Record<PlayerId, number> = { p1: -Infinity, p2: -Infinity };
  private roundStartsAt = -Infinity;
  private lastFrame = -Infinity;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private awaitingPick: PlayerId | null = null;
  private message = "FIRST TO 10";

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.beginRound(`GO — ${this.label()}`);
    this.roundStartsAt = -Infinity;
    this.lastFrame = -Infinity;
  }

  private beginRound(message: string): void {
    this.reps = { p1: 0, p2: 0 };
    this.pulseAt = { p1: -Infinity, p2: -Infinity };
    this.roundStartsAt = this.lastFrame;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
    this.awaitingPick = null;
    this.message = message;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  setExercise(id: ExerciseId): void {
    if (this.exercise !== id) this.roundStartsAt = this.lastFrame;
    this.exercise = id;
    this.message = `NEXT UP: ${this.label()}`;
  }

  getAwaitingPick(): PlayerId | null {
    return this.awaitingPick;
  }

  getPickOptions(): typeof ExerciseMenu.ALL {
    return ExerciseMenu.ALL;
  }

  chooseNext(exercise: ExerciseId): void {
    if (!this.awaitingPick) return;
    this.exercise = exercise;
    this.beginRound(`HANDICAP ROUND — ${this.label()}`);
  }

  private label(): string {
    return ExerciseMenu.ALL.find((e) => e.id === this.exercise)?.label ?? this.exercise;
  }

  private goal(player: PlayerId): number {
    return this.rules.target === player
      ? Math.ceil(this.targetReps / Math.max(0.35, this.rules.repRangeScale))
      : this.targetReps;
  }

  private credit(player: PlayerId): void {
    if (this.finished) return;
    this.reps[player] += 1;
    this.pulseAt[player] = performance.now();
    this.notable.push(`${player} ${this.exercise}`);
    if (this.reps[player] >= this.goal(player)) this.finish(player);
  }

  private finish(winner: PlayerId): void {
    this.finished = true;
    const loser: PlayerId = winner === "p1" ? "p2" : "p1";
    this.awaitingPick = loser;
    this.message = `${loser.toUpperCase()} PICKS NEXT EXERCISE`;
    this.result = {
      winner, scores: { ...this.reps }, notable: this.notable.slice(-6), sweat: Math.round(this.sweat),
    };
  }

  update(_dtMs: number, features: PlayerFeatures[], events: PoseEvent[], poses: FramePoses | null): void {
    const ts = poses?.timestampMs ?? events[0]?.timestampMs;
    if (ts === undefined || ts <= this.lastFrame) return;
    this.lastFrame = ts;
    if (this.finished) return;
    this.sweat += features.reduce((s, f) => s + f.energy, 0);
    for (const event of events) {
      if (event.type !== "rep" || event.meta?.exercise !== this.exercise) continue;
      const start = event.meta.startedAt;
      if (typeof start === "number" && start <= this.roundStartsAt) continue;
      this.credit(event.player);
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const transform = ctx.getTransform();
    const w = ctx.canvas.width / (Math.hypot(transform.a, transform.b) || 1);
    const h = ctx.canvas.height / (Math.hypot(transform.c, transform.d) || 1);
    ctx.save();
    ctx.fillStyle = "rgba(15,15,14,0.86)";
    ctx.fillRect(0, 0, w, 66);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(20);
    ctx.fillText(`REPS — ${this.label().toUpperCase()}`, 16, 28, w - 32);
    ctx.font = CanvasFonts.hud(13);
    ctx.fillStyle = "#d1d1c8";
    ctx.fillText(this.message, 16, 50, w - 32);

    const y = Math.max(122, h * 0.51);
    ExerciseDemo.draw(ctx, this.exercise, w * 0.5, y, Math.min(244, w * 0.46));
    this.drawScore(ctx, "p1", w * 0.135, y, "#ff5a00", w);
    this.drawScore(ctx, "p2", w * 0.865, y, "#c8ff00", w);
    ctx.restore();
  }

  private drawScore(ctx: CanvasRenderingContext2D, player: PlayerId, x: number, y: number, color: string, w: number): void {
    const pulse = Math.max(0, 1 - (performance.now() - this.pulseAt[player]) / 440);
    const motion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : pulse;
    const width = Math.min(104, w * 0.22);
    ctx.fillStyle = "rgba(15,15,14,0.84)";
    ctx.fillRect(x - width / 2, y - 34, width, 83);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.25 + 0.75 * pulse;
    ctx.fillRect(x - width / 2, y - 34, width, 2);
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.font = CanvasFonts.title(36 + 8 * motion);
    ctx.fillText(String(this.reps[player]), x, y + 13, width - 8);
    ctx.font = CanvasFonts.label(12);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`${player.toUpperCase()} · ${this.goal(player)} TO WIN`, x, y + 35, width - 8);
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return this.result ?? { winner: "draw", scores: { ...this.reps }, notable: [], sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    return { exercise: this.label(), p1reps: this.reps.p1, p2reps: this.reps.p2, message: this.message };
  }

  destroy(): void {}
}
