import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

type StageId = "Stage1" | "Stage2" | "Stage3";
type Lane = 0 | 1 | 2;

/**
 * Unified input contract: vision and keys both produce these.
 * Game code only reads them.
 */
export type RunnerInputEvent =
  | { player: "runner"; action: "left" | "center" | "right" | "jump" }
  | { player: "saboteur"; action: "aim"; lane: Lane }
  | { player: "saboteur"; action: "fire" };

interface Obstacle {
  lane: Lane;
  x: number;
  warningUntil: number;
  jumpable: boolean;
}

const PICKUPS = {
  "guard-charge": { label: "GUARD CHARGE", effect: "Blocks one hit", duration: 8000 },
  "time-slip": { label: "TIME SLIP", effect: "Slows the track", duration: 4000 },
  "score-boost": { label: "SCORE BOOST", effect: "Doubles distance score", duration: 6000 },
  "clear-wave": { label: "CLEAR WAVE", effect: "Clears hazards", duration: 0 },
  "hazard-delay": { label: "HAZARD DELAY", effect: "Spaces out hazards", duration: 8000 },
} as const;
type PickupKind = keyof typeof PICKUPS;
type Pickup = { kind: PickupKind; lane: Lane; x: number };
type CourseCue = { at: number; lane: number; x: number; color: string; label?: string; pickupIntercept?: boolean };

/** Exact critically damped spring and parabolic jump from the source runner motion. */
class RunnerSpring {
  velocity = 0;

  constructor(public value: number, public target: number, private omega: number) {}

  step(dt: number): void {
    const w = this.omega;
    const x0 = this.value - this.target;
    const v0 = this.velocity;
    const e = Math.exp(-w * dt);
    const c = v0 + w * x0;
    this.value = this.target + (x0 + c * dt) * e;
    this.velocity = (v0 - w * c * dt) * e;
  }

  static jumpHeight(p: number): number {
    return p <= 0 || p >= 1 ? 0 : 4 * p * (1 - p);
  }
}

/** Source pickup bag: shuffle full cycles, open with the two newer kinds, prevent boundary repeats. */
class PickupBag {
  private bag: PickupKind[] = [];
  private first = true;
  private last?: PickupKind;

  next(): PickupKind {
    if (!this.bag.length) {
      this.bag = Object.keys(PICKUPS) as PickupKind[];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j]!, this.bag[i]!];
      }
      if (this.first) {
        const opens = (kind: PickupKind) => kind === "clear-wave" || kind === "hazard-delay";
        this.bag = [...this.bag.filter(opens), ...this.bag.filter((kind) => !opens(kind))];
        this.first = false;
      } else if (this.bag[0] === this.last) {
        [this.bag[0], this.bag[1]] = [this.bag[1]!, this.bag[0]!];
      }
    }
    this.last = this.bag.shift()!;
    return this.last;
  }
}

/** Canvas port of the layered procedural runner tile, rolling markings, and speed streaks. */
class RunnerTrack {
  private static readonly TILE = 256;
  private static readonly PALETTES = [
    [0x151724, 0x232d40],
    [0x1a1726, 0x3a263a],
    [0x291923, 0x472335],
  ] as const;

  private static mix(a: number, b: number, t: number): string {
    const ch = (shift: number) =>
      Math.round(((a >> shift) & 0xff) + (((b >> shift) & 0xff) - ((a >> shift) & 0xff)) * t);
    return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
  }

  static draw(ctx: CanvasRenderingContext2D, w: number, h: number, distance: number, elapsed: number, speed: number): void {
    const leg = Math.min(2, Math.floor(elapsed / 20000));
    const a = RunnerTrack.PALETTES[Math.max(0, leg - 1)]!;
    const b = RunnerTrack.PALETTES[leg]!;
    const t = Math.min(1, (elapsed - leg * 20000) / 1100);
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, RunnerTrack.mix(a[0], b[0], t));
    gradient.addColorStop(1, RunnerTrack.mix(a[1], b[1], t));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    const scale = Math.min(1, w / 625);
    for (const lane of [0, 1, 2]) {
      const x = RunnerTrack.laneX(w, lane);
      for (const [halfWidth, color] of [[62, "#1b2030"], [55, "#2a334a"], [38, "#36425b"], [21, "#3f4c67"]] as const) {
        ctx.fillStyle = color;
        ctx.fillRect(x - halfWidth * scale, 0, halfWidth * scale * 2, h);
      }
      for (let y = distance % RunnerTrack.TILE - RunnerTrack.TILE; y < h; y += RunnerTrack.TILE) {
        for (let k = 0; k < RunnerTrack.TILE; k += 8) {
          ctx.fillStyle = "#62728f";
          ctx.beginPath();
          ctx.arc(x + Math.sin(k / RunnerTrack.TILE * Math.PI * 2) * 40 * scale, y + k, 2.4 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        for (const [mark, dir] of [[64, -1], [192, 1]] as const) {
          ctx.fillStyle = "#495b77";
          ctx.beginPath();
          ctx.ellipse(x + dir * 44 * scale, y + mark, 20 * scale, 7, dir * 0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#8294b2";
          ctx.beginPath();
          ctx.moveTo(x, y + mark + 10);
          ctx.lineTo(x + dir * 59 * scale, y + mark - 3);
          ctx.stroke();
        }
        ctx.strokeStyle = "#a0adca";
        ctx.strokeRect(x - 7 * scale, y + 120, 14 * scale, 14);
        ctx.fillStyle = "#a0adca";
        ctx.fillRect(x - scale, y + 117, 2 * scale, 20);
        ctx.fillRect(x - 10 * scale, y + 126, 20 * scale, 2);
      }
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, (speed - 180) / 105)) * .22;
    ctx.fillStyle = "#f4f4f0";
    for (let i = 0; i < 14; i++) {
      ctx.fillRect(w * (0.2 + (i * 193 % 607) / 1000), (i * 137 + distance * 1.7) % (h + 78) - 78, 2, 50);
    }
    ctx.globalAlpha = 1;
  }

  static laneX(width: number, lane: number): number {
    return width * (.5 + (lane - 1) * .22);
  }
}

export class Runner implements Mode {
  readonly id = "runner" as const;
  readonly name = "Runner";
  readonly blurb = "P1 runs and dodges. P2 punches to grab pickups or place obstacles.";
  readonly players = 2 as const;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private solo = false;
  private stage: StageId = "Stage1";
  private width = 0;
  private height = 0;
  private lane = new RunnerSpring(1, 1, 24);
  private aimLane: Lane = 1;
  private aimMarker = new RunnerSpring(1, 1, 19);
  private tracked = { p1: false, p2: false };
  private jumpUntil = 0;
  private lastJumpMs = -Infinity;
  private hitUntil = 0;
  private runnerX = 0;
  private items = 0;
  private intercepted = 0;
  private pickup: Pickup | null = null;
  private bag = new PickupBag();
  private nextPickupAt = 0;
  private powers = new Map<PickupKind, number>();
  private images = new Map<PickupKind, HTMLImageElement>();
  private nextCourseAt = 0;
  private courseIndex = 0;
  private runMs = 0;
  private speed = 0;
  private scoreDistance = 0;
  private bonus = 0;
  private cues: CourseCue[] = [];
  private casts = 0;
  private saboteurHits = 0;
  private obstacles: Obstacle[] = [];
  private elapsed = 0;
  private finished = false;
  private notable: string[] = [];
  private sweat = 0;
  private readonly durationMs = 60000;
  private lastPunchMs = -Infinity;
  private lastPunchTimestamp = -Infinity;
  private static readonly JUMP_MS = 550;
  private static readonly PICKUP_POINTS = 50;
  private static readonly HIT_POINTS = 30;
  private static readonly AIM_Y = .57;
  private static readonly AIM_DISTANCE = (.8 - Runner.AIM_Y) * 350 / .72;

  static guideMarkup(): string {
    return `<div class="cal-pickups">${
      (Object.keys(PICKUPS) as PickupKind[]).map((kind) =>
        `<figure style="margin:0;text-align:center"><img width="44" height="44" src="${Runner.pickupUrl(kind)}" alt="" style="image-rendering:pixelated;display:block;margin:auto"><figcaption>${PICKUPS[kind].effect}</figcaption></figure>`,
      ).join("")
    }</div>`;
  }

  private static pickupUrl(kind: PickupKind): string {
    return `${import.meta.env?.BASE_URL ?? "/"}guides/runner/${kind}.svg`;
  }

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.solo = ctx.solo ?? false;
    this.width = ctx.width;
    this.height = ctx.height;
    this.stage = "Stage1";
    this.lane = new RunnerSpring(1, 1, 24);
    this.aimLane = 1;
    this.aimMarker = new RunnerSpring(1, 1, 19);
    this.tracked = { p1: false, p2: false };
    this.jumpUntil = 0;
    this.lastJumpMs = -Infinity;
    this.lastPunchMs = -Infinity;
    this.lastPunchTimestamp = -Infinity;
    this.hitUntil = 0;
    this.runnerX = 0;
    this.items = 0;
    this.intercepted = 0;
    this.pickup = null;
    this.bag = new PickupBag();
    this.nextPickupAt = 1800;
    this.nextCourseAt = 2200;
    this.courseIndex = 0;
    this.runMs = 0;
    this.speed = 0;
    this.scoreDistance = 0;
    this.bonus = 0;
    this.cues = [];
    this.powers.clear();
    if (typeof Image !== "undefined") {
      for (const kind of Object.keys(PICKUPS) as PickupKind[]) {
        const img = new Image();
        img.src = Runner.pickupUrl(kind);
        this.images.set(kind, img);
      }
    }
    this.casts = 0;
    this.saboteurHits = 0;
    this.obstacles = [];
    this.elapsed = 0;
    this.finished = false;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private stageSpeed(): number {
    if (this.stage === "Stage2") return 1.15;
    if (this.stage === "Stage3") return 1.3;
    return 1;
  }

  private applyInputs(inputs: RunnerInputEvent[]): void {
    for (const ev of inputs) {
      if (ev.player === "runner") {
        if (ev.action === "left") this.lane.target = 0;
        if (ev.action === "center") this.lane.target = 1;
        if (ev.action === "right") this.lane.target = 2;
        if (ev.action === "jump" && this.elapsed >= this.jumpUntil) this.jumpUntil = this.elapsed + Runner.JUMP_MS;
      } else if (ev.action === "aim") {
        this.aimLane = ev.lane;
      } else if (this.pickup && this.canIntercept(this.pickup)) {
        this.intercepted++;
        this.notable.push("P2 intercepted a pickup");
        this.cues.push({ at: this.elapsed, lane: this.pickup.lane, x: this.pickup.x, color: "#d1fa62",
          label: `P2 +${Runner.PICKUP_POINTS}`, pickupIntercept: true });
        this.pickup = null;
      } else {
        // Lock the warning to the cast lane; subsequent aim moves don't steer it.
        this.obstacles.push({ lane: this.aimLane, x: this.runnerX + 260, warningUntil: this.elapsed + 500, jumpable: this.casts % 3 !== 2 });
        this.casts++;
      }
    }
  }

  private active(kind: PickupKind): boolean {
    return (this.powers.get(kind) ?? -Infinity) > this.runMs;
  }

  private canIntercept(pickup: Pickup): boolean {
    return this.aimLane === pickup.lane && Math.abs(pickup.x - this.runnerX - Runner.AIM_DISTANCE) <= 80;
  }

  private collect(pickup: Pickup): void {
    this.items++;
    this.notable.push(PICKUPS[pickup.kind].label.toLowerCase());
    this.cues.push({ at: this.elapsed, lane: pickup.lane, x: this.runnerX, color: "#d1fa62", label: PICKUPS[pickup.kind].label });
    if (pickup.kind === "clear-wave") {
      for (const o of this.obstacles) this.cues.push({ at: this.elapsed, lane: o.lane, x: o.x, color: "#ff9866" });
      this.obstacles.length = 0;
      return;
    }
    this.powers.set(pickup.kind, this.runMs + PICKUPS[pickup.kind].duration);
    if (this.solo && pickup.kind === "hazard-delay") this.nextCourseAt += 900;
  }

  private spawnCourse(): void {
    if (this.solo && this.runMs >= this.nextCourseAt) {
      // Fixed course patterns are hazards, not P2 actions or simulated input.
      const lanes = [1, 0, 1, 2, 0, 2] as const;
      const lane = lanes[this.courseIndex % lanes.length]!;
      this.obstacles.push({ lane, x: this.runnerX + 285, warningUntil: this.elapsed + 450, jumpable: this.courseIndex % 3 !== 2 });
      this.courseIndex++;
      this.nextCourseAt = this.runMs + (this.active("hazard-delay") ? 4200 : 3300);
    }
    if (!this.pickup && this.runMs >= this.nextPickupAt) {
      const x = this.runnerX + 275;
      const safe = ([0, 1, 2] as const).filter((lane) =>
        !this.obstacles.some((o) => o.lane === lane && Math.abs(o.x - x) < 135),
      );
      this.nextPickupAt = this.runMs + (safe.length ? 5700 : 750);
      if (safe.length) {
        const lane = this.items === 0 && safe.includes(1) ? 1 : safe[Math.floor(Math.random() * safe.length)]!;
        this.pickup = { kind: this.bag.next(), lane, x };
      }
    }
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    const inputs: RunnerInputEvent[] = [];
    const p1 = features.find((f) => f.player === "p1" && f.limbDirections[8]);
    const p2 = this.solo ? undefined : features.find((f) => f.player === "p2" && f.limbDirections[8]);
    this.tracked = { p1: !!p1, p2: !!p2 };
    this.elapsed += dtMs;
    if (p1) this.runMs += dtMs;
    this.sweat += ((p1?.energy ?? 0) + (p2?.energy ?? 0)) * (this.rules.speedMultiplier || 1);
    this.stage = this.elapsed >= 40000 ? "Stage3" : this.elapsed >= 20000 ? "Stage2" : "Stage1";
    this.speed = p1 ? 180 * this.stageSpeed() * (this.active("time-slip") ? .6 : 1) : 0;
    // Pose coordinates are unmirrored; the player sees a mirrored camera.
    if (p1) {
      inputs.push({ player: "runner", action: p1.lean > 0.12 ? "left" : p1.lean < -0.12 ? "right" : "center" });
    }
    if (p2) inputs.push({ player: "saboteur", action: "aim", lane: p2.lean > 0.1 ? 0 : p2.lean < -0.1 ? 2 : 1 });
    for (const e of events) {
      if (p1 && e.player === "p1" && e.type === "jump" && e.timestampMs > this.lastJumpMs) {
        this.lastJumpMs = e.timestampMs;
        inputs.push({ player: "runner", action: "jump" });
      }
      if (p2 && e.player === "p2" && e.type === "punch" && e.timestampMs > this.lastPunchTimestamp) {
        this.lastPunchTimestamp = e.timestampMs;
        if (this.cooldown() === 0) {
          this.lastPunchMs = this.elapsed;
          inputs.push({ player: "saboteur", action: "fire" });
        }
      }
    }
    this.applyInputs(inputs);
    this.lane.step(dtMs / 1000);
    this.aimMarker.target = this.aimLane;
    this.aimMarker.step(dtMs / 1000);

    const advance = this.speed * dtMs / 1000;
    this.runnerX += advance;
    this.scoreDistance += advance * (this.active("score-boost") ? 2 : 1);
    const lane = Math.round(this.lane.value);
    if (this.pickup && this.runnerX >= this.pickup.x) {
      if (p1 && lane === this.pickup.lane) this.collect(this.pickup);
      this.pickup = null;
    }
    this.cues = this.cues.filter((cue) => this.elapsed - cue.at < (cue.label ? 850 : 350));
    this.obstacles = this.obstacles.filter((o) => {
      if (this.elapsed < o.warningUntil) {
        o.x += advance;
        return true;
      }
      if (o.x <= this.runnerX) {
        if (p1 && o.lane === lane) {
          if (o.jumpable && this.jumpHeight() >= .22) {
            this.bonus += 30;
            this.cues.push({ at: this.elapsed, lane, x: this.runnerX, color: "#d1fa62", label: "+30 CLEAN JUMP" });
          } else if (this.active("guard-charge")) {
            this.powers.delete("guard-charge");
            this.cues.push({ at: this.elapsed, lane, x: this.runnerX, color: "#d1fa62", label: "BLOCKED" });
          } else {
            this.saboteurHits++;
            this.hitUntil = this.elapsed + 450;
            this.notable.push("runner hit");
            this.cues.push({ at: this.elapsed, lane, x: this.runnerX, color: "#f46d83", label: "HIT" });
          }
        }
        return false;
      }
      return true;
    });
    if (p1) this.spawnCourse();

    if (this.elapsed >= this.durationMs) {
      this.finished = true;
    }
  }

  private runScore(): number {
    return Math.max(0, Math.round(this.scoreDistance / 10 + this.items * Runner.PICKUP_POINTS + this.bonus - (this.solo ? this.saboteurHits * 45 : 0)));
  }

  private saboteurScore(): number {
    return this.intercepted * Runner.PICKUP_POINTS + this.saboteurHits * Runner.HIT_POINTS;
  }

  private cooldown(): number {
    return Math.max(0, this.lastPunchMs + 1150 * (this.active("hazard-delay") ? 1.25 : 1) - this.elapsed);
  }

  private jumpHeight(): number {
    return RunnerSpring.jumpHeight(1 - (this.jumpUntil - this.elapsed) / Runner.JUMP_MS);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    ctx.save();
    RunnerTrack.draw(ctx, w, h, this.runnerX, this.elapsed, this.speed);
    const baseline = h * .8;
    const worldY = (x: number) => baseline - (x - this.runnerX) * (h * .72 / 350);
    const laneX = (lane: number) => RunnerTrack.laneX(w, lane);
    const runnerX = laneX(this.lane.value);
    const runnerY = baseline - this.jumpHeight() * Math.min(55, h * .12);
    if (this.tracked.p2) {
      const x = laneX(this.aimMarker.value);
      ctx.strokeStyle = "#d1fa62";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, h * Runner.AIM_Y, 12, 0, Math.PI * 2);
      ctx.moveTo(x - 18, h * Runner.AIM_Y);
      ctx.lineTo(x + 18, h * Runner.AIM_Y);
      ctx.moveTo(x, h * Runner.AIM_Y - 18);
      ctx.lineTo(x, h * Runner.AIM_Y + 18);
      ctx.stroke();
      Runner.label(ctx, "P2 AIM", x, h * Runner.AIM_Y - 24, "#d1fa62");
    }

    if (this.pickup) {
      const x = laneX(this.pickup.lane);
      const y = worldY(this.pickup.x) + Math.sin(this.elapsed / 220) * 3;
      const image = this.images.get(this.pickup.kind);
      ctx.fillStyle = "#1b2030";
      ctx.beginPath();
      ctx.arc(x, y, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#d1fa62";
      ctx.stroke();
      if (image?.complete && image.naturalWidth) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image, x - 16, y - 16, 32, 32);
      }
      const ready = this.tracked.p2 && this.canIntercept(this.pickup) && this.cooldown() === 0;
      Runner.label(ctx, ready ? "P2 · PUNCH TO GRAB" : PICKUPS[this.pickup.kind].label, x, y + 35, "#d1fa62");
    }
    for (const o of this.obstacles) {
      const x = laneX(o.lane);
      const y = worldY(o.x);
      const warning = this.elapsed < o.warningUntil;
      const color = o.jumpable ? "#a9b4df" : "#f46d83";
      ctx.fillStyle = warning ? "#1b2030" : color;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      if (o.jumpable) {
        ctx.fillRect(x - 24, y - 6, 48, 12);
        ctx.strokeRect(x - 24, y - 6, 48, 12);
        ctx.fillRect(x - 24, y - 7, 6, 18);
        ctx.fillRect(x + 18, y - 7, 6, 18);
      } else {
        ctx.fillRect(x - 23, y - 14, 46, 28);
        ctx.strokeRect(x - 23, y - 14, 46, 28);
        ctx.strokeStyle = warning ? color : "#292137";
        ctx.beginPath();
        ctx.moveTo(x - 15, y - 8);
        ctx.lineTo(x + 15, y + 8);
        ctx.moveTo(x + 15, y - 8);
        ctx.lineTo(x - 15, y + 8);
        ctx.stroke();
      }
      Runner.label(ctx, o.jumpable ? "↑ JUMP" : "↔ DODGE", x, y + 28, color);
    }

    ctx.fillStyle = "#101522";
    ctx.beginPath();
    ctx.ellipse(runnerX, baseline + 7, 19, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.elapsed < this.hitUntil ? "#f46d83" : "#ff9866";
    ctx.beginPath();
    ctx.moveTo(runnerX, runnerY - 20);
    ctx.lineTo(runnerX + 17, runnerY + 11);
    ctx.lineTo(runnerX, runnerY + 6);
    ctx.lineTo(runnerX - 17, runnerY + 11);
    ctx.closePath();
    ctx.fill();
    if (this.active("guard-charge")) {
      ctx.strokeStyle = "#d1fa62";
      ctx.beginPath();
      ctx.arc(runnerX, runnerY, 24, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const cue of this.cues) {
      const x = laneX(cue.lane);
      const y = cue.pickupIntercept ? h * Runner.AIM_Y : cue.label ? baseline : worldY(cue.x);
      const age = this.elapsed - cue.at;
      if (age < 350) {
        const k = age / 350;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = cue.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 18 * (1 + 2 * k), 0, Math.PI * 2);
        ctx.stroke();
      }
      if (cue.label) {
        const k = age / 850;
        ctx.globalAlpha = 1 - k;
        Runner.label(ctx, cue.label, x, y - 42 - 38 * k, cue.color);
      }
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = "#14151cee";
    ctx.fillRect(0, 0, w, 66);
    ctx.font = CanvasFonts.title(21);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`STAGE ${this.stage.slice(-1)}  ·  ${Math.max(0, Math.ceil((this.durationMs - this.elapsed) / 1000))}s`, w / 2, 23);

    ctx.font = CanvasFonts.label(18);
    ctx.fillStyle = "#ff9866";
    const p1X = this.solo ? w / 2 : w * .25;
    ctx.fillText(this.tracked.p1 ? "← LEAN →  /  ↑ JUMP" : "P1 · STEP INTO FRAME", p1X, 44, w * .48);
    ctx.fillStyle = "#d1fa62";
    if (!this.solo) ctx.fillText(this.tracked.p2 ? "P2 · AIM / PUNCH TO FIRE" : "P2 · STEP INTO FRAME", w * .75, 44, w * .48);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`${this.runScore()} SCORE · ${this.items} PICKUPS${this.solo ? ` · ${this.saboteurHits} HITS` : ""}`, p1X, 62, w * .48);
    if (!this.solo) ctx.fillText(`${this.saboteurScore()} SCORE · ${this.intercepted} PICKUPS · ${this.saboteurHits} HITS`, w * .75, 62, w * .49);
    const active = (Object.keys(PICKUPS) as PickupKind[]).filter((kind) => this.active(kind)).map((kind) => PICKUPS[kind].label);
    if (active.length) Runner.label(ctx, active.join("  ·  "), w / 2, h - 28, "#d1fa62");
    ctx.restore();
  }

  private static label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
    ctx.font = CanvasFonts.label(14);
    ctx.textAlign = "center";
    const width = ctx.measureText(text).width + 14;
    ctx.fillStyle = "#1b2030";
    ctx.fillRect(x - width / 2, y - 13, width, 18);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    const p1 = this.runScore();
    const p2 = this.solo ? 0 : this.saboteurScore();
    return {
      winner: this.solo ? (this.runnerX > 0 ? "p1" : "draw") : p1 === p2 ? "draw" : p1 > p2 ? "p1" : "p2",
      scores: { p1, p2 },
      notable: this.notable.slice(-6),
      sweat: Math.round(this.sweat),
    };
  }

  getHud(): Record<string, string | number> {
    const course = { stage: this.stage, distance: Math.round(this.runnerX / 10), items: this.items, hits: this.saboteurHits };
    return this.solo ? { ...course, p1: this.runScore() } : {
      ...course, p1: this.runScore(), p2: this.saboteurScore(), casts: this.casts, p2items: this.intercepted,
    };
  }

  destroy(): void {}
}
