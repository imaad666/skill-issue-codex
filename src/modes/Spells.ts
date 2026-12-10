import type { BodySide, PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import type { RuleCard } from "../patch/RuleCard";
import { CanvasFonts } from "../shell/CanvasFonts";
import type { Mode, ModeContext, ModeResult } from "./Mode";
import { SpellTrail, type PathPoint, type SpellGesture } from "./SpellShapes";

export { SpellTrail, type PathPoint, type SpellGesture } from "./SpellShapes";

type Stroke = { side: BodySide; points: PathPoint[]; torso: number };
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
  private static readonly MAX_STROKE = 3000;
  private static readonly PAUSE = 220;
  private static readonly HANDS = ["left", "right"] as const;
  private static readonly PLAYERS = ["p1", "p2"] as const;
  private static readonly COLORS = { p1: "#ff8754", p2: "#d6ff5a" };
  private static readonly SPELLS = {
    V: { name: "BLAST", damage: 22, color: "#ffb387" },
    circle: { name: "SHIELD", damage: 0, color: "#8de9ff" },
    line: { name: "BOLT", damage: 15, color: "#e5f8a2" },
    zigzag: { name: "BURN", damage: 28, color: "#d5b1ff" },
  };
  private rules!: RuleCard;
  private width = 640;
  private height = 360;
  private aspect = 16 / 9;
  private now = 0;
  private hp = { p1: 100, p2: 100 };
  private shieldUntil = { p1: 0, p2: 0 };
  private motion: Record<PlayerId, PlayerMotion> = Spells.newMotion();
  private notable: string[] = [];
  private sweat = 0;

  private static newMotion(): Record<PlayerId, PlayerMotion> {
    return { p1: { hands: {}, lockUntil: 0 }, p2: { hands: {}, lockUntil: 0 } };
  }

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.width = ctx.width;
    this.height = ctx.height;
    this.aspect = ctx.cameraAspect ?? 16 / 9;
    this.now = 0;
    this.hp = { p1: Spells.MAX_HP, p2: Spells.MAX_HP };
    this.shieldUntil = { p1: 0, p2: 0 };
    this.motion = Spells.newMotion();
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
      effect = `${guarded ? "BLOCKED  " : ""}−${damage} ${target.toUpperCase()} HP`;
    }
    this.motion[caster].feedback = { text: `${spell.name}  ${effect}`, until: this.now + 900 };
    this.notable.push(`${caster} ${spell.name}: ${effect}`);
  }

  private collect(f: PlayerFeatures): SpellGesture | null {
    const m = this.motion[f.player];
    if (m.sample === f) {
      if (this.now - (m.sampleTime ?? 0) > 160) {
        m.stroke = undefined;
        m.hands = {};
      }
      return null;
    }
    if (this.now - (m.sampleTime ?? 0) > 160) {
      m.stroke = undefined;
      m.hands = {};
    }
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
        if (!hand || !prior || hand.speed < 1.35 || hand.speed > 14) continue;
        if (SpellTrail.distance(prior.point, hand.point) < f.torsoLen * 0.018) continue;
        if (!candidate || hand.speed > m.hands[candidate]!.speed) candidate = side;
      }
      if (candidate) m.stroke = { side: candidate, points: [old[candidate]!.point, m.hands[candidate]!.point], torso: f.torsoLen };
      return null;
    }

    const hand = m.hands[stroke.side];
    const prior = old[stroke.side];
    if (!hand || !prior || SpellTrail.distance(prior.point, hand.point) > stroke.torso * 0.55) {
      m.stroke = undefined;
      m.lockUntil = this.now + Spells.PAUSE;
      return null;
    }
    const first = stroke.points[0]!;
    const last = stroke.points[stroke.points.length - 1]!;
    if (SpellTrail.distance(last, hand.point) >= stroke.torso * 0.042) {
      stroke.points.push(hand.point);
    } else if (this.now - last.t >= Spells.PAUSE) {
      m.stroke = undefined;
      m.echo = { points: stroke.points, until: this.now + 620 };
      const gesture = SpellTrail.recognize(stroke.points, stroke.torso);
      if (gesture) m.lockUntil = this.now + 280;
      else if (stroke.points.length >= 5) m.feedback = { text: "NO SPELL  ·  TRACE ONE SHAPE", until: this.now + 720 };
      return gesture;
    }
    if (this.now - first.t > Spells.MAX_STROKE || stroke.points.length >= 250) {
      m.stroke = undefined;
      m.lockUntil = this.now + Spells.PAUSE;
      m.feedback = { text: "STROKE TOO LONG", until: this.now + 720 };
    }
    return null;
  }

  update(dtMs: number, features: PlayerFeatures[]): void {
    if (this.isFinished()) return;
    this.now += dtMs;
    const gestures: Partial<Record<PlayerId, SpellGesture>> = {};
    for (const player of Spells.PLAYERS) {
      const f = features.find((sample) => sample.player === player);
      if (!f) {
        this.motion[player].hands = {};
        this.motion[player].stroke = undefined;
        continue;
      }
      this.sweat += f.energy;
      const gesture = this.collect(f);
      if (gesture) gestures[player] = gesture;
    }
    // Both strokes completed in this frame count; shields take effect before incoming attacks.
    for (const player of Spells.PLAYERS) if (gestures[player] === "circle") this.cast(player, "circle");
    for (const player of Spells.PLAYERS) {
      const gesture = gestures[player];
      if (gesture && gesture !== "circle") this.cast(player, gesture);
    }
  }

  private drawCards(ctx: CanvasRenderingContext2D): void {
    const cell = Math.min(150, (this.width - 24) / 4);
    const x0 = (this.width - 4 * cell) / 2;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(6,15,20,.91)";
    ctx.fillRect(x0, 8, cell * 4, 107);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(13);
    ctx.fillText("TRACE WITH ONE HAND  ·  PAUSE TO CAST", this.width / 2, 26);
    for (const [i, gesture] of (Object.keys(Spells.SPELLS) as SpellGesture[]).entries()) {
      const spell = Spells.SPELLS[gesture];
      const x = x0 + cell * (i + 0.5);
      const points = SpellTrail.HINTS[gesture];
      ctx.strokeStyle = spell.color;
      ctx.fillStyle = spell.color;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      points.forEach((p, j) => {
        const px = x + (p.x - 0.5) * 50;
        const py = 34 + p.y * 44;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      const first = points[0]!;
      ctx.beginPath();
      ctx.arc(x + (first.x - 0.5) * 50, 34 + first.y * 44, 3, 0, 2 * Math.PI);
      ctx.fill();
      ctx.font = CanvasFonts.hud(13);
      ctx.fillText(spell.name, x, 92);
      ctx.font = CanvasFonts.hud(10);
      ctx.fillText(spell.damage ? `−${spell.damage} HP` : "2.5s GUARD", x, 107);
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const w = this.width;
    const h = this.height;
    // Each stroke gets its own preview in the player's mirrored half of the frame.
    for (const player of Spells.PLAYERS) {
      const color = Spells.COLORS[player];
      const motion = this.motion[player];
      const echo = motion.echo && motion.echo.until > this.now ? motion.echo : undefined;
      const trail = motion.stroke?.points ?? echo?.points;
      const viewW = Math.min(w * 0.42, (h - 195) * this.aspect / 2);
      const viewH = viewW * 2 / this.aspect;
      const viewX = w * (player === "p1" ? 0.25 : 0.75) - viewW / 2;
      const viewY = 121 + (h - 195 - viewH) / 2;
      const traceX = (p: PathPoint) => viewX + (p.x / this.aspect * 2 - (player === "p2" ? 1 : 0)) * viewW;
      const traceY = (p: PathPoint) => viewY + p.y * viewH;
      ctx.save();
      ctx.beginPath();
      ctx.rect(viewX - 4, viewY - 4, viewW + 8, viewH + 8);
      ctx.clip();
      ctx.fillStyle = "rgba(6,15,20,.32)";
      ctx.fillRect(viewX, viewY, viewW, viewH);
      ctx.strokeStyle = "rgba(178,248,255,.38)";
      ctx.lineWidth = 1;
      ctx.strokeRect(viewX, viewY, viewW, viewH);
      ctx.fillStyle = "#d2f9fb";
      ctx.textAlign = "left";
      ctx.font = CanvasFonts.hud(11);
      ctx.fillText(`${player.toUpperCase()} TRACE`, viewX + 7, viewY + 15);
      if (trail?.length) {
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        trail.forEach((p, i) => i === 0 ? ctx.moveTo(traceX(p), traceY(p)) : ctx.lineTo(traceX(p), traceY(p)));
        ctx.globalAlpha = motion.stroke ? 1 : Math.min(1, (echo!.until - this.now) / 350);
        ctx.strokeStyle = "#07161a";
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const hands = motion.stroke ? [motion.hands[motion.stroke.side]] : Object.values(motion.hands);
      for (const hand of hands) {
        if (!hand) continue;
        ctx.fillStyle = color;
        ctx.strokeStyle = "#07161a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(traceX(hand.point), traceY(hand.point), motion.stroke ? 7 : 4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    this.drawCards(ctx);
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
      ctx.fillText(`${player.toUpperCase()}  ${this.hp[player]} HP${this.now < this.shieldUntil[player] ? "  /  SHIELDED" : ""}`, x + 8, y + 17, barW - 16);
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
    }
    ctx.restore();
  }

  isFinished(): boolean { return this.hp.p1 === 0 || this.hp.p2 === 0; }

  getResult(): ModeResult {
    const { p1, p2 } = this.hp;
    return { winner: this.isFinished() && p1 !== p2 ? (p1 > p2 ? "p1" : "p2") : "draw", scores: { ...this.hp }, notable: this.notable.slice(-6), sweat: Math.round(this.sweat) };
  }

  getHud(): Record<string, string | number> { return { p1hp: this.hp.p1, p2hp: this.hp.p2 }; }

  destroy(): void {}
}
