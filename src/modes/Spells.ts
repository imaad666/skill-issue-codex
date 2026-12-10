import type { BodySide, PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import type { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import { SpellTrail, type PathPoint, type SpellGesture } from "./SpellShapes";
import { SpellEffects } from "./SpellEffects";
import { DuelMotionArt } from "./DuelMotionArt";

export { SpellTrail, type PathPoint, type SpellGesture } from "./SpellShapes";

type Stroke = { side: BodySide; points: PathPoint[]; torso: number; lastSeen: number };
type HandSample = { point: PathPoint; speed: number };
type PlayerMotion = {
  sample?: PlayerFeatures;
  sampleTime?: number;
  hands: Partial<Record<BodySide, HandSample>>;
  stroke?: Stroke;
  echo?: { points: PathPoint[]; until: number };
  feedback?: { text: string; until: number };
  lockUntil: number;
};

export class Spells implements Mode {
  readonly id = "spells" as const;
  readonly name = "Spells";
  readonly blurb = "Trace a shape with one hand, then pause to cast.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.1 };

  private static readonly MAX_HP = 100;
  private static readonly MAX_STROKE = 4500;
  private static readonly PRACTICE_MS = 45_000;
  private static readonly PAUSE = 300;
  private static readonly HAND_GAP = 280;
  private static readonly HANDS = ["left", "right"] as const;
  private static readonly PLAYERS = ["p1", "p2"] as const;
  private static readonly COLORS = { p1: "#ff8754", p2: "#d6ff5a" };
  private static readonly SPELLS = {
    V: { name: "BLAST", damage: 22, color: "#ffb387" },
    circle: { name: "SHIELD", damage: 0, color: "#8de9ff" },
    line: { name: "BOLT", damage: 15, color: "#e5f8a2" },
    zigzag: { name: "BURN", damage: 28, color: "#d5b1ff" },
  };

  static previewMoves(): { gesture: SpellGesture; label: string }[] {
    return (Object.keys(Spells.SPELLS) as SpellGesture[]).map((gesture) => ({ gesture, label: Spells.SPELLS[gesture].name }));
  }

  static drawPreview(ctx: CanvasRenderingContext2D, gesture: SpellGesture): void {
    const { width, height } = ctx.canvas;
    const { color } = Spells.SPELLS[gesture];
    const size = Math.min(width, height) * 0.75;
    DuelMotionArt.stage(ctx, 0, 0, width, height, color);
    const points = SpellTrail.HINTS[gesture].map(({ x, y }) => ({
      x: width / 2 + (x - 0.5) * size, y: height / 2 + (y - 0.5) * size,
    }));
    SpellEffects.trail(ctx, points, color, 1, true);
  }

  private rules!: RuleCard;
  private width = 640;
  private height = 360;
  private solo = false;
  private aspect = 16 / 9;
  private now = 0;
  private hp = { p1: 100, p2: 100 };
  private shieldUntil = { p1: 0, p2: 0 };
  private motion: Record<PlayerId, PlayerMotion> = Spells.newMotion();
  private impact: Partial<Record<PlayerId, { color: string; until: number; shield: boolean }>> = {};
  private notable: string[] = [];
  private sweat = 0;

  private static newMotion(): Record<PlayerId, PlayerMotion> {
    return { p1: { hands: {}, lockUntil: 0 }, p2: { hands: {}, lockUntil: 0 } };
  }

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.width = ctx.width;
    this.height = ctx.height;
    this.solo = ctx.solo ?? false;
    this.aspect = ctx.cameraAspect ?? 16 / 9;
    this.now = 0;
    this.hp = { p1: Spells.MAX_HP, p2: Spells.MAX_HP };
    this.shieldUntil = { p1: 0, p2: 0 };
    this.motion = Spells.newMotion();
    this.impact = {};
    this.notable = [];
    this.sweat = 0;
  }

  applyRules(rules: RuleCard): void { this.rules = rules; }

  private cast(caster: PlayerId, gesture: SpellGesture): void {
    const target = caster === "p1" ? "p2" : "p1";
    const spell = Spells.SPELLS[gesture];
    let effect = "";
    if (gesture === "circle") {
      this.shieldUntil[caster] = this.now + 2500;
      effect = "2.5s";
    } else {
      const base = spell.damage * (caster === this.rules.target ? this.rules.damageMultiplier : 1);
      const guarded = this.now < this.shieldUntil[target];
      const damage = Math.max(1, Math.floor(base * (guarded ? 0.25 : 1)));
      this.hp[target] = Math.max(0, this.hp[target] - damage);
      effect = `${guarded ? "BLOCKED " : ""}−${damage} ${this.solo ? "TARGET" : target.toUpperCase()} HP`;
    }
    this.impact[gesture === "circle" ? caster : target] = { color: spell.color, until: this.now + 720, shield: gesture === "circle" };
    this.motion[caster].feedback = { text: `${spell.name} · ${effect}`, until: this.now + 1300 };
    this.notable.push(`${caster} ${spell.name}: ${effect}`);
  }

  private collect(f: PlayerFeatures): SpellGesture | null {
    const m = this.motion[f.player];
    if (m.sample === f) {
      if (this.now - (m.sampleTime ?? 0) > Spells.HAND_GAP) this.loseHand(m);
      return null;
    }
    if (this.now - (m.sampleTime ?? 0) > Spells.HAND_GAP) this.loseHand(m);
    m.sample = f;
    m.sampleTime = this.now;
    const old = m.hands;
    m.hands = {};
    for (const side of Spells.HANDS) {
      if (!f.arms[side]) continue;
      const p: Vec2 = side === "left" ? f.leftWrist : f.rightWrist;
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) continue;
      const speed = side === "left" ? f.leftWristSpeed : f.rightWristSpeed;
      m.hands[side] = { point: { x: (1 - p.x) * this.aspect, y: p.y, t: this.now }, speed };
    }
    const stroke = m.stroke;
    if (!stroke) {
      if (this.now < m.lockUntil) return null;
      let candidate: BodySide | undefined;
      for (const side of Spells.HANDS) {
        const hand = m.hands[side];
        const prior = old[side];
        if (!hand || !prior || hand.speed < 0.75 || hand.speed > 14) continue;
        if (SpellTrail.distance(prior.point, hand.point) < f.torsoLen * 0.018) continue;
        if (!candidate || hand.speed > m.hands[candidate]!.speed) candidate = side;
      }
      if (candidate) m.stroke = { side: candidate, points: [old[candidate]!.point, m.hands[candidate]!.point],
        torso: f.torsoLen, lastSeen: this.now };
      return null;
    }

    const hand = m.hands[stroke.side];
    const prior = old[stroke.side];
    if (!hand) {
      if (this.now - stroke.lastSeen > Spells.HAND_GAP) this.loseHand(m);
      return null;
    }
    const first = stroke.points[0]!;
    const last = stroke.points[stroke.points.length - 1]!;
    if (this.now - stroke.lastSeen > Spells.HAND_GAP ||
        SpellTrail.distance(prior?.point ?? last, hand.point) > stroke.torso * (prior ? 0.55 : 0.8)) {
      this.loseHand(m);
      return null;
    }
    stroke.lastSeen = this.now;
    if (SpellTrail.distance(last, hand.point) >= stroke.torso * 0.063) {
      stroke.points.push(hand.point);
    } else if (this.now - last.t >= Spells.PAUSE) {
      m.stroke = undefined;
      m.echo = { points: stroke.points, until: this.now + 620 };
      const gesture = SpellTrail.recognize(stroke.points, stroke.torso);
      if (gesture) m.lockUntil = this.now + 280;
      else m.feedback = { text: "NO CAST · TRACE BIGGER", until: this.now + 1100 };
      return gesture;
    }
    if (this.now - first.t > Spells.MAX_STROKE || stroke.points.length >= 250) {
      m.stroke = undefined;
      m.lockUntil = this.now + Spells.PAUSE;
      m.feedback = { text: "TOO LONG", until: this.now + 720 };
    }
    return null;
  }

  private loseHand(motion: PlayerMotion): void {
    if (motion.stroke) motion.feedback = { text: "HAND LOST · TRY BETTER LIGHT", until: this.now + 1400 };
    motion.stroke = undefined;
    motion.hands = {};
  }

  update(dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished()) return;
    this.now = this.solo ? Math.min(this.now + dtMs, Spells.PRACTICE_MS) : this.now + dtMs;
    const gestures: Partial<Record<PlayerId, SpellGesture>> = {};
    const active = this.solo ? ["p1"] as const : Spells.PLAYERS;
    for (const player of active) {
      const f = features.find((sample) => sample.player === player);
      if (!f) {
        const motion = this.motion[player];
        if (this.now - (motion.sampleTime ?? 0) > Spells.HAND_GAP) this.loseHand(motion);
        continue;
      }
      this.sweat += f.energy;
      const gesture = this.collect(f);
      if (gesture) gestures[player] = gesture;
    }
    // Both strokes completed in this frame count; shields take effect before incoming attacks.
    for (const player of active) if (gestures[player] === "circle") this.cast(player, "circle");
    for (const player of active) {
      const gesture = gestures[player];
      if (gesture && gesture !== "circle") this.cast(player, gesture);
    }
    if (this.solo && this.now === Spells.PRACTICE_MS && this.hp.p2 > 0) {
      this.notable.push(`Practice timed out: target ${this.hp.p2} HP`);
    }
  }

  private drawCards(ctx: CanvasRenderingContext2D): void {
    const cell = Math.min(150, (this.width - 24) / 4);
    const x0 = (this.width - 4 * cell) / 2;
    ctx.textAlign = "center";
    for (const [i, gesture] of (Object.keys(Spells.SPELLS) as SpellGesture[]).entries()) {
      const spell = Spells.SPELLS[gesture];
      const x = x0 + cell * (i + 0.5);
      const size = Math.min(65, cell - 26);
      const points = SpellTrail.HINTS[gesture].map((p) => ({ x: x + (p.x - 0.5) * size, y: 49 + (p.y - 0.5) * size }));
      ctx.fillStyle = "#0c242d";
      ctx.fillRect(x - cell / 2 + 3, 8, cell - 6, 93);
      SpellEffects.trail(ctx, points, spell.color, 0.22, true);
      const progress = Math.min(1, ((this.now + i * 250) % 2200) / 1460);
      const path = SpellEffects.sample(points, progress);
      SpellEffects.trail(ctx, path, spell.color, 1, true);
      const tip = path[path.length - 1]!;
      const previous = path[path.length - 2] ?? tip;
      SpellEffects.wand(ctx, tip, Math.atan2(tip.y - previous.y, tip.x - previous.x), spell.color, this.now, 0.56);
      ctx.fillStyle = spell.color;
      ctx.font = CanvasFonts.hud(12);
      ctx.fillText(spell.name, x, 92);
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const w = this.width;
    const h = this.height;
    // Duo crops the mirrored frame into halves; practice projects the whole frame into a single view.
    const halves = this.solo ? 1 : 2;
    for (const player of this.solo ? ["p1"] as const : Spells.PLAYERS) {
      const color = Spells.COLORS[player];
      const motion = this.motion[player];
      const echo = motion.echo && motion.echo.until > this.now ? motion.echo : undefined;
      const trail = motion.stroke?.points ?? echo?.points;
      const viewW = Math.min(w * (this.solo ? 0.8 : 0.46), (h - 176) * this.aspect / halves);
      const viewH = viewW * halves / this.aspect;
      const viewX = w * (this.solo ? 0.5 : player === "p1" ? 0.25 : 0.75) - viewW / 2;
      const viewY = 112 + (h - 176 - viewH) / 2;
      const project = (p: PathPoint): Vec2 => ({
        x: viewX + (p.x / this.aspect * halves - (player === "p2" ? 1 : 0)) * viewW,
        y: viewY + p.y * viewH,
      });
      ctx.save();
      ctx.beginPath();
      ctx.rect(viewX - 6, viewY - 6, viewW + 12, viewH + 12);
      ctx.clip();
      ctx.fillStyle = "#0a2029";
      ctx.fillRect(viewX, viewY, viewW, viewH);
      ctx.strokeStyle = "rgba(178,248,255,.38)";
      ctx.lineWidth = 1;
      ctx.strokeRect(viewX, viewY, viewW, viewH);
      ctx.strokeStyle = "#1c3a44";
      ctx.beginPath();
      for (const q of [0.25, 0.5, 0.75]) {
        ctx.moveTo(viewX + viewW * q, viewY);
        ctx.lineTo(viewX + viewW * q, viewY + viewH);
        ctx.moveTo(viewX, viewY + viewH * q);
        ctx.lineTo(viewX + viewW, viewY + viewH * q);
      }
      ctx.stroke();
      if (trail?.length) {
        const fade = motion.stroke ? 1 : Math.min(1, (echo!.until - this.now) / 350);
        SpellEffects.trail(ctx, trail.map(project), color, fade);
      }
      const hands = motion.stroke ? [motion.hands[motion.stroke.side]] : Object.values(motion.hands);
      for (const hand of hands) {
        if (!hand) continue;
        const tip = project(hand.point);
        const from = motion.stroke?.points.at(-2);
        const tail = from && project(from);
        const angle = tail ? Math.atan2(tip.y - tail.y, tip.x - tail.x) : -Math.PI / 3;
        SpellEffects.wand(ctx, tip, angle, color, this.now, motion.stroke ? 1.1 : 0.7);
      }
      ctx.restore();
      if (this.shieldUntil[player] > this.now) {
        ctx.strokeStyle = "#8de9ff";
        ctx.lineWidth = 2 + Math.sin(this.now / 150);
        ctx.strokeRect(viewX - 4, viewY - 4, viewW + 8, viewH + 8);
      }
    }

    this.drawCards(ctx);
    if (this.solo) {
      ctx.textAlign = "center";
      ctx.font = CanvasFonts.hud(14);
      ctx.fillStyle = "#d4f8ff";
      ctx.fillText(`${Math.ceil((Spells.PRACTICE_MS - this.now) / 1000)}s`, w / 2, h - 24);
    }
    const barW = Math.min(266, w * 0.43);
    for (const player of Spells.PLAYERS) {
      const x = player === "p1" ? 14 : w - barW - 14;
      const y = h - 54;
      const color = Spells.COLORS[player];
      ctx.fillStyle = "rgba(6,15,20,.91)";
      ctx.fillRect(x, y, barW, 45);
      ctx.textAlign = "left";
      ctx.font = CanvasFonts.hud(14);
      ctx.fillStyle = "#f4f4f0";
      ctx.fillText(`${this.solo && player === "p2" ? "TARGET" : player.toUpperCase()}  ${this.hp[player]} HP`, x + 8, y + 17, barW - 16);
      ctx.fillStyle = "#344346";
      ctx.fillRect(x + 8, y + 25, barW - 16, 10);
      ctx.fillStyle = color;
      ctx.fillRect(x + 8, y + 25, (barW - 16) * this.hp[player] / Spells.MAX_HP, 10);
      const feedback = this.motion[player].feedback;
      if (feedback && feedback.until > this.now) {
        ctx.fillStyle = "rgba(6,15,20,.91)";
        ctx.fillRect(x, y - 30, barW, 25);
        ctx.fillStyle = color;
        ctx.font = CanvasFonts.hud(13);
        ctx.fillText(feedback.text, x + 8, y - 13, barW - 16);
      }
      const impact = this.impact[player];
      const fx = this.solo && player === "p2" ? w - 42 : w * (this.solo ? 0.5 : player === "p1" ? 0.25 : 0.75);
      const fy = h * 0.58;
      if (this.solo && player === "p2") SpellEffects.orb(ctx, fx, fy, 21, color, this.now, this.hp[player] / Spells.MAX_HP);
      if (impact && impact.until > this.now) {
        SpellEffects.burst(ctx, fx, fy, impact.color, 1 - (impact.until - this.now) / 720, impact.shield);
      }
    }
    ctx.restore();
  }

  isFinished(): boolean {
    return this.hp.p1 === 0 || this.hp.p2 === 0 || (this.solo && this.now >= Spells.PRACTICE_MS);
  }

  getResult(): ModeResult {
    const { p1, p2 } = this.hp;
    const winner = this.solo ? (p2 === 0 ? "p1" : "draw")
      : this.isFinished() && p1 !== p2 ? (p1 > p2 ? "p1" : "p2") : "draw";
    return { winner, scores: { ...this.hp }, notable: this.notable.slice(-6), sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> {
    const m = this.motion.p1;
    return { p1hp: this.hp.p1, p2hp: this.hp.p2,
      ...(this.solo ? { remaining: Spells.PRACTICE_MS - this.now } : {}),
      message: m.feedback && m.feedback.until > this.now ? m.feedback.text :
        m.stroke ? "Tracing · hold still to cast" : Object.keys(m.hands).length ? "Trace with one hand" : "Show a wrist to the camera" };
  }

  destroy(): void {}
}
