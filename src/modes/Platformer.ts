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

/** Side-scroller: clear the course alone or together for 45 seconds. */
export class Platformer implements Mode {
  readonly id = "platformer" as const;
  readonly name = "Platformer";
  readonly blurb = "Run in place, crouch under bars, and jump over blocks.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };
  private static readonly durationMs = 45000;
  private static readonly startX = 120;
  private static readonly playerWidth = 28;
  private static readonly obstacleWidth = 40;
  private static readonly hitCue = { bar: 55, block: 34 };
  private rules!: RuleCard;
  private solo = false;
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
    this.solo = ctx.solo === true;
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

  private get activePlayers(): readonly PlayerId[] {
    return this.solo ? ["p1"] : PLAYERS;
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[]): void {
    if (this.result) return;
    const dt = Math.min(dtMs, Platformer.durationMs - this.elapsed);
    const sec = dt / 1000;
    this.elapsed += dt;
    this.obstacleX -= 140 * sec;
    const [bottom, top] = this.obstacleBounds();

    for (const id of this.activePlayers) {
      const sample = features.find((feature) => feature.player === id);
      this.sweat += (sample?.energy ?? 0) * (this.rules.speedMultiplier || 1);
      const a = this.avatars[id];
      const f = sample?.legs.left && sample.legs.right ? sample : undefined;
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
    if (this.activePlayers.every((id) => !this.avatars[id].alive) || this.elapsed >= Platformer.durationMs) {
      this.result = {
        winner: this.activePlayers.every((id) => this.avatars[id].alive) ? (this.solo ? "p1" : "coop") : "draw",
        scores: { p1: Math.round(this.avatars.p1.distance), p2: Math.round(this.avatars.p2.distance) },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = 800;
    const h = 360;
    const [bottom, top] = this.obstacleBounds();
    const danger = "#ffcb71";
    ctx.save();
    ctx.scale(this.width / w, this.height / h);
    ctx.fillStyle = "#11151f";
    ctx.fillRect(0, 0, w, h);
    this.drawLesson(ctx);
    this.activePlayers.forEach((id, i) => {
      const a = this.avatars[id];
      const color = i === 0 ? "#ff9866" : "#d1fa62";
      const floor = this.solo ? 316 : 190 + i * 147;
      const laneTop = i === 0 ? 82 : 224;
      const status = !a.alive ? "OUT" : !a.tracked ? "STEP INTO FRAME" : a.y > 0 ? "JUMP" :
        a.action === "crouch" ? "CROUCH" : a.action === "run" ? "RUN" : "READY";
      const clearance = this.obstacleX - a.x - Platformer.playerWidth;
      const upcoming = a.alive && this.obstacleX + Platformer.obstacleWidth > a.x;
      const actNow = upcoming && a.tracked && clearance <= Platformer.hitCue[this.obstacle];

      ctx.save();
      ctx.beginPath();
      ctx.rect(12, laneTop, 776, floor + 18 - laneTop);
      ctx.clip();
      this.drawTrack(ctx, floor, laneTop, color);

      const ox = Math.min(w - 53, this.obstacleX);
      Platformer.drawHazard(ctx, ox, floor, this.obstacle, top, bottom,
        actNow ? danger : "#acc1d1");
      if (upcoming) {
        const arrowY = Math.max(laneTop + 15, floor - top - 34);
        ctx.strokeStyle = actNow ? danger : "#66798b";
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(ox + 20, floor - top - 5);
        ctx.lineTo(ox + 20, arrowY + 9);
        ctx.stroke();
        ctx.setLineDash([]);
        Platformer.drawArrow(ctx, ox + 20, arrowY, this.obstacle === "bar" ? 1 : -1, actNow ? danger : "#acc1d1");
      }

      ctx.fillStyle = "#141823";
      ctx.beginPath();
      ctx.ellipse(a.x + 14, floor + 2, Math.max(5, 16 - a.y / 9), 4, 0, 0, Math.PI * 2);
      ctx.fill();
      const action = a.y > 0 ? "jump" : a.action === "jump" ? "idle" : a.action;
      Platformer.drawRunner(ctx, a.x + 14, floor - a.y, a.alive && a.tracked ? color : "#8796a4",
        a.alive ? action : "crouch", this.elapsed, 1);

      ctx.textAlign = "left";
      ctx.font = CanvasFonts.label(17);
      ctx.fillStyle = color;
      ctx.fillText(`P${i + 1}  ·  ${a.distance.toFixed(1)} m`, 27, laneTop + 24);
      ctx.font = CanvasFonts.label(13);
      ctx.fillStyle = "#d1dae3";
      ctx.fillText(status, 27, laneTop + 42);

      if (upcoming && a.tracked) {
        const meter = Math.min(1, Math.max(0, 1 - (clearance - Platformer.hitCue[this.obstacle]) / 480));
        ctx.fillStyle = "#27374a";
        ctx.fillRect(584, laneTop + 17, 182, 7);
        ctx.fillStyle = actNow ? danger : "#869eaf";
        ctx.fillRect(584, laneTop + 17, 182 * meter, 7);
        ctx.textAlign = "right";
        ctx.fillText(actNow ? (this.obstacle === "bar" ? "CROUCH NOW" : "JUMP NOW") : "APPROACH", 766, laneTop + 42);
      }
      ctx.restore();
    });
    ctx.restore();
  }

  private drawLesson(ctx: CanvasRenderingContext2D): void {
    const color = "#ffcb71";
    const t = (this.elapsed % 1900) / 1900;
    ctx.fillStyle = "#1c2836";
    ctx.fillRect(12, 12, 252, 60);
    ctx.fillRect(272, 12, 390, 60);
    ctx.fillRect(670, 12, 118, 60);
    ctx.textAlign = "left";
    ctx.font = CanvasFonts.title(16);
    ctx.fillStyle = "#ebf0f3";
    ctx.fillText("RUN", 33, 37);
    ctx.fillText(this.obstacle === "bar" ? "CROUCH" : "JUMP", 293, 37);
    ctx.font = CanvasFonts.label(12);
    ctx.fillStyle = "#acc1d1";
    ctx.fillText("IN PLACE", 33, 55);
    ctx.fillText(this.obstacle === "bar" ? "UNDER THE BAR" : "OVER THE BLOCK", 293, 55);

    ctx.fillStyle = "#455668";
    ctx.fillRect(112, 62, 134, 2);
    ctx.fillRect(464, 62, 178, 2);
    Platformer.drawRunner(ctx, 176, 62, "#ff9866", "run", this.elapsed, 1.12);
    for (let i = 0; i < 5; i++) {
      const x = 114 + ((i * 27 + 27 - (this.elapsed / 13) % 27) % 135);
      ctx.fillRect(x, 66, 11, 2);
    }

    const bar = this.obstacle === "bar";
    const x = 477 + 157 * t;
    const sliding = bar && x > 531 && x < 608;
    const rise = !bar && t > 0.12 && t < 0.98 ? 23 * Math.sin(Math.PI * (t - 0.12) / 0.86) : 0;
    ctx.save();
    ctx.translate(554, 62);
    ctx.scale(0.66, 0.66);
    Platformer.drawHazard(ctx, 0, 0, this.obstacle, bar ? 54 : 29, bar ? 27 : 0, color);
    ctx.restore();
    Platformer.drawRunner(ctx, x, 62 - rise, color,
      sliding ? "crouch" : rise > 0 ? "jump" : "run", this.elapsed, 0.66);
    ctx.fillStyle = "#ebf0f3";
    ctx.textAlign = "center";
    ctx.font = CanvasFonts.title(23);
    ctx.fillText(`${this.secondsLeft()}s`, 729, 47);
    ctx.fillStyle = "#455668";
    ctx.fillRect(686, 58, 86, 3);
    ctx.fillStyle = color;
    ctx.fillRect(686, 58, 86 * (1 - this.elapsed / Platformer.durationMs), 3);
  }

  private drawTrack(ctx: CanvasRenderingContext2D, floor: number, top: number, color: string): void {
    ctx.fillStyle = "#1a2533";
    ctx.fillRect(12, top, 776, floor - top + 18);
    const drift = this.elapsed * 0.022 % 77;
    for (let i = -1; i < 11; i++) {
      const x = 32 + i * 77 - drift;
      const height = 19 + ((i + 1) % 4) * 14;
      ctx.fillStyle = "#223143";
      ctx.fillRect(x, floor - height, 58, height);
      ctx.fillStyle = "#2a3b4c";
      ctx.fillRect(x + 5, floor - height + 6, 42, 2);
    }
    ctx.fillStyle = "#354657";
    ctx.fillRect(12, floor, 776, 17);
    ctx.fillStyle = "#8399aa";
    ctx.fillRect(12, floor, 776, 2);
    ctx.fillStyle = color;
    for (let x = 20 - this.elapsed * 0.14 % 44; x < 788; x += 44) ctx.fillRect(x, floor + 9, 12, 2);
  }

  private static drawRunner(ctx: CanvasRenderingContext2D, x: number, y: number, color: string,
    action: Action, elapsed: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    const stride = action === "run" ? Math.sin(elapsed / 73) : 0;
    const crouch = action === "crouch";
    const jump = action === "jump";
    const hipY = crouch ? -9 : jump ? -18 : -16 - Math.abs(stride) * 2;
    const shoulderX = crouch ? 4 : action === "idle" ? 0 : 3;
    const shoulderY = crouch ? -14 : hipY - 13;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const side of [-1, 1]) {
      const drive = side * stride;
      const footX = crouch ? side * 8 : jump ? side * 6 : side * 3 + 8 * drive;
      const footY = crouch ? -2 : jump ? -4 - (side + 1) * 1.5 : -2 - Math.max(0, drive) * 8;
      ctx.strokeStyle = side === -1 ? "#7b8fa2" : color;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-2, hipY);
      ctx.lineTo(crouch ? 6 : 2 + 7 * drive, hipY * 0.57);
      ctx.lineTo(footX, footY);
      ctx.stroke();
      ctx.strokeStyle = side === -1 ? "#a7b9c8" : "#f1f4e9";
      ctx.beginPath();
      ctx.moveTo(footX - 1, footY);
      ctx.lineTo(footX + 4, footY);
      ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-2, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY + 1);
    ctx.lineTo(shoulderX - 4 - 6 * stride, shoulderY + 7);
    ctx.lineTo(shoulderX + 2 - 7 * stride, shoulderY + (jump ? 1 : 5));
    ctx.stroke();
    const headX = shoulderX + 3;
    const headY = shoulderY - (crouch ? 3 : 5);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(headX - 5, headY - 5, 11, 10, 3);
    ctx.fill();
    ctx.fillStyle = "#213046";
    ctx.fillRect(headX, headY - 2, 7, 4);
    ctx.fillStyle = "#f3f4ea";
    ctx.fillRect(headX + 3, headY - 1, 2, 1);
    ctx.restore();
  }

  private static drawHazard(ctx: CanvasRenderingContext2D, x: number, floor: number, type: Obstacle,
    top: number, bottom: number, color: string): void {
    const y = floor - top;
    const height = top - bottom;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.roundRect(0, 0, Platformer.obstacleWidth, height, 3);
    ctx.fillStyle = "#263344";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, Platformer.obstacleWidth, 6);
    ctx.fillRect(0, height - 5, Platformer.obstacleWidth, 5);
    if (type === "bar") {
      ctx.lineWidth = 3;
      for (let i = -1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 12, height);
        ctx.lineTo(i * 12 + 21, 0);
        ctx.stroke();
      }
    } else {
      ctx.strokeRect(7, 10, 26, height - 18);
      ctx.fillRect(11, 14, 3, 3);
      ctx.fillRect(26, 14, 3, 3);
    }
    ctx.restore();
  }

  private static drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, direction: number, color: string): void {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 7 * direction);
    ctx.lineTo(x, y + 6 * direction);
    ctx.moveTo(x - 5, y + 1 * direction);
    ctx.lineTo(x, y + 6 * direction);
    ctx.lineTo(x + 5, y + 1 * direction);
    ctx.stroke();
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
    const p1dist = `${this.avatars.p1.distance.toFixed(1)} m`;
    if (this.solo) return { p1dist, time: `${this.secondsLeft()}s` };
    return {
      p1dist,
      p2dist: `${this.avatars.p2.distance.toFixed(1)} m`,
      time: `${this.secondsLeft()}s`,
    };
  }

  destroy(): void {}
}
