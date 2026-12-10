import { ExerciseId, PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { ArtPoint, ArtPose, DuelMotionArt } from "./DuelMotionArt";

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

export class ExerciseDemo {
  private static readonly STAND: ArtPose = {
    head: [0, -117], neck: [0, -98], waist: [0, -54],
    arms: [[[13, -96], [19, -71], [21, -49]], [[-13, -96], [-19, -71], [-21, -49]]],
    legs: [[[8, -55], [10, -27], [12, -4]], [[-8, -55], [-10, -27], [-12, -4]]],
  };
  private static readonly GUARD: ArtPose = {
    ...ExerciseDemo.STAND, head: [4, -108], neck: [0, -89], waist: [-4, -50],
    arms: [[[12, -88], [19, -69], [15, -102]], [[-13, -89], [-19, -68], [-9, -98]]],
    legs: [[[5, -50], [19, -28], [26, -4]], [[-13, -50], [-23, -26], [-29, -4]]],
  };
  private static readonly POSES: Record<ExerciseId, { ready: ArtPose; active: ArtPose; mirror?: boolean; trace: ArtPoint[] }> = {
    squat: {
      ready: ExerciseDemo.STAND,
      active: {
        head: [13, -93], neck: [7, -77], waist: [-17, -46],
        arms: [[[16, -75], [35, -68], [56, -74]], [[-4, -77], [21, -66], [43, -70]]],
        legs: [[[-12, -44], [22, -37], [14, -4]], [[-23, -45], [13, -31], [-2, -4]]],
      },
      trace: [[-46, -80], [-46, -49]],
    },
    jumping_jack: {
      ready: ExerciseDemo.STAND,
      active: {
        ...ExerciseDemo.STAND,
        arms: [[[12, -96], [30, -118], [15, -145]], [[-12, -96], [-30, -118], [-15, -145]]],
        legs: [[[8, -55], [23, -30], [41, -4]], [[-8, -55], [-23, -30], [-41, -4]]],
      },
      trace: [[50, -58], [59, -80], [56, -109], [40, -132]],
    },
    high_knees: {
      ready: ExerciseDemo.STAND,
      active: {
        ...ExerciseDemo.STAND, head: [7, -118], neck: [5, -99], waist: [0, -55],
        arms: [[[15, -98], [34, -81], [38, -102]], [[-8, -99], [-22, -79], [-23, -62]]],
        legs: [[[3, -55], [-3, -30], [-2, -4]], [[-7, -55], [27, -58], [29, -29]]],
      },
      mirror: true, trace: [[49, -32], [49, -64]],
    },
    air_punch: {
      ready: ExerciseDemo.GUARD,
      active: {
        ...ExerciseDemo.GUARD, head: [13, -108], neck: [9, -89],
        arms: [[[20, -89], [42, -96], [68, -95]], [[-3, -88], [-8, -69], [10, -101]]],
      },
      mirror: true, trace: [[29, -111], [70, -111]],
    },
    lunge: {
      ready: ExerciseDemo.STAND,
      active: {
        head: [9, -95], neck: [5, -77], waist: [0, -37],
        arms: [[[16, -76], [30, -64], [33, -77]], [[-8, -77], [-18, -57], [-13, -43]]],
        legs: [[[-5, -37], [-27, -12], [-57, -4]], [[8, -37], [45, -33], [45, -4]]],
      },
      mirror: true, trace: [[15, 13], [48, 13]],
    },
  };

  static draw(ctx: CanvasRenderingContext2D, id: ExerciseId, x: number, y: number, w: number, h: number, preview = false): void {
    const time = performance.now() / (id === "air_punch" ? 750 : id === "high_knees" ? 870 : 1560);
    const demo = ExerciseDemo.POSES[id];
    const moving = !preview && !DuelMotionArt.reduced();
    const phase = moving ? ((1 - Math.cos(time * 2 * Math.PI)) / 2) ** (id === "air_punch" ? 2.4 : 0.72) : 1;
    const flip = moving && demo.mirror && Math.floor(time) % 2 ? -1 : 1;
    DuelMotionArt.stage(ctx, x, y, w, h, "#c8ff91");
    const scale = Math.min(w / 274, (h - (preview ? 36 : 66)) / 158);
    ctx.save();
    ctx.translate(x + w / 2, y + h - (preview ? 26 : 51));
    ctx.scale(scale * flip, scale);
    DuelMotionArt.line(ctx, "#576574", 1, [-97, 7], [97, 7]);
    if (preview || (moving && phase > 0.27)) {
      ctx.globalAlpha = 0.20 * phase;
      DuelMotionArt.fighter(ctx, demo.ready, "#f4f4f0", "training");
      ctx.globalAlpha = 1;
    }
    DuelMotionArt.fighter(ctx, DuelMotionArt.mix(demo.ready, demo.active, phase), "#c8ff91", "training");
    ctx.globalAlpha = 0.35 + phase * 0.65;
    DuelMotionArt.line(ctx, "#c8ff91", 2, ...demo.trace);
    const end = demo.trace[demo.trace.length - 1];
    const prev = demo.trace[demo.trace.length - 2];
    const angle = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
    const tip = (a: number): ArtPoint => [end[0] - 7 * Math.cos(angle + a), end[1] - 7 * Math.sin(angle + a)];
    DuelMotionArt.polygon(ctx, "#c8ff91", end, tip(0.61), tip(-0.61));
    if (id === "air_punch" && phase > 0.78) DuelMotionArt.burst(ctx, 84, -94, 19, 1 - phase, "#ffb754");
    ctx.restore();
    if (preview) return;
    const label = ExerciseMenu.ALL.find((move) => move.id === id)?.label ?? id;
    DuelMotionArt.label(ctx, label.toUpperCase(), x + w / 2, y + h - 15, "#c8ff91");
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
  private solo = false;
  private soloElapsed = 0;
  private soloIndex = 0;
  private soloSetReps = 0;
  static readonly SET_MS = 15000;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.solo = ctx.solo ?? false;
    this.soloElapsed = 0;
    this.soloIndex = 0;
    this.soloSetReps = 0;
    this.exercise = ExerciseMenu.ALL[0].id;
    this.beginRound(this.solo ? `SET 1/${ExerciseMenu.ALL.length}` : `GO — ${this.label()}`);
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
    if (this.solo) return;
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
    if (this.solo) this.soloSetReps += 1;
    else if (this.reps[player] >= this.goal(player)) this.finish(player);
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

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], poses: FramePoses | null): void {
    if (this.finished) return;
    const activeEvents = this.solo ? events.filter((event) => event.player === "p1") : events;
    const ts = poses?.timestampMs ?? activeEvents[0]?.timestampMs;
    if (this.solo) this.advanceCircuit(dtMs, poses?.timestampMs);
    if (this.finished) return;
    if (ts !== undefined && ts > this.lastFrame) {
      this.lastFrame = ts;
      this.sweat += features.reduce((s, f) => s + (!this.solo || f.player === "p1" ? f.energy : 0), 0);
      for (const event of activeEvents) {
        if (event.type !== "rep" || event.meta?.exercise !== this.exercise) continue;
        const start = event.meta.startedAt;
        if (typeof start === "number" && start <= this.roundStartsAt) continue;
        this.credit(event.player);
      }
    }
  }

  private advanceCircuit(dtMs: number, sampleAt?: number): void {
    this.soloElapsed += dtMs;
    const index = Math.floor(this.soloElapsed / RepRival.SET_MS);
    if (index >= ExerciseMenu.ALL.length) {
      this.finished = true;
      this.message = "PRACTICE COMPLETE";
      this.result = {
        winner: this.reps.p1 > 0 ? "p1" : "draw", scores: { ...this.reps },
        notable: this.notable.slice(-6), sweat: Math.round(this.sweat),
      };
      return;
    }
    if (index !== this.soloIndex) {
      this.soloIndex = index;
      this.exercise = ExerciseMenu.ALL[index].id;
      this.soloSetReps = 0;
      // Do not count cycles already underway when the next exercise appears.
      this.roundStartsAt = Math.max(this.lastFrame, sampleAt ?? performance.now());
      this.pulseAt.p1 = -Infinity;
      this.message = `SET ${index + 1}/${ExerciseMenu.ALL.length}`;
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
    ctx.fillText(this.solo ? "PRACTICE CIRCUIT" : "REP RACE", 16, 28, w - 32);
    ctx.font = CanvasFonts.hud(13);
    ctx.fillStyle = "#d1d1c8";
    ctx.fillText(this.solo ? `SET ${this.soloIndex + 1}/${ExerciseMenu.ALL.length}` : this.message, 16, 50, w - 32);

    const y = Math.max(126, h * 0.56);
    ExerciseDemo.draw(ctx, this.exercise, w * 0.238, 76, w * 0.524, h - 90);
    this.drawScore(ctx, "p1", w * 0.122, y, "#ff885b", w);
    if (this.solo) {
      const remaining = this.finished ? 0 : RepRival.SET_MS - this.soloElapsed % RepRival.SET_MS;
      const cx = w * 0.878;
      ctx.strokeStyle = "#39424c";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, y - 1, 33, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#c8ff91";
      ctx.beginPath();
      ctx.arc(cx, y - 1, 33, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remaining / RepRival.SET_MS);
      ctx.stroke();
      DuelMotionArt.label(ctx, `${Math.ceil(remaining / 1000)}s`, cx, y + 5, "#c8ff91");
      DuelMotionArt.label(ctx, `${this.soloSetReps} THIS SET`, cx, y + 55);
    } else {
      this.drawScore(ctx, "p2", w * 0.878, y, "#c8ff00", w);
    }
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
    ctx.fillText(this.solo ? "TOTAL REPS" : `${player.toUpperCase()} / ${this.goal(player)}`, x, y + 35, width - 8);
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return this.result ?? { winner: "draw", scores: { ...this.reps }, notable: [], sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    return { exercise: this.label(), p1reps: this.reps.p1, p2reps: this.reps.p2, message: this.message,
      ...(this.solo ? { set: this.soloIndex + 1, remaining: this.finished ? 0 : RepRival.SET_MS - this.soloElapsed % RepRival.SET_MS } : {}) };
  }

  destroy(): void {}
}
