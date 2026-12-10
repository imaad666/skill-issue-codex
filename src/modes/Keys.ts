import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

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

/** Gesture-mapped keys drive a tiny endless runner (1P or 2P). */
export class Keys implements Mode {
  readonly id = "keys" as const;
  readonly name = "Keys";
  readonly blurb = "Lean, jump, squat, punch map to keys and control mini-runners.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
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

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[]): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    for (const id of PLAYERS) {
      const f = features.find((feature) => feature.player === id && feature.limbDirections[8]);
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

    if (Math.random() < 1 - Math.pow(1 - 0.015, dtMs / (1000 / 60))) {
      this.pits.push({ x: Math.max(this.runners.p1.x, this.runners.p2.x) + 200, lane: Math.floor(Math.random() * 3) });
    }
    this.pits = this.pits.filter((p) => PLAYERS.some((id) => this.runners[id].alive && p.x > this.runners[id].x - 100));
    for (const p of this.pits) {
      for (const id of PLAYERS) {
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
      const winner: PlayerId | "draw" =
        this.runners.p1.score === this.runners.p2.score
          ? "draw"
          : this.runners.p1.score > this.runners.p2.score
            ? "p1"
            : "p2";
      this.result = {
        winner,
        scores: { p1: Math.round(this.runners.p1.score), p2: Math.round(this.runners.p2.score) },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const lanes = [h * 0.5, h * 0.68, h * 0.86];
    const half = w / 2;
    ctx.save();
    ctx.fillStyle = "#14151c";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(20);
    ctx.fillText(`LEAN TO DODGE PITS  ·  ${Math.max(0, Math.ceil((this.durationMs - this.elapsed) / 1000))}s`, w / 2, 29);
    ctx.font = CanvasFonts.label(17);
    ctx.fillText("Jump and punch for points", w / 2, 53);
    const controls: [KeyId, string, string][] = [
      ["Left", "←", "Lean"], ["Right", "→", "Lean"], ["Up", "↑", "Jump"],
      ["Down", "↓", "Squat"], ["Action", "!", "Punch"],
    ];

    PLAYERS.forEach((id, i) => {
      const r = this.runners[id];
      const left = i * half;
      const color = i ? "#d1fa62" : "#ff9866";
      ctx.textAlign = "left";
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.label(18);
      const status = !r.alive ? "  ·  OUT" : !r.tracked ? "  ·  STEP INTO FRAME" : "";
      ctx.fillText(`P${i + 1}  ·  ${Math.round(r.score)} PTS${status}`, left + 14, 82, half - 28);
      const slot = (half - 28) / controls.length;
      ctx.textAlign = "center";
      controls.forEach(([key, symbol, caption], k) => {
        const active = r.alive && r.tracked && (r.keys.includes(key) ||
          (key === "Up" && this.elapsed < r.jumpUntil) ||
          (key === "Action" && this.elapsed < r.punchUntil));
        const x = left + 14 + k * slot;
        ctx.fillStyle = active ? color : "#282b38";
        ctx.fillRect(x, 94, slot - 5, 46);
        ctx.fillStyle = active ? "#14151c" : "#f4f4f0";
        ctx.font = CanvasFonts.label(20);
        ctx.fillText(symbol, x + (slot - 5) / 2, 114);
        ctx.font = CanvasFonts.label(13);
        ctx.fillText(caption, x + (slot - 5) / 2, 132, slot - 8);
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(left + 12, 150, half - 24, h - 150);
      ctx.clip();
      lanes.forEach((y) => {
        ctx.fillStyle = "#272a36";
        ctx.fillRect(left + 12, y - 13, half - 24, 34);
      });
      const rx = left + 55;
      const scale = (half - 82) / 220;
      for (const p of this.pits) {
        const x = rx + (p.x - r.x) * scale;
        const y = lanes[p.lane]!;
        if (x + 40 * scale < left + 12 || x - 40 * scale > left + half - 12) continue;
        ctx.fillStyle = "#f46d83";
        ctx.fillRect(x - 40 * scale, y + 12, 80 * scale, 9);
      }
      const rise = this.elapsed < r.jumpUntil ? 22 * Math.sin(Math.PI * (r.jumpUntil - this.elapsed) / 380) : 0;
      const body = r.keys.includes("Down") ? 14 : 25;
      const y = lanes[r.lane]! - rise;
      ctx.fillStyle = r.alive ? color : "#696c78";
      ctx.fillRect(rx - 12, y + 10 - body, 24, body);
      if (this.elapsed < r.punchUntil) ctx.fillRect(rx + 12, y - 5, 12, 7);
      ctx.restore();
    });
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
    return { p1: Math.round(this.runners.p1.score), p2: Math.round(this.runners.p2.score) };
  }

  destroy(): void {}
}
