import type { BodySide, PlayerFeatures } from "../pose/Features";
import type { PlayerId } from "../pose/types";
import type { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import { RhythmSprites, type RhythmMove as Move } from "./RhythmSprites";

type Judgment = "Perfect" | "Great" | "Good" | "Miss";
type Note = { player: PlayerId; move: Move; time: number; resolved: boolean };
type Feedback = { judgment: Judgment; until: number };
type Chamber = { x: number; y: number; reach: number; time: number; peak: number };
type BeatMotion = { last?: PlayerFeatures; crossed: boolean; chamber: Partial<Record<BodySide, Chamber>> };

export class RhythmEngine {
  static readonly BEAT_MS = 1000;
  static readonly PERFECT = 120;
  static readonly GREAT = 220;
  static readonly GOOD = 360;
  static readonly MOVES = ["block", "uppercut", "hook"] as const;
  static readonly INSTRUCTIONS = {
    block: "Cross both forearms in front of your chest, then uncross.",
    uppercut: "Start with a bent arm and your fist low. Drive your fist up.",
    hook: "Start with a bent arm at your side. Sweep your fist across your chest.",
  };

  static chart(duration: number, solo = false): Note[] {
    const notes: Note[] = [];
    for (let t = 2400, i = 0; t < duration - RhythmEngine.GOOD; i += 1) {
      notes.push({ player: solo || i % 2 === 0 ? "p1" : "p2", move: RhythmEngine.MOVES[i % 3]!, time: t, resolved: false });
      t += RhythmEngine.BEAT_MS;
    }
    return notes;
  }

  static input(f: PlayerFeatures, time: number, motion: BeatMotion, cameraAspect = 16 / 9): Move | null {
    if (motion.last === f) return null;
    motion.last = f;
    const block = f.armsCrossed && !!f.arms.left && !!f.arms.right &&
      f.arms.left.elbowAngle < 135 && f.arms.right.elbowAngle < 135;
    const enteredBlock = block && !motion.crossed;
    motion.crossed = block;
    if (enteredBlock) {
      motion.chamber = {};
      return "block";
    }
    if (block) return null;

    for (const side of ["left", "right"] as const) {
      const arm = f.arms[side];
      if (!arm) {
        delete motion.chamber[side];
        continue;
      }
      const wrist = side === "left" ? f.leftWrist : f.rightWrist;
      const speed = side === "left" ? f.leftWristSpeed : f.rightWristSpeed;
      const chamber = motion.chamber[side];
      if (arm.elbowAngle < 120 && arm.reach < 0.88 && speed < 1.35) {
        motion.chamber[side] = { x: wrist.x, y: arm.wristHeight, reach: arm.reach, time, peak: 0 };
        continue;
      }
      if (!chamber) continue;
      if (time - chamber.time > 600) {
        delete motion.chamber[side];
        continue;
      }
      chamber.peak = Math.max(chamber.peak, speed);
      if (chamber.peak < 2.15) continue;
      // Vertical displacement is relative to the shoulders; the lateral sweep must also extend the arm.
      const up = arm.wristHeight - chamber.y;
      const across = Math.abs(wrist.x - chamber.x) * cameraAspect / f.torsoLen;
      const move = up >= 0.43 && up >= across * 0.92 ? "uppercut"
        : across >= 0.47 && across >= Math.abs(up) * 1.1 && arm.reach - chamber.reach >= 0.13 ? "hook" : null;
      if (move) {
        motion.chamber = {};
        return move;
      }
    }
    return null;
  }

  static judge(error: number): { judgment: Judgment; points: number } {
    if (error <= RhythmEngine.PERFECT) return { judgment: "Perfect", points: 150 };
    if (error <= RhythmEngine.GREAT) return { judgment: "Great", points: 105 };
    if (error <= RhythmEngine.GOOD) return { judgment: "Good", points: 60 };
    return { judgment: "Miss", points: 0 };
  }

  static hit(notes: Note[], player: PlayerId, move: Move, time: number, allowOverlap = false): { judgment: Judgment; points: number; detail: string } {
    let closest: Note | undefined;
    let closestMatch: Note | undefined;
    for (const note of notes) {
      const error = Math.abs(note.time - time);
      if (note.player !== player || note.resolved || error > RhythmEngine.GOOD) continue;
      if (!closest || error < Math.abs(closest.time - time)) closest = note;
      if (allowOverlap && note.move === move && (!closestMatch || error < Math.abs(closestMatch.time - time))) closestMatch = note;
    }
    closest = closestMatch ?? closest;
    if (!closest) return { judgment: "Miss", points: 0, detail: "OFF BEAT" };
    if (closest.move !== move) return { judgment: "Miss", points: 0, detail: `NEED ${closest.move.toUpperCase()}` };
    closest.resolved = true;
    const result = RhythmEngine.judge(Math.abs(closest.time - time));
    return { ...result, detail: `+${result.points}  ${move.toUpperCase()}` };
  }
}

export class Rhythm implements Mode {
  readonly id = "rhythm" as const;
  readonly name = "Rhythm";
  readonly blurb = "Strike when the move reaches your hit line.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private static readonly DURATION = 30_000;
  private static readonly PLAYERS = ["p1", "p2"] as const;
  private static readonly COLORS = { p1: "#ff8754", p2: "#d6ff5a" };
  private notes: Note[] = [];
  private width = 640;
  private height = 360;
  private solo = false;
  private cameraAspect = 16 / 9;
  private song = 0;
  private score = { p1: 0, p2: 0 };
  private motion: Partial<Record<PlayerId, BeatMotion>> = {};
  private feedback: Partial<Record<PlayerId, Feedback>> = {};
  private notable: string[] = [];
  private sweat = 0;
  private reportFeedback?: ModeContext["reportFeedback"];

  setup(ctx: ModeContext): void {
    this.width = ctx.width;
    this.height = ctx.height;
    this.solo = ctx.solo ?? false;
    this.cameraAspect = ctx.cameraAspect ?? 16 / 9;
    this.notes = RhythmEngine.chart(Rhythm.DURATION, this.solo);
    this.song = 0;
    this.score = { p1: 0, p2: 0 };
    this.motion = {};
    this.feedback = {};
    this.notable = [];
    this.sweat = 0;
    this.reportFeedback = ctx.reportFeedback;
  }

  applyRules(_rules: RuleCard): void {}

  update(dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished()) return;
    this.song = Math.min(Rhythm.DURATION, this.song + dtMs);
    for (const player of this.solo ? ["p1"] as const : Rhythm.PLAYERS) {
      const f = features.find((feature) => feature.player === player);
      if (!f) {
        delete this.motion[player];
        continue;
      }
      this.sweat += f.energy;
      const motion = this.motion[player] ??= { crossed: false, chamber: {} };
      const input = RhythmEngine.input(f, this.song, motion, this.solo ? this.cameraAspect : undefined);
      if (!input) continue;
      const { judgment, points, detail } = RhythmEngine.hit(this.notes, player, input, this.song, this.solo);
      this.score[player] += points;
      this.flash(player, judgment, detail);
      if (judgment === "Perfect") this.reportFeedback?.({ player, kind: "rhythm-perfect" });
    }
    for (const note of this.notes) {
      if (note.resolved || this.song - note.time <= RhythmEngine.GOOD) continue;
      note.resolved = true;
      this.flash(note.player, "Miss", `${note.move.toUpperCase()} PASSED`);
      if (features.some((feature) => feature.player === note.player)) {
        this.reportFeedback?.({ player: note.player, kind: "rhythm-miss" });
      }
    }
  }

  private flash(player: PlayerId, judgment: Judgment, detail: string): void {
    const prior = this.feedback[player];
    if (!(judgment === "Miss" && prior && prior.judgment !== "Miss" && prior.until - this.song > 450)) {
      this.feedback[player] = { judgment, until: this.song + 650 };
    }
    this.notable.push(`${player} ${judgment}: ${detail}`);
  }

  drawPreview(ctx: CanvasRenderingContext2D, elapsed: number): void {
    const w = this.width;
    const h = this.height;
    const phase = 0.5 - 0.5 * Math.cos(elapsed / 1800 * 2 * Math.PI);
    ctx.save();
    ctx.fillStyle = "#0a1d24";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    for (const [i, move] of RhythmEngine.MOVES.entries()) {
      const x = w * (i + 0.5) / RhythmEngine.MOVES.length;
      RhythmSprites.draw(ctx, move, x, h * 0.37, h * 0.55, phase);
      ctx.font = CanvasFonts.hud(28);
      ctx.fillStyle = RhythmSprites.COLORS[move];
      ctx.fillText(move.toUpperCase(), x, h * 0.72);
    }
    ctx.font = CanvasFonts.hud(19);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText("Make the move as its symbol reaches your colored line.", w / 2, h * 0.91);
    ctx.restore();
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const top = 91;
    const hit = h * 0.76;
    const speed = (hit - top) / 2100;
    const laneW = w * (this.solo ? 0.75 : 0.46);
    const zone = RhythmEngine.GOOD * speed;
    const perfect = RhythmEngine.PERFECT * speed;
    const yAt = (t: number) => hit + (this.song - t) * speed;

    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "#0a1d24";
    ctx.fillRect(0, 0, w, 81);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(17);
    ctx.fillText(`${Math.ceil((Rhythm.DURATION - this.song) / 1000)}s`, w - 31, 28);
    const phase = 0.5 - 0.5 * Math.cos(this.song / 1250 * 2 * Math.PI);
    for (const [i, move] of RhythmEngine.MOVES.entries()) {
      RhythmSprites.draw(ctx, move, w / 2 + (i - 1) * Math.min(102, w * 0.19), 37, 64, phase, true);
    }

    for (const player of this.solo ? ["p1"] as const : Rhythm.PLAYERS) {
      const x = w / 2 + (this.solo ? 0 : (player === "p1" ? -1 : 1) * (laneW / 2 + 8));
      const left = x - laneW / 2;
      const color = Rhythm.COLORS[player];
      ctx.fillStyle = "rgba(6,15,20,.83)";
      ctx.fillRect(left, 90, laneW, h - 100);
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.hud(15);
      ctx.fillText(`${player.toUpperCase()}  ${this.score[player]} PTS`, x, h - 20);
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, laneW, h - 40 - top);
      ctx.clip();
      const firstBeat = Math.floor((this.song - RhythmEngine.GOOD) / RhythmEngine.BEAT_MS) * RhythmEngine.BEAT_MS;
      ctx.fillStyle = "#2d4449";
      for (let beat = firstBeat; beat <= this.song + 2500; beat += RhythmEngine.BEAT_MS) {
        ctx.fillRect(left, yAt(beat), laneW, 1);
      }
      ctx.fillStyle = "rgba(133,237,246,.19)";
      ctx.fillRect(left, hit - zone, laneW, zone * 2);
      ctx.fillStyle = "rgba(133,237,246,.34)";
      ctx.fillRect(left, hit - perfect, laneW, perfect * 2);
      ctx.fillStyle = color;
      const pulse = 0.55 + 0.45 * (1 - this.song % RhythmEngine.BEAT_MS / RhythmEngine.BEAT_MS) ** 3;
      ctx.globalAlpha = pulse;
      ctx.fillRect(left, hit - 2, laneW, 4);
      ctx.globalAlpha = 1;
      for (let i = this.notes.length - 1; i >= 0; i--) {
        const note = this.notes[i]!;
        if (note.resolved || note.player !== player) continue;
        const y = yAt(note.time);
        if (y < top - 32 || y > hit + zone + 32) continue;
        const offset = this.solo ? (i % 2 === 0 ? -1 : 1) * Math.min(42, laneW * 0.18) : 0;
        const near = Math.max(0, 1 - Math.abs(hit - y) / 135);
        RhythmSprites.draw(ctx, note.move, x + offset, y, 62 + near * 18, 0.48 + near * 0.52);
      }
      ctx.restore();

      const feedback = this.feedback[player];
      if (feedback && feedback.until > this.song) {
        const success = feedback.judgment !== "Miss";
        ctx.fillStyle = success ? color : "#ff9e9e";
        RhythmSprites.burst(ctx, x, hit, ctx.fillStyle, 1 - (feedback.until - this.song) / 650, success);
        ctx.font = CanvasFonts.hud(12);
        ctx.fillText(feedback.judgment.toUpperCase(), x, h - 39, laneW - 12);
      }
    }
    ctx.restore();
  }

  isFinished(): boolean { return this.song >= Rhythm.DURATION; }

  getResult(): ModeResult {
    const { p1, p2 } = this.score;
    return { winner: !this.isFinished() || p1 === p2 ? "draw" : p1 > p2 ? "p1" : "p2", scores: { ...this.score }, notable: this.notable.slice(-6), sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    const next = this.notes.find((note) => !note.resolved);
    return { p1: this.score.p1, ...(this.solo ? {} : { p2: this.score.p2 }), remaining: Rhythm.DURATION - this.song,
      message: next ? `Next: ${this.solo ? "" : `${next.player.toUpperCase()} · `}${next.move.toUpperCase()}` : "Chart complete" };
  }

  destroy(): void {}
}
