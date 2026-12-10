import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

type KeyId = "Left" | "Right" | "Up" | "Down" | "Action";
type GesturePhase = "start" | "active" | "end" | null;

export interface MovementFeatures {
  lean: number;
  hipDrop: number;
  kneeBend: number;
  footLift: number;
  upwardSpeed: number;
  confidence: number;
}

export interface MovementResult {
  gesture: string;
  phase: GesturePhase;
  active: boolean;
  confidence: number;
}

export class MovementFeaturesAdapter {
  static fromPlayer(f: PlayerFeatures): MovementFeatures {
    const kneeBend = 180 - Math.min(f.leftKneeAngle, f.rightKneeAngle);
    return {
      lean: f.lean,
      hipDrop: f.hipDrop,
      kneeBend,
      footLift: Math.max(0, f.jumpSignal * 0.35),
      upwardSpeed: f.jumpSignal,
      confidence: Math.min(1, 0.5 + f.stillness * 0.5),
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
    const confidence = features?.confidence ?? 0;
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

export class JumpDetector {
  active = false;
  private groundSince: number | null = null;
  private lastGround: number | null = null;
  private armed = false;
  private started: number | null = null;
  private candidateSince: number | null = null;
  private landingSince: number | null = null;

  update(features: MovementFeatures | null, now: number): MovementResult {
    if (!features) {
      const was = this.active;
      this.reset();
      return { gesture: "jump", phase: was ? "end" : null, active: false, confidence: 0 };
    }
    const grounded = features.footLift < 0.035;
    let phase: GesturePhase = null;
    if (this.active) {
      if (grounded) {
        if (this.landingSince === null) this.landingSince = now;
      } else {
        this.landingSince = null;
      }
      if (
        (this.landingSince !== null && now - this.landingSince >= 0.08) ||
        (this.started !== null && now - this.started > 2)
      ) {
        this.active = false;
        this.armed = false;
        this.groundSince = null;
        phase = "end";
      } else {
        phase = "active";
      }
    } else {
      if (grounded) {
        if (this.groundSince === null) this.groundSince = now;
        this.lastGround = now;
        if (this.groundSince !== null && now - this.groundSince >= 0.2) this.armed = true;
      } else {
        this.groundSince = null;
      }
      const takeoff =
        this.armed &&
        this.lastGround !== null &&
        now - this.lastGround < 0.45 &&
        features.footLift > 0.055 &&
        features.hipDrop < -0.06 &&
        features.upwardSpeed > 0.25;
      if (takeoff) {
        if (this.candidateSince === null) this.candidateSince = now;
        if (now - this.candidateSince >= 0.035) {
          this.active = true;
          this.armed = false;
          this.started = now;
          this.landingSince = null;
          phase = "start";
        }
      } else {
        this.candidateSince = null;
      }
    }
    return { gesture: "jump", phase, active: this.active, confidence: features.confidence };
  }

  private reset(): void {
    this.active = false;
    this.groundSince = null;
    this.lastGround = null;
    this.armed = false;
    this.started = null;
    this.candidateSince = null;
    this.landingSince = null;
  }
}

export class CrouchDetector {
  active = false;
  private candidateSince: number | null = null;

  update(features: MovementFeatures | null, now: number, suppressed = false): MovementResult {
    let phase: GesturePhase = null;
    const confidence = features?.confidence ?? 0;
    if (!features || suppressed) {
      phase = this.active ? "end" : null;
      this.active = false;
      this.candidateSince = null;
    } else {
      const enter = features.hipDrop > 0.18 && features.kneeBend > 20 && features.footLift < 0.08;
      const leave = features.hipDrop < 0.1 || features.kneeBend < 12;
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
  private readonly jump = new JumpDetector();
  private readonly crouch = new CrouchDetector();
  private held = new Set<KeyId>();

  update(f: PlayerFeatures, events: PoseEvent[], nowSec: number): KeyId[] {
    const mf = MovementFeaturesAdapter.fromPlayer(f);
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
    const jumpEv = this.jump.update(mf, nowSec);
    push(jumpEv.gesture, jumpEv.phase);
    const crouchEv = this.crouch.update(mf, nowSec, mf.footLift > 0.05);
    push(crouchEv.gesture, crouchEv.phase);

    for (const e of events) {
      if (e.player === f.player && e.type === "punch") push("action", "start");
    }

    return [...new Set([...fired, ...this.held])];
  }
}

interface MiniRunner {
  x: number;
  lane: number;
  alive: boolean;
  score: number;
}

/** Gesture-mapped keys drive a tiny endless runner (1P or 2P). */
export class Keys implements Mode {
  readonly id = "keys" as const;
  readonly name = "Keys";
  readonly blurb = "Lean, jump, squat, punch map to keys and control mini-runners.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private hubs: Record<PlayerId, KeyGestureHub> = { p1: new KeyGestureHub(), p2: new KeyGestureHub() };
  private runners: Record<PlayerId, MiniRunner> = {
    p1: { x: 0, lane: 1, alive: true, score: 0 },
    p2: { x: 0, lane: 1, alive: true, score: 0 },
  };
  private flash: Record<PlayerId, KeyId[]> = { p1: [], p2: [] };
  private flashUntil = 0;
  private pits: Array<{ x: number; lane: number }> = [];
  private elapsed = 0;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private readonly durationMs = 45000;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.hubs = { p1: new KeyGestureHub(), p2: new KeyGestureHub() };
    this.runners = {
      p1: { x: 0, lane: 1, alive: true, score: 0 },
      p2: { x: 0, lane: 1, alive: true, score: 0 },
    };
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

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    const nowSec = performance.now() / 1000;

    for (const f of features) {
      const keys = this.hubs[f.player].update(f, events, nowSec);
      if (keys.length) {
        this.flash[f.player] = keys;
        this.flashUntil = performance.now() + 200;
      }
      const r = this.runners[f.player];
      if (!r.alive) continue;
      if (keys.includes("Left")) r.lane = Math.max(0, r.lane - 1);
      if (keys.includes("Right")) r.lane = Math.min(2, r.lane + 1);
      if (keys.includes("Up")) r.score += 5;
      if (keys.includes("Action")) r.score += 8;
      r.x += (dtMs / 1000) * 60;
      r.score += dtMs / 500;
    }

    if (Math.random() < 0.015) {
      this.pits.push({ x: Math.max(this.runners.p1.x, this.runners.p2.x) + 200, lane: Math.floor(Math.random() * 3) });
    }
    this.pits = this.pits.filter((p) => p.x > Math.min(this.runners.p1.x, this.runners.p2.x) - 100);
    for (const p of this.pits) {
      for (const id of ["p1", "p2"] as PlayerId[]) {
        const r = this.runners[id];
        if (!r.alive) continue;
        if (Math.abs(p.x - r.x) < 40 && p.lane === r.lane) r.alive = false;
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
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const lanes = [h * 0.45, h * 0.58, h * 0.71];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 88);

    const drawKeys = (pid: PlayerId, y: number) => {
      const labels: KeyId[] = ["Left", "Right", "Up", "Down", "Action"];
      const active = new Set(this.flash[pid]);
      labels.forEach((k, i) => {
        const on = performance.now() < this.flashUntil && active.has(k);
        ctx.fillStyle = on ? "#ff5a00" : "#333";
        ctx.fillRect(16 + i * 72, y, 64, 28);
        ctx.fillStyle = "#fff";
        ctx.font = CanvasFonts.hud(11);
        ctx.fillText(k === "Up" ? "Up/Space" : k, 20 + i * 72, y + 18);
      });
    };
    drawKeys("p1", 10);
    drawKeys("p2", 48);

    const drawRunner = (r: MiniRunner, color: string) => {
      const x = 80 + (r.x % 400);
      const y = lanes[r.lane] ?? lanes[1]!;
      ctx.fillStyle = r.alive ? color : "#444";
      ctx.fillRect(x, y, 24, 24);
    };
    drawRunner(this.runners.p1, "#ff5a00");
    drawRunner(this.runners.p2, "#c8ff00");

    for (const p of this.pits) {
      const x = 80 + ((p.x - this.runners.p1.x) % 400);
      if (x < 0 || x > w) continue;
      ctx.fillStyle = "#000";
      ctx.fillRect(x, lanes[p.lane]! + 20, 36, 8);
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
    return { p1: Math.round(this.runners.p1.score), p2: Math.round(this.runners.p2.score) };
  }

  destroy(): void {}
}