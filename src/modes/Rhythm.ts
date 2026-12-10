import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

type NoteType = "block" | "uppercut" | "hook";
type Lane = "L" | "R";
type Judgment = "Perfect" | "Great" | "Good" | "Miss";

export interface RhythmNote {
  id: string;
  lane: Lane;
  type: NoteType;
  timeMs: number;
  y: number;
  hit: boolean;
}

/** Lane index from chart rows maps to strike types (0 block, 1 uppercut, 2 hook). */
export class RhythmChartParser {
  static laneToMove(laneIndex: number): NoteType {
    return laneIndex === 0 ? "block" : laneIndex === 1 ? "uppercut" : "hook";
  }

  static measureLengthMs(bpm: number): number {
    return (60000 / bpm) * 4 * 1000;
  }

  static beatMs(bpm: number): number {
    return 60000 / bpm;
  }

  /** Procedural chart using BPM ticks (no external .chart asset). */
  static buildProcedural(bpm = 120, durationMs = 30000): RhythmNote[] {
    const beat = RhythmChartParser.beatMs(bpm);
    const notes: RhythmNote[] = [];
    let t = beat * 2;
    let i = 0;
    while (t < durationMs) {
      const laneIndex = i % 3;
      const lane: Lane = i % 2 === 0 ? "L" : "R";
      notes.push({
        id: `note-${i}-${Math.round(t)}`,
        lane,
        type: RhythmChartParser.laneToMove(laneIndex),
        timeMs: t,
        y: -48,
        hit: false,
      });
      t += beat * (i % 3 === 0 ? 0.5 : 1);
      i += 1;
    }
    return notes;
  }
}

/** Scroll position, hit windows, and judgment scoring for the beat-lane engine. */
export class RhythmEngine {
  static readonly NOTE_SPEED = 150;
  static readonly PERFECT_WINDOW = 80;
  static readonly GREAT_WINDOW = 150;
  static readonly GOOD_WINDOW = 250;

  hitLineY = 400;
  laneLX = 150;
  laneRX = 250;
  noteIconSize = 48;

  updateLayout(canvasWidth: number, canvasHeight: number): void {
    this.hitLineY = Math.floor(canvasHeight * 0.8);
    const centerX = Math.floor(canvasWidth / 2);
    const gap = Math.max(140, Math.floor(canvasWidth * 0.18));
    this.laneLX = centerX - Math.floor(gap / 2);
    this.laneRX = centerX + Math.floor(gap / 2);
    this.noteIconSize = Math.max(40, Math.floor(canvasHeight * 0.08));
  }

  getHitWindowPx(): number {
    const pxFromTime = (RhythmEngine.GOOD_WINDOW * RhythmEngine.NOTE_SPEED) / 1000;
    return Math.max(pxFromTime, this.noteIconSize * 2);
  }

  noteScrollY(noteTimeMs: number, songMs: number): number {
    const timeUntilHit = noteTimeMs - songMs;
    return this.hitLineY - (timeUntilHit * RhythmEngine.NOTE_SPEED) / 1000;
  }

  deltaMsFromYOffset(y: number): number {
    const timingError = Math.abs(y - this.hitLineY);
    return (timingError / RhythmEngine.NOTE_SPEED) * 1000;
  }

  judgeHit(deltaMs: number, typeMatch: boolean): { judgment: Judgment; points: number } {
    const baseScore = 100;
    const typeBonus = typeMatch ? 1.5 : 0.8;
    if (deltaMs <= RhythmEngine.PERFECT_WINDOW) {
      return { judgment: "Perfect", points: Math.floor(baseScore * typeBonus) };
    }
    if (deltaMs <= RhythmEngine.GREAT_WINDOW) {
      return { judgment: "Great", points: Math.floor(70 * typeBonus) };
    }
    if (deltaMs <= RhythmEngine.GOOD_WINDOW) {
      return { judgment: "Good", points: Math.floor(40 * typeBonus) };
    }
    return { judgment: "Miss", points: 0 };
  }

  refreshNotePositions(notes: RhythmNote[], songMs: number): void {
    for (const note of notes) {
      if (!note.hit) {
        note.y = this.noteScrollY(note.timeMs, songMs);
      }
    }
  }

  autoMissNotes(notes: RhythmNote[]): number {
    const lateWindowPx = this.getHitWindowPx();
    let missed = 0;
    for (const note of notes) {
      if (!note.hit && note.y > this.hitLineY + lateWindowPx) {
        note.hit = true;
        missed += 1;
      }
    }
    return missed;
  }

  handleInput(
    notes: RhythmNote[],
    lane: Lane,
    inputType: NoteType,
  ): { judgment: Judgment; points: number; note: RhythmNote | null } {
    const windowPx = this.getHitWindowPx();
    const laneNotes = notes.filter(
      (note) => note.lane === lane && !note.hit && Math.abs(note.y - this.hitLineY) < windowPx,
    );
    if (laneNotes.length === 0) {
      return { judgment: "Miss", points: 0, note: null };
    }
    const closest = laneNotes.reduce((best, note) => {
      const bestD = Math.abs(best.y - this.hitLineY);
      const noteD = Math.abs(note.y - this.hitLineY);
      return noteD < bestD ? note : best;
    });
    const deltaMs = this.deltaMsFromYOffset(closest.y);
    const { judgment, points } = this.judgeHit(deltaMs, closest.type === inputType);
    if (judgment !== "Miss") {
      closest.hit = true;
    } else {
      closest.hit = true;
    }
    return { judgment, points, note: closest };
  }

  laneX(lane: Lane): number {
    return lane === "L" ? this.laneLX : this.laneRX;
  }
}

/** 2P versus rhythm: L lane = P1, R lane = P2. */
export class Rhythm implements Mode {
  readonly id = "rhythm" as const;
  readonly name = "Rhythm";
  readonly blurb = "Scroll the chart. Punch hooks and uppercuts, block on command.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private rules!: RuleCard;
  private engine = new RhythmEngine();
  private notes: RhythmNote[] = [];
  private startMs = 0;
  private score: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private flash = "";
  private flashUntil = 0;
  private readonly durationMs = 30000;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.notes = RhythmChartParser.buildProcedural();
    this.startMs = performance.now();
    this.score = { p1: 0, p2: 0 };
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private songMs(): number {
    return performance.now() - this.startMs;
  }

  private inputType(f: PlayerFeatures, e: PoseEvent): NoteType | null {
    if (e.type === "block" || f.armsCrossed) return "block";
    if (e.type === "punch") {
      const wristLow = Math.min(f.leftWrist.y, f.rightWrist.y);
      if (wristLow < 0.38) return "uppercut";
      return "hook";
    }
    return null;
  }

  private tryHit(player: PlayerId, lane: Lane, inputType: NoteType): void {
    const { judgment, points } = this.engine.handleInput(this.notes, lane, inputType);
    if (judgment === "Miss" && points === 0) {
      this.flash = "MISS";
      this.flashUntil = performance.now() + 300;
      return;
    }
    this.score[player] += points;
    this.flash = `${judgment} +${points}`;
    this.flashUntil = performance.now() + 400;
    this.notable.push(`${player} ${judgment} ${inputType}`);
  }

  update(_dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    const song = this.songMs();
    this.engine.refreshNotePositions(this.notes, song);
    this.engine.autoMissNotes(this.notes);

    for (const e of events) {
      const f = features.find((x) => x.player === e.player);
      if (!f) continue;
      const lane: Lane = e.player === "p1" ? "L" : "R";
      const it = this.inputType(f, e);
      if (it) this.tryHit(e.player, lane, it);
    }

    if (song >= this.durationMs) {
      this.finished = true;
      const winner: PlayerId | "draw" =
        this.score.p1 === this.score.p2 ? "draw" : this.score.p1 > this.score.p2 ? "p1" : "p2";
      this.result = {
        winner,
        scores: { ...this.score },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    this.engine.updateLayout(w, h);
    const song = this.songMs();
    this.engine.refreshNotePositions(this.notes, song);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, w, 56);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(16);
    ctx.fillText(`P1 ${this.score.p1}  |  P2 ${this.score.p2}`, 16, 24);
    ctx.fillText(`${((this.durationMs - song) / 1000).toFixed(1)}s`, w - 80, 24);

    ctx.strokeStyle = "#888";
    ctx.beginPath();
    ctx.moveTo(this.engine.laneLX, 60);
    ctx.lineTo(this.engine.laneLX, h - 20);
    ctx.moveTo(this.engine.laneRX, 60);
    ctx.lineTo(this.engine.laneRX, h - 20);
    ctx.stroke();
    ctx.strokeStyle = "#0ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(this.engine.laneLX - 60, this.engine.hitLineY);
    ctx.lineTo(this.engine.laneRX + 60, this.engine.hitLineY);
    ctx.stroke();

    const size = this.engine.noteIconSize;
    for (const n of this.notes) {
      if (n.hit) continue;
      if (n.y < -size || n.y > h + size) continue;
      const x = this.engine.laneX(n.lane);
      ctx.fillStyle = n.type === "block" ? "#88f" : n.type === "uppercut" ? "#f84" : "#4f8";
      ctx.fillRect(x - size / 2, n.y - size / 2, size, size);
      ctx.fillStyle = "#fff";
      ctx.font = CanvasFonts.hud(10);
      ctx.textAlign = "center";
      ctx.fillText(n.type[0]!.toUpperCase(), x, n.y + 4);
      ctx.textAlign = "left";
    }

    if (performance.now() < this.flashUntil) {
      ctx.font = CanvasFonts.title(36);
      ctx.fillStyle = "#ff5a00";
      ctx.textAlign = "center";
      ctx.fillText(this.flash, w / 2, h * 0.25);
      ctx.textAlign = "left";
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
        scores: { ...this.score },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return { p1: this.score.p1, p2: this.score.p2, remaining: Math.max(0, this.durationMs - this.songMs()) };
  }

  destroy(): void {}
}