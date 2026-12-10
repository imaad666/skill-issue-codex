import type { BodySide, PlayerFeatures } from "../pose/Features";
import type { PlayerId } from "../pose/types";
import type { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import type { Mode, ModeContext, ModeResult } from "./Mode";

type Move = "block" | "uppercut" | "hook";
type Judgment = "Perfect" | "Great" | "Good" | "Miss";
type Note = { player: PlayerId; move: Move; time: number; resolved: boolean };
type Feedback = { judgment: Judgment; detail: string; until: number };
type Chamber = { x: number; y: number; reach: number; time: number; peak: number };
type BeatMotion = { last?: PlayerFeatures; crossed: boolean; chamber: Partial<Record<BodySide, Chamber>> };

export class RhythmEngine {
  static readonly BEAT_MS = 500;
  static readonly PERFECT = 80;
  static readonly GREAT = 150;
  static readonly GOOD = 250;
  static readonly MOVES = ["block", "uppercut", "hook"] as const;

  static chart(duration: number): Note[] {
    const notes: Note[] = [];
    for (let t = 1500, i = 0; t < duration - RhythmEngine.GOOD; i += 1) {
      notes.push({ player: i % 2 === 0 ? "p1" : "p2", move: RhythmEngine.MOVES[i % 3]!, time: t, resolved: false });
      t += RhythmEngine.BEAT_MS * (i % 3 === 0 ? 0.5 : 1);
    }
    return notes;
  }

  static input(f: PlayerFeatures, time: number, motion: BeatMotion): Move | null {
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
      if (time - chamber.time > 420) {
        delete motion.chamber[side];
        continue;
      }
      chamber.peak = Math.max(chamber.peak, speed);
      if (chamber.peak < 2.8) continue;
      // Vertical displacement is relative to the shoulders; the lateral sweep must also extend the arm.
      const up = arm.wristHeight - chamber.y;
      const across = Math.abs(wrist.x - chamber.x) * (16 / 9) / f.torsoLen;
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

  static hit(notes: Note[], player: PlayerId, move: Move, time: number): { judgment: Judgment; points: number; detail: string } {
    let closest: Note | undefined;
    for (const note of notes) {
      if (note.player !== player || note.resolved || Math.abs(note.time - time) > RhythmEngine.GOOD) continue;
      if (!closest || Math.abs(note.time - time) < Math.abs(closest.time - time)) closest = note;
    }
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
  private static readonly NOTE_COLOR = { block: "#b2aaff", uppercut: "#ffb387", hook: "#8af6e2" };
  private static readonly MARK = { block: "×", uppercut: "↑", hook: "↔" };
  private notes: Note[] = [];
  private start: number | null = null;
  private width = 640;
  private height = 360;
  private song = 0;
  private score = { p1: 0, p2: 0 };
  private motion: Partial<Record<PlayerId, BeatMotion>> = {};
  private feedback: Partial<Record<PlayerId, Feedback>> = {};
  private notable: string[] = [];
  private sweat = 0;

  setup(ctx: ModeContext): void {
    this.width = ctx.width;
    this.height = ctx.height;
    this.notes = RhythmEngine.chart(Rhythm.DURATION);
    this.start = null;
    this.song = 0;
    this.score = { p1: 0, p2: 0 };
    this.motion = {};
    this.feedback = {};
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(_rules: RuleCard): void {}

  update(_dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished()) return;
    const now = performance.now();
    this.start ??= now;
    this.song = Math.min(Rhythm.DURATION, now - this.start);
    this.sweat += features.reduce((s, f) => s + f.energy, 0);
    for (const player of Rhythm.PLAYERS) {
      const f = features.find((feature) => feature.player === player);
      if (!f) {
        delete this.motion[player];
        continue;
      }
      const motion = this.motion[player] ??= { crossed: false, chamber: {} };
      const input = RhythmEngine.input(f, this.song, motion);
      if (!input) continue;
      const { judgment, points, detail } = RhythmEngine.hit(this.notes, player, input, this.song);
      this.score[player] += points;
      this.flash(player, judgment, detail);
    }
    for (const note of this.notes) {
      if (note.resolved || this.song - note.time <= RhythmEngine.GOOD) continue;
      note.resolved = true;
      this.flash(note.player, "Miss", `${note.move.toUpperCase()} PASSED`);
    }
  }

  private flash(player: PlayerId, judgment: Judgment, detail: string): void {
    const prior = this.feedback[player];
    if (!(judgment === "Miss" && prior && prior.judgment !== "Miss" && prior.until - this.song > 450)) {
      this.feedback[player] = { judgment, detail, until: this.song + 650 };
    }
    this.notable.push(`${player} ${judgment}: ${detail}`);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const top = 88;
    const hit = h * 0.72;
    const speed = (hit - top) / 1350;
    const laneW = Math.min(210, w * 0.34);
    const zone = RhythmEngine.GOOD * speed;
    const perfect = RhythmEngine.PERFECT * speed;
    const yAt = (t: number) => hit + (this.song - t) * speed;

    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(6,15,20,.88)";
    ctx.fillRect(0, 0, w, 55);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(24);
    ctx.fillText(`ON THE BEAT  ·  ${Math.ceil((Rhythm.DURATION - this.song) / 1000)}s`, w / 2, 24);
    ctx.font = CanvasFonts.hud(12);
    ctx.fillText("× CROSS ARMS     ↑ PUNCH UP     ↔ PUNCH SIDEWAYS", w / 2, 44, w - 24);

    for (const player of Rhythm.PLAYERS) {
      const x = w / 2 + (player === "p1" ? -1 : 1) * (laneW / 2 + 8);
      const left = x - laneW / 2;
      const color = Rhythm.COLORS[player];
      ctx.fillStyle = "rgba(6,15,20,.83)";
      ctx.fillRect(left, 60, laneW, h - 71);
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.hud(15);
      ctx.fillText(`${player.toUpperCase()}  ${this.score[player]} PTS`, x, 80);
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, laneW, hit + zone + 8 - top);
      ctx.clip();
      const firstBeat = Math.floor((this.song - RhythmEngine.GOOD) / RhythmEngine.BEAT_MS) * RhythmEngine.BEAT_MS;
      ctx.fillStyle = "#2d4449";
      for (let beat = firstBeat; beat <= this.song + 1500; beat += RhythmEngine.BEAT_MS) {
        ctx.fillRect(left, yAt(beat), laneW, 1);
      }
      ctx.fillStyle = "rgba(133,237,246,.19)";
      ctx.fillRect(left, hit - zone, laneW, zone * 2);
      ctx.fillStyle = "rgba(133,237,246,.34)";
      ctx.fillRect(left, hit - perfect, laneW, perfect * 2);
      ctx.fillStyle = "#b8f9ff";
      ctx.fillRect(left, hit - 1, laneW, 2);
      for (const note of this.notes) {
        if (note.resolved || note.player !== player) continue;
        const y = yAt(note.time);
        if (y < top - 16 || y > hit + zone + 16) continue;
        ctx.fillStyle = Rhythm.NOTE_COLOR[note.move];
        ctx.fillRect(left + 8, y - 13, laneW - 16, 26);
        ctx.fillStyle = "#061518";
        ctx.font = CanvasFonts.hud(15);
        ctx.fillText(`${Rhythm.MARK[note.move]}  ${note.move.toUpperCase()}`, x, y + 5, laneW - 20);
      }
      ctx.restore();

      const feedback = this.feedback[player];
      const labelY = h - 31;
      if (feedback && feedback.until > this.song) {
        ctx.fillStyle = feedback.judgment === "Miss" ? "#ff9e9e" : color;
        ctx.font = CanvasFonts.title(20);
        ctx.fillText(feedback.judgment.toUpperCase(), x, labelY - 12, laneW - 12);
        ctx.font = CanvasFonts.hud(12);
        ctx.fillText(feedback.detail, x, labelY + 6, laneW - 12);
      } else {
        ctx.fillStyle = "#b8f9ff";
        ctx.font = CanvasFonts.hud(12);
        ctx.fillText("STRIKE AT THE LINE", x, labelY - 4, laneW - 12);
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
    return { p1: this.score.p1, p2: this.score.p2, remaining: Rhythm.DURATION - this.song };
  }

  destroy(): void {}
}
