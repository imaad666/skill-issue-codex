import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import { Mode, ModeContext, ModeResult } from "./Mode";

type Action = "crouch" | "run" | "jump" | "idle";
type Obstacle = "bar" | "block";
const PLAYERS = ["p1", "p2"] as const;

/** Require changing leg drive, paired with arm drive or a supported climber stance. */
export class ActionClassifier {
  private lastLeg = 0;
  private lastStrideAt = -Infinity;
  private runningUntil = 0;
  private lastArmAt = -Infinity;
  private crouching = false;

  update(f: PlayerFeatures, jumped: boolean, now: number): Action {
    const { leftKneeAngle: left, rightKneeAngle: right } = f;
    const [leftArm, , rightArm, , , , , , torso] = f.limbDirections;
    const supported = !!leftArm && !!rightArm && !!torso &&
      f.leftElbowAngle > 160 && f.rightElbowAngle > 160 &&
      Math.abs(torso.x) > 0.65 && leftArm.y > 0.6 && rightArm.y > 0.6;
    const kneeLimit = this.crouching ? 140 : 120;
    this.crouching = !supported && left < kneeLimit && right < kneeLimit;
    if (jumped && !this.crouching) return "jump";
    if (this.crouching) {
      this.resetStride();
      return "crouch";
    }

    if (Math.max(f.leftWristSpeed, f.rightWristSpeed) > 1) this.lastArmAt = now;
    const leg = Math.abs(left - right) > 15 && (supported || Math.max(left, right) >= 130)
      ? Math.sign(left - right) : 0;
    if (leg && leg !== this.lastLeg) {
      if (this.lastLeg && now - this.lastStrideAt <= 850 && (supported || now - this.lastArmAt <= 200)) {
        this.runningUntil = now + 550;
      }
      this.lastLeg = leg;
      this.lastStrideAt = now;
    }
    return now < this.runningUntil ? "run" : "idle";
  }

  reset(): void {
    this.crouching = false;
    this.resetStride();
  }

  private resetStride(): void {
    this.lastLeg = 0;
    this.lastStrideAt = this.lastArmAt = -Infinity;
    this.runningUntil = 0;
  }
}

interface Avatar {
  x: number;
  y: number;
  vy: number;
  action: Action;
  alive: boolean;
  tracked: boolean;
  distance: number;
  lastJumpEvent: number;
}

/** Co-op side-scroller: clear the course together for 45 seconds. */
export class Platformer implements Mode {
  readonly id = "platformer" as const;
  readonly name = "Platformer";
  readonly blurb = "Run in place, crouch under bars, and jump blocks. Both players must survive.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };
  private static readonly durationMs = 45000;
  private static readonly startX = 120;
  private static readonly playerWidth = 28;
  private static readonly obstacleWidth = 40;
  private rules!: RuleCard;
  private width = 0;
  private height = 0;
  private avatars = Platformer.freshAvatars();
  private classifiers = { p1: new ActionClassifier(), p2: new ActionClassifier() };
  private obstacleX = 0;
  private obstacle: Obstacle = "bar";
  private elapsed = 0;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;

  private static freshAvatars(): Record<PlayerId, Avatar> {
    const create = (): Avatar => ({
      x: Platformer.startX, y: 0, vy: 0, action: "idle", alive: true,
      tracked: false, distance: 0, lastJumpEvent: -Infinity,
    });
    return { p1: create(), p2: create() };
  }

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.width = ctx.width;
    this.height = ctx.height;
    this.elapsed = 0;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
    this.avatars = Platformer.freshAvatars();
    this.classifiers = { p1: new ActionClassifier(), p2: new ActionClassifier() };
    this.spawnObstacle();
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private spawnObstacle(): void {
    this.obstacleX = 700 + Math.random() * 100;
    this.obstacle = Math.random() > 0.45 ? "bar" : "block";
  }

  private obstacleBounds(): [bottom: number, top: number] {
    return this.obstacle === "bar" ? [27, 64] : [0, 29];
  }

  private static avatarHeight(a: Avatar): number {
    return a.action === "crouch" && a.y === 0 ? 22 : 40;
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[]): void {
    if (this.result) return;
    const dt = Math.min(dtMs, Platformer.durationMs - this.elapsed);
    const sec = dt / 1000;
    this.elapsed += dt;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    this.obstacleX -= 140 * sec;
    const [bottom, top] = this.obstacleBounds();

    for (const id of PLAYERS) {
      const a = this.avatars[id];
      const f = features.find((feature) => feature.player === id && feature.legs.left && feature.legs.right);
      a.tracked = !!f;
      if (!a.alive) continue;
      const jump = events.find((e) => e.player === id && e.type === "jump" && e.timestampMs > a.lastJumpEvent);
      if (jump) a.lastJumpEvent = jump.timestampMs;
      const classifier = this.classifiers[id];
      if (!f) classifier.reset();
      a.action = f ? classifier.update(f, !!jump, this.elapsed) : "idle";
      if (a.action === "run") {
        a.distance += sec * 2.2;
        a.x = Math.min(280, a.x + sec * 40);
      } else if (a.action === "crouch") {
        a.distance += sec * 0.9;
      }
      if (a.action === "jump" && a.y === 0) a.vy = 315;
      a.y = Math.max(0, a.y + a.vy * sec - 350 * sec * sec);
      a.vy = a.y > 0 ? a.vy - 700 * sec : 0;

      const overlapX = a.x < this.obstacleX + Platformer.obstacleWidth &&
        a.x + Platformer.playerWidth > this.obstacleX;
      if (overlapX && a.y < top && a.y + Platformer.avatarHeight(a) > bottom) {
        a.alive = false;
        this.notable.push(`${id} hit ${this.obstacle}`);
      }
    }
    if (this.obstacleX < -Platformer.obstacleWidth) this.spawnObstacle();
    if (PLAYERS.every((id) => !this.avatars[id].alive) || this.elapsed >= Platformer.durationMs) {
      this.result = {
        winner: PLAYERS.every((id) => this.avatars[id].alive) ? "coop" : "draw",
        scores: { p1: Math.round(this.avatars.p1.distance), p2: Math.round(this.avatars.p2.distance) },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const [bottom, top] = this.obstacleBounds();
    const prompt = this.obstacle === "bar" ? "↓  CROUCH UNDER BAR" : "↑  JUMP OVER BLOCK";
    ctx.save();
    ctx.fillStyle = "#14151c";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(23);
    ctx.fillText(prompt, w / 2, 38);
    ctx.font = CanvasFonts.label(18);
    ctx.fillText(`Run in place to build distance  ·  ${this.secondsLeft()}s left`, w / 2, 65);

    PLAYERS.forEach((id, i) => {
      const a = this.avatars[id];
      const color = i === 0 ? "#ff9866" : "#d1fa62";
      const floor = h * (i === 0 ? 0.55 : 0.91);
      const status = !a.alive ? "OUT" : !a.tracked ? "STEP INTO FRAME" :
        a.y > 0 ? "↑ JUMPING" : a.action === "crouch" ? "↓ CROUCHING" : a.action === "run" ? "→ RUNNING" : "READY";
      ctx.textAlign = "left";
      ctx.font = CanvasFonts.label(18);
      ctx.fillStyle = color;
      ctx.fillText(`P${i + 1}  ·  ${a.distance.toFixed(1)} m  ·  ${status}`, 18, floor - 80);
      ctx.fillStyle = "#3e4253";
      ctx.fillRect(0, floor, w, 4);
      ctx.fillStyle = a.alive ? color : "#696c78";
      const height = Platformer.avatarHeight(a);
      ctx.fillRect(a.x, floor - a.y - height, Platformer.playerWidth, height);
      const ox = Math.min(w - Platformer.obstacleWidth, this.obstacleX);
      const clearance = this.obstacleX - a.x - Platformer.playerWidth;
      const actNow = a.alive && (this.obstacle === "bar" ? clearance <= 55 : clearance <= 34) &&
        this.obstacleX + Platformer.obstacleWidth > a.x;
      ctx.fillStyle = actNow ? "#ffcf6a" : "#f4f4f0";
      if (this.obstacleX < w) ctx.fillRect(ox, floor - top, Platformer.obstacleWidth, top - bottom);
      if (actNow || this.obstacleX > w - Platformer.obstacleWidth) {
        ctx.textAlign = "right";
        ctx.fillText(actNow ? this.obstacle === "bar" ? "↓ DUCK NOW" : "↑ JUMP NOW" : "‹ INCOMING", w - 18, floor - 43);
      }
    });
    ctx.restore();
  }

  private secondsLeft(): number {
    return Math.max(0, Math.ceil((Platformer.durationMs - this.elapsed) / 1000));
  }

  isFinished(): boolean {
    return this.result !== null;
  }

  getResult(): ModeResult {
    return this.result ?? { winner: "draw", scores: { p1: 0, p2: 0 }, notable: [], sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    return {
      p1dist: `${this.avatars.p1.distance.toFixed(1)} m`,
      p2dist: `${this.avatars.p2.distance.toFixed(1)} m`,
      time: `${this.secondsLeft()}s`,
    };
  }

  destroy(): void {}
}
