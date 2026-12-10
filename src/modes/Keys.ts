import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";
import { DuelMotionArt } from "./DuelMotionArt";

type KeyId = "Left" | "Right" | "Up" | "Down" | "Action";
type GesturePhase = "start" | "active" | "end" | null;

export interface MovementFeatures {
  lean: number;
  kneeBend: number;
  hipDrop: number;
  legsVisible: boolean;
  jumping: boolean;
}

export interface MovementResult {
  gesture: string;
  phase: GesturePhase;
  active: boolean;
  confidence: number;
}

export class MovementFeaturesAdapter {
  static fromPlayer(f: PlayerFeatures): MovementFeatures {
    const kneeBend = 180 - Math.max(f.leftKneeAngle, f.rightKneeAngle);
    return {
      lean: -f.lean,
      kneeBend,
      hipDrop: f.hipDrop,
      legsVisible: !!f.legs.left && !!f.legs.right,
      jumping: f.jumpSignal > 1.6,
    };
  }
}

/** Debounced mutually exclusive directions within one gesture family. */
export class DirectionDetector {
  direction = 0;
  private candidate = 0;
  private since: number | null = null;

  constructor(
    private readonly prefix: string,
    private readonly attribute: keyof MovementFeatures,
    private readonly enter: number,
    private readonly leave: number,
  ) {}

  update(features: MovementFeatures | null, now: number): MovementResult[] {
    const old = this.direction;
    const confidence = features ? 1 : 0;
    if (!features) {
      this.direction = 0;
      this.candidate = 0;
      this.since = null;
    } else {
      const value = features[this.attribute] as number;
      let target = value > this.enter ? 1 : value < -this.enter ? -1 : 0;
      if (target === 0 && old * value > this.leave) target = old;
      if (target !== this.candidate) {
        this.candidate = target;
        this.since = now;
      }
      if (target !== old && this.since !== null && now - this.since >= 0.15) {
        this.direction = target;
      }
    }
    const events: MovementResult[] = [];
    if (old && old !== this.direction) {
      events.push({ gesture: this.name(old), phase: "end", active: false, confidence });
    }
    if (this.direction) {
      events.push({
        gesture: this.name(this.direction),
        phase: old === this.direction ? "active" : "start",
        active: true,
        confidence,
      });
    }
    return events;
  }

  private name(direction: number): string {
    return `${this.prefix}-${direction > 0 ? "right" : "left"}`;
  }
}

export class LeanDetector extends DirectionDetector {
  constructor() {
    super("lean", "lean", 0.22, 0.12);
  }
}

export class CrouchDetector {
  active = false;
  private candidateSince: number | null = null;

  update(features: MovementFeatures | null, now: number, suppressed = false): MovementResult {
    let phase: GesturePhase = null;
    const confidence = features ? 1 : 0;
    if (!features?.legsVisible || suppressed) {
      phase = this.active ? "end" : null;
      this.active = false;
      this.candidateSince = null;
    } else {
      const enter = features.hipDrop > 0.18 && features.kneeBend > 60;
      const leave = features.hipDrop < 0.1 || features.kneeBend < 40;
      const changing = this.active ? leave : enter;
      if (changing) {
        if (this.candidateSince === null) this.candidateSince = now;
        if (now - this.candidateSince >= 0.12) {
          this.active = !this.active;
          phase = this.active ? "start" : "end";
          this.candidateSince = null;
        }
      } else {
        this.candidateSince = null;
      }
      if (this.active && phase === null) phase = "active";
    }
    return { gesture: "crouch", phase, active: this.active, confidence };
  }
}

const KEY_BINDINGS: Record<string, { key: KeyId; mode: "tap" | "hold" }> = {
  "lean-left": { key: "Left", mode: "hold" },
  "lean-right": { key: "Right", mode: "hold" },
  jump: { key: "Up", mode: "tap" },
  crouch: { key: "Down", mode: "hold" },
  action: { key: "Action", mode: "tap" },
};

export class KeyGestureHub {
  private readonly lean = new LeanDetector();
  private readonly crouch = new CrouchDetector();
  private readonly held = new Set<KeyId>();
  private lastJump = -Infinity;
  private lastPunch = -Infinity;

  update(f: PlayerFeatures | undefined, events: PoseEvent[], nowSec: number): KeyId[] {
    const mf = f ? MovementFeaturesAdapter.fromPlayer(f) : null;
    const fired: KeyId[] = [];
    const push = (gesture: string, phase: GesturePhase) => {
      const bind = KEY_BINDINGS[gesture];
      if (!bind || !phase) return;
      if (bind.mode === "tap" && phase === "start") {
        fired.push(bind.key);
      }
      if (bind.mode === "hold") {
        if (phase === "start") {
          this.held.add(bind.key);
          fired.push(bind.key);
        }
        if (phase === "end") this.held.delete(bind.key);
      }
    };

    for (const ev of this.lean.update(mf, nowSec)) push(ev.gesture, ev.phase);
    const crouchEv = this.crouch.update(mf, nowSec, mf?.jumping ?? false);
    push(crouchEv.gesture, crouchEv.phase);

    for (const e of events) {
      if (!f || e.player !== f.player) continue;
      if (e.type === "jump" && e.timestampMs > this.lastJump) {
        this.lastJump = e.timestampMs;
        if (mf?.legsVisible && mf.kneeBend < 60) push("jump", "start");
      }
      if (e.type === "punch" && e.timestampMs > this.lastPunch) {
        this.lastPunch = e.timestampMs;
        push("action", "start");
      }
    }

    return [...new Set([...fired, ...this.held])];
  }
}

interface MiniRunner {
  x: number;
  lane: number;
  alive: boolean;
  score: number;
  tracked: boolean;
  keys: KeyId[];
  jumpUntil: number;
  punchUntil: number;
}

const PLAYERS = ["p1", "p2"] as const;
const KEYS_DECK: ReadonlyArray<{ key: KeyId; label: string }> = [
  { key: "Left", label: "LEAN LEFT" },
  { key: "Right", label: "LEAN RIGHT" },
  { key: "Up", label: "JUMP" },
  { key: "Down", label: "SQUAT" },
  { key: "Action", label: "PUNCH" },
];

/** Gesture-mapped keys drive a tiny endless runner (1P or 2P). */
export class Keys implements Mode {
  static readonly GESTURES = KEYS_DECK;

  static drawPreview(ctx: CanvasRenderingContext2D, key: KeyId): void {
    const { width, height } = ctx.canvas;
    const color = "#dbe5ed";
    DuelMotionArt.stage(ctx, 0, 0, width, height, color);
    const scale = 4;
    ctx.save();
    ctx.scale(scale, scale);
    Keys.drawGesture(ctx, width / (2 * scale), height / scale - 6, key, color, 1);
    ctx.restore();
  }

  readonly id = "keys" as const;
  readonly name = "Keys";
  readonly blurb = "Lean, jump, squat, punch map to keys and control mini-runners.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private solo = false;
  private hubs: Record<PlayerId, KeyGestureHub> = { p1: new KeyGestureHub(), p2: new KeyGestureHub() };
  private width = 0;
  private height = 0;
  private runners = Keys.freshRunners();
  private pits: Array<{ x: number; lane: number }> = [];
  private elapsed = 0;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private readonly durationMs = 45000;

  private static freshRunners(): Record<PlayerId, MiniRunner> {
    const create = (): MiniRunner => ({
      x: 0, lane: 1, alive: true, score: 0, tracked: false, keys: [], jumpUntil: 0, punchUntil: 0,
    });
    return { p1: create(), p2: create() };
  }

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.solo = ctx.solo === true;
    this.width = ctx.width;
    this.height = ctx.height;
    this.hubs = { p1: new KeyGestureHub(), p2: new KeyGestureHub() };
    this.runners = Keys.freshRunners();
    this.pits = [];
    this.elapsed = 0;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private get activePlayers(): readonly PlayerId[] {
    return this.solo ? ["p1"] : PLAYERS;
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[]): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    for (const id of this.activePlayers) {
      const sample = features.find((feature) => feature.player === id);
      this.sweat += (sample?.energy ?? 0) * (this.rules.speedMultiplier || 1);
      const f = sample?.limbDirections[8] ? sample : undefined;
      const r = this.runners[id];
      r.tracked = !!f;
      const keys = this.hubs[id].update(f, events, this.elapsed / 1000);
      r.keys = keys;
      if (!r.alive || !f) continue;
      r.lane = keys.includes("Left") ? 0 : keys.includes("Right") ? 2 : 1;
      if (keys.includes("Up")) {
        r.score += 5;
        r.jumpUntil = this.elapsed + 380;
      }
      if (keys.includes("Action")) {
        r.score += 8;
        r.punchUntil = this.elapsed + 220;
      }
      r.x += (dtMs / 1000) * 60;
      r.score += dtMs / 500;
    }

    if ((!this.solo || (this.runners.p1.tracked && this.runners.p1.alive)) &&
      Math.random() < 1 - Math.pow(1 - 0.015, dtMs / (1000 / 60))) {
      this.pits.push({
        x: Math.max(...this.activePlayers.map((id) => this.runners[id].x)) + 200,
        lane: Math.floor(Math.random() * 3),
      });
    }
    this.pits = this.pits.filter((p) => this.activePlayers.some((id) => this.runners[id].alive && p.x > this.runners[id].x - 100));
    for (const p of this.pits) {
      for (const id of this.activePlayers) {
        const r = this.runners[id];
        if (!r.alive) continue;
        if (Math.abs(p.x - r.x) < 40 && p.lane === r.lane) {
          r.alive = false;
          this.notable.push(`${id} hit a pit`);
        }
      }
    }

    if (this.elapsed >= this.durationMs) {
      this.finished = true;
      const { p1, p2 } = this.runners;
      const winner: PlayerId | "draw" = this.solo
        ? p1.score > 0 ? "p1" : "draw"
        : p1.score === p2.score ? "draw" : p1.score > p2.score ? "p1" : "p2";
      this.result = {
        winner,
        scores: { p1: Math.round(this.runners.p1.score), p2: Math.round(this.runners.p2.score) },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = 800;
    const h = 360;
    const lanes = [202, 262, 322];
    const column = this.solo ? w : w / 2;
    const remaining = Math.max(0, 1 - this.elapsed / this.durationMs);
    const seconds = Math.ceil(Math.max(0, this.durationMs - this.elapsed) / 1000);
    ctx.save();
    ctx.scale(this.width / w, this.height / h);
    ctx.fillStyle = "#11151f";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "left";
    ctx.font = CanvasFonts.title(17);
    ctx.fillStyle = "#edf0f4";
    ctx.fillText("GESTURE KEYS", 16, 28);
    ctx.textAlign = "right";
    ctx.fillText(`${seconds}s`, 783, 28);
    ctx.fillStyle = "#263344";
    ctx.fillRect(16, 37, 768, 4);
    ctx.fillStyle = "#adbecf";
    ctx.fillRect(16, 37, 768 * remaining, 4);

    this.activePlayers.forEach((id, i) => {
      const r = this.runners[id];
      const left = i * column;
      const color = i ? "#d1fa62" : "#ff9866";
      const x0 = left + 13;
      const x1 = left + column - 13;
      const jump = r.alive && r.tracked && this.elapsed < r.jumpUntil;
      const punch = r.alive && r.tracked && this.elapsed < r.punchUntil;
      const squat = r.alive && r.tracked && r.keys.includes("Down");
      ctx.textAlign = "left";
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.label(16);
      const status = !r.alive ? "  ·  OUT" : !r.tracked ? "  ·  STEP INTO FRAME" : "";
      ctx.fillText(`P${i + 1}  ·  ${Math.round(r.score)} PTS${status}`, x0, 61, column - 26);
      const slot = (column - 26) / KEYS_DECK.length;
      ctx.textAlign = "center";
      KEYS_DECK.forEach(({ key, label }, k) => {
        const active = r.alive && r.tracked && (r.keys.includes(key) ||
          (key === "Up" && jump) || (key === "Action" && punch));
        const x = x0 + k * slot;
        const middle = x + (slot - 4) / 2;
        const y = active ? 73 : 70;
        ctx.fillStyle = active ? color : "#232f3f";
        ctx.fillRect(x, y, slot - 4, 72);
        ctx.fillStyle = active ? "#22263a" : "#45586d";
        ctx.fillRect(x, y + 69, slot - 4, 3);
        const ink = active ? "#23243a" : "#dbe5ed";
        const phase = active ? 1 : 0.77 + 0.23 * Math.sin(this.elapsed / 330 + k * 0.85);
        Keys.drawGesture(ctx, middle - 13, y + 34, key, ink, phase);
        Keys.drawKeyCap(ctx, middle + 14, y + 16, key, active, color);
        ctx.fillStyle = ink;
        ctx.font = CanvasFonts.label(11);
        ctx.fillText(label, middle, y + 62, slot - 9);
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, 151, x1 - x0, 198);
      ctx.clip();
      ctx.fillStyle = "#192432";
      ctx.fillRect(x0, 151, x1 - x0, 198);
      const rx = left + 67;
      const scale = (x1 - rx - 11) / 220;
      lanes.forEach((y, lane) => {
        const selected = lane === r.lane && r.alive && r.tracked;
        ctx.fillStyle = selected ? "#324453" : "#243245";
        ctx.fillRect(x0, y - 24, x1 - x0, 42);
        ctx.fillStyle = selected ? color : "#586b79";
        ctx.fillRect(x0, y + 11, x1 - x0, 2);
        for (let x = x0 - (r.x * scale) % 41; x < x1; x += 41) ctx.fillRect(x, y + 16, 10, 2);
        ctx.fillStyle = selected ? color : "#718599";
        ctx.font = CanvasFonts.label(11);
        ctx.textAlign = "left";
        ctx.fillText(["L", "C", "R"][lane]!, x0 + 8, y);
      });
      for (const p of this.pits) {
        const x = rx + (p.x - r.x) * scale;
        const y = lanes[p.lane]!;
        if (x + 40 * scale < x0 || x - 40 * scale > x1) continue;
        Keys.drawPit(ctx, x - 40 * scale, y + 11, 80 * scale);
      }
      const jumpPhase = jump ? 1 - (r.jumpUntil - this.elapsed) / 380 : 0;
      const rise = 18 * Math.sin(Math.PI * jumpPhase);
      const floor = lanes[r.lane]! + 11;
      ctx.fillStyle = "#11151f";
      ctx.beginPath();
      ctx.ellipse(rx, floor + 1, 12 - rise / 4, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      const action = !r.alive || squat ? "Down" : punch ? "Action" : jump ? "Up" :
        r.keys.includes("Left") ? "Left" : r.keys.includes("Right") ? "Right" : null;
      const stride = r.alive && r.tracked ? Math.sin(r.x / 8) : 0;
      Keys.drawGesture(ctx, rx, floor - rise, action, r.alive && r.tracked ? color : "#8593a1", action ? 1 : stride, true);
      if (jump || punch) {
        const punchPhase = punch ? 1 - (r.punchUntil - this.elapsed) / 220 : 0;
        ctx.textAlign = "left";
        ctx.font = CanvasFonts.label(13);
        ctx.fillStyle = color;
        if (jump) ctx.fillText("+5", rx - 29, floor - 34 - 7 * jumpPhase);
        if (punch) {
          ctx.fillText("+8", rx + 21, floor - 26 - 12 * punchPhase);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(rx + 20, floor - rise - 19);
          ctx.lineTo(rx + 27 + punchPhase * 9, floor - rise - 19);
          ctx.moveTo(rx + 21, floor - rise - 14);
          ctx.lineTo(rx + 24 + punchPhase * 8, floor - rise - 14);
          ctx.stroke();
        }
      }
      ctx.restore();
    });
    ctx.restore();
  }

  private static drawKeyCap(ctx: CanvasRenderingContext2D, x: number, y: number, key: KeyId, active: boolean, color: string): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = active ? "#253145" : "#101722";
    ctx.beginPath();
    ctx.roundRect(-10, -10, 20, 20, 4);
    ctx.fill();
    ctx.strokeStyle = active ? color : "#75879c";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = active ? color : "#dbe5ed";
    ctx.fillRect(-6, 7, 12, 1);
    if (key === "Action") {
      ctx.fillRect(-1, -5, 2, 6);
      ctx.fillRect(-1, 3, 2, 2);
    } else {
      ctx.rotate(({ Right: 0, Down: Math.PI / 2, Left: Math.PI, Up: -Math.PI / 2 })[key]);
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.75;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.moveTo(0, -4);
      ctx.lineTo(4, 0);
      ctx.lineTo(0, 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Original articulated figures, shared by the input deck and the track avatar. */
  private static drawGesture(ctx: CanvasRenderingContext2D, x: number, y: number, key: KeyId | null,
    color: string, phase: number, runner = false): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(runner ? 1.15 : 1, runner ? 1.15 : 1);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = color;
    ctx.lineWidth = runner ? 3.5 : 2.5;
    const lean = key === "Left" ? -7 * phase : key === "Right" ? 7 * phase : 0;
    const squat = key === "Down";
    const punch = key === "Action";
    const jump = key === "Up";
    const lift = !runner && jump ? -3 * phase : 0;
    const hipY = (squat ? -5 - (1 - phase) * 5 : -11) + lift;
    const neckX = lean + (squat ? 3 : runner ? 2 : 0);
    const neckY = hipY - (squat ? 6 : 9);
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(neckX, neckY);
    for (const side of [-1, 1]) {
      const stride = runner && key === null ? side * phase : 0;
      ctx.moveTo(0, hipY);
      ctx.lineTo(side * (squat ? 7 : 4) + 4 * stride, hipY * 0.55);
      ctx.lineTo(side * 6 + 5 * stride, (jump && side > 0 ? -4 : -1) + lift - Math.max(0, stride) * 4);
      ctx.moveTo(neckX, neckY + 2);
      const handX = punch && side > 0 ? 8 + 7 * phase : side * (jump ? 10 : 7);
      ctx.lineTo(neckX + handX * 0.65 + side, neckY + (jump ? -4 : 6));
      ctx.lineTo(neckX + handX, neckY + (jump ? -8 : punch ? 3 : 8));
    }
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(neckX, neckY - 5, runner ? 4.5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (runner) {
      ctx.fillStyle = "#253145";
      ctx.fillRect(neckX, neckY - 7, 4, 2);
    }
    ctx.restore();
  }

  private static drawPit(ctx: CanvasRenderingContext2D, x: number, y: number, width: number): void {
    ctx.save();
    ctx.fillStyle = "#101722";
    ctx.fillRect(x, y - 3, width, 14);
    ctx.strokeStyle = "#ff8c96";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x + 5, y);
    for (let n = 5; n < width - 5; n += 7) {
      ctx.lineTo(x + Math.min(n + 3, width - 5), y + 4);
      ctx.lineTo(x + Math.min(n + 7, width - 5), y);
    }
    ctx.lineTo(x + width, y - 7);
    ctx.stroke();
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
    const p1 = Math.round(this.runners.p1.score);
    if (this.solo) return { p1, time: Math.max(0, this.durationMs - this.elapsed) };
    return { p1, p2: Math.round(this.runners.p2.score) };
  }

  destroy(): void {}
}
