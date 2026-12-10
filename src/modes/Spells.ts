import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

export interface PathPoint {
  x: number;
  y: number;
  t: number;
}

export type SpellGesture = "V" | "circle" | "line" | "zigzag" | "none";
export type SpellName = "blast" | "shield" | "bolt" | "burn" | "none";

export class SpellTrail {
  static normalizePath(points: PathPoint[]): Array<{ x: number; y: number }> {
    if (points.length < 3) return [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const rangeX = maxX - minX || 1;
    const rangeY = maxY - minY || 1;
    return points.map((p) => ({ x: (p.x - minX) / rangeX, y: (p.y - minY) / rangeY }));
  }

  static isVShape(normalized: Array<{ x: number; y: number }>): boolean {
    if (normalized.length < 5) return false;
    let lowestIdx = 0;
    let lowestY = -Infinity;
    for (let i = 0; i < normalized.length; i++) {
      if (normalized[i]!.y > lowestY) {
        lowestY = normalized[i]!.y;
        lowestIdx = i;
      }
    }
    const midRatio = lowestIdx / normalized.length;
    if (midRatio < 0.25 || midRatio > 0.75) return false;
    const startY = normalized[0]!.y;
    const endY = normalized[normalized.length - 1]!.y;
    if (startY > 0.4 || endY > 0.4) return false;
    if (lowestY < 0.7) return false;
    return true;
  }

  static isCircle(normalized: Array<{ x: number; y: number }>): boolean {
    if (normalized.length < 8) return false;
    let cx = 0;
    let cy = 0;
    for (const p of normalized) {
      cx += p.x;
      cy += p.y;
    }
    cx /= normalized.length;
    cy /= normalized.length;
    const radii = normalized.map((p) => Math.sqrt((p.x - cx) ** 2 + (p.y - cy) ** 2));
    const avgRadius = radii.reduce((a, b) => a + b, 0) / radii.length;
    const variance = radii.reduce((sum, r) => sum + (r - avgRadius) ** 2, 0) / radii.length;
    if (variance > 0.03) return false;
    const startEnd = Math.sqrt(
      (normalized[0]!.x - normalized[normalized.length - 1]!.x) ** 2 +
        (normalized[0]!.y - normalized[normalized.length - 1]!.y) ** 2,
    );
    return startEnd < 0.4;
  }

  static isStraightLine(normalized: Array<{ x: number; y: number }>): boolean {
    if (normalized.length < 4) return false;
    const dx = normalized[normalized.length - 1]!.x - normalized[0]!.x;
    const dy = normalized[normalized.length - 1]!.y - normalized[0]!.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length < 0.5) return false;
    let maxDev = 0;
    for (const p of normalized) {
      const t = ((p.x - normalized[0]!.x) * dx + (p.y - normalized[0]!.y) * dy) / (length * length);
      const projX = normalized[0]!.x + t * dx;
      const projY = normalized[0]!.y + t * dy;
      const dev = Math.sqrt((p.x - projX) ** 2 + (p.y - projY) ** 2);
      maxDev = Math.max(maxDev, dev);
    }
    return maxDev < 0.15;
  }

  static isZigzag(normalized: Array<{ x: number; y: number }>): boolean {
    if (normalized.length < 6) return false;
    let dirChanges = 0;
    for (let i = 2; i < normalized.length; i++) {
      const prevDir = Math.sign(normalized[i - 1]!.x - normalized[i - 2]!.x);
      const currDir = Math.sign(normalized[i]!.x - normalized[i - 1]!.x);
      if (prevDir !== 0 && currDir !== 0 && prevDir !== currDir) dirChanges++;
    }
    return dirChanges >= 3;
  }

  static recognizeGesture(trail: PathPoint[], maxAge = 1.5): SpellGesture {
    const now = performance.now() / 1000;
    const recent = trail.filter((p) => now - p.t / 1000 < maxAge);
    if (recent.length < 5) return "none";
    const normalized = SpellTrail.normalizePath(recent);
    if (normalized.length < 5) return "none";
    if (SpellTrail.isCircle(normalized)) return "circle";
    if (SpellTrail.isVShape(normalized)) return "V";
    if (SpellTrail.isZigzag(normalized)) return "zigzag";
    if (SpellTrail.isStraightLine(normalized)) return "line";
    return "none";
  }

  static spellName(g: SpellGesture): SpellName {
    switch (g) {
      case "V":
        return "blast";
      case "circle":
        return "shield";
      case "line":
        return "bolt";
      case "zigzag":
        return "burn";
      default:
        return "none";
    }
  }
}

export class Spells implements Mode {
  private static readonly MAX_HP = 100;
  private static readonly SPELL_DMG = 18;

  readonly id = "spells" as const;
  readonly name = "Spells";
  readonly blurb = "Draw gestures in the air. V blast, circle shield, line bolt, zigzag burn.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "soft" as const, marginPct: 0.1 };

  private rules!: RuleCard;
  private hp: Record<PlayerId, number> = { p1: Spells.MAX_HP, p2: Spells.MAX_HP };
  private shieldUntil: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private trails: Record<PlayerId, PathPoint[]> = { p1: [], p2: [] };
  private stillMs: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private flash = "";
  private flashUntil = 0;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.hp = { p1: Spells.MAX_HP, p2: Spells.MAX_HP };
    this.shieldUntil = { p1: 0, p2: 0 };
    this.trails = { p1: [], p2: [] };
    this.stillMs = { p1: 0, p2: 0 };
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private cast(caster: PlayerId, spell: SpellName, now: number): void {
    const target: PlayerId = caster === "p1" ? "p2" : "p1";
    this.flash = `${spell.toUpperCase()}`;
    this.flashUntil = now + 500;
    this.notable.push(`${caster} cast ${spell}`);
    if (spell === "shield") {
      this.shieldUntil[caster] = now + 2500;
      return;
    }
    if (spell === "none") return;
    let dmg = Spells.SPELL_DMG;
    if (now < this.shieldUntil[target]) dmg = Math.floor(dmg * 0.25);
    this.hp[target] = Math.max(0, this.hp[target] - dmg);
    if (this.hp[target] <= 0) {
      this.finished = true;
      this.result = {
        winner: caster,
        scores: { p1: this.hp.p1, p2: this.hp.p2 },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
    }
  }

  update(dtMs: number, features: PlayerFeatures[], _events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    const now = performance.now();
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);

    for (const f of features) {
      const speed = Math.max(f.leftWristSpeed, f.rightWristSpeed);
      const w = f.rightWristSpeed >= f.leftWristSpeed ? f.rightWrist : f.leftWrist;
      if (speed > 2) {
        this.trails[f.player].push({ x: w.x, y: w.y, t: now });
        if (this.trails[f.player].length > 80) this.trails[f.player].shift();
        this.stillMs[f.player] = 0;
      } else {
        this.stillMs[f.player] += dtMs;
        if (this.stillMs[f.player] > 280 && this.trails[f.player].length >= 5) {
          const g = SpellTrail.recognizeGesture(this.trails[f.player]);
          const spell = SpellTrail.spellName(g);
          if (spell !== "none") this.cast(f.player, spell, now);
          this.trails[f.player] = [];
          this.stillMs[f.player] = 0;
        }
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 48);
    ctx.font = CanvasFonts.hud(14);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`P1 HP ${this.hp.p1}   P2 HP ${this.hp.p2}`, 16, 28);

    const bar = (x: number, hp: number, color: string) => {
      ctx.strokeStyle = "#fff";
      ctx.strokeRect(x, h - 28, w * 0.35, 12);
      ctx.fillStyle = color;
      ctx.fillRect(x, h - 28, w * 0.35 * (hp / Spells.MAX_HP), 12);
    };
    bar(16, this.hp.p1, "#ff5a00");
    bar(w * 0.54, this.hp.p2, "#c8ff00");

    if (performance.now() < this.flashUntil) {
      ctx.font = CanvasFonts.title(28);
      ctx.textAlign = "center";
      ctx.fillStyle = "#c8f";
      ctx.fillText(this.flash, w / 2, h * 0.35);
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
        scores: { ...this.hp },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return { p1hp: this.hp.p1, p2hp: this.hp.p2 };
  }

  destroy(): void {}
}