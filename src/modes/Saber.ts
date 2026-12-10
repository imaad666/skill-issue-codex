import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId, Vec2 } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

/** Phone top-edge direction from deviceorientation alpha/beta (degrees). */
export class PhoneAim {
  static topEdgeDirection(alphaDeg: number, betaDeg: number): [number, number, number] {
    const a = (alphaDeg * Math.PI) / 180;
    const b = (betaDeg * Math.PI) / 180;
    return [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)];
  }
}

/** Saber duel tunables (meters / seconds / tip-speed). */
export class SaberRules {
  static readonly startingHealth = 100;
  static readonly damage = 15;
  static readonly knockbackMeters = 0.65;
  static readonly bladeLength = 0.9;
  static readonly swingStartSpeed = 2.5;
  static readonly swingEndSpeed = 1.2;
  static readonly minSwingTravel = 0.3;
  static readonly guardMatchDeg = 30;
  static readonly stunMs = 700;
  static readonly swingCooldownMs = 600;
  static readonly recoilMs = 250;
  static readonly tickMs = 33;
  static readonly substeps = 10;
  static readonly staminaMax = 100;
  static readonly stepStamina = { forward: 14, back: 14, left: 24, right: 24 };
  static readonly staminaRegenPerSec = 28;
  static readonly staminaRegenDelayMs = 700;
  static readonly windedRecoverAt = 40;
}

interface SaberFighter {
  hp: number;
  swinging: boolean;
  swingReach: number;
  swingFrom: { x: number; y: number } | null;
  tip: { x: number; y: number };
  hand: "left" | "right";
  wrists: Record<"left" | "right", Vec2> | null;
  aim: Vec2;
  lean: number;
  stunnedUntil: number;
  cooldownUntil: number;
  recoilUntil: number;
  wins: number;
  stamina: number;
  lastStepMs: number;
}

export class Saber implements Mode {
  readonly id = "saber" as const;
  readonly name = "Saber";
  readonly blurb = "Swing wrists to strike; guard with arms crossed. Best-of KO.";
  readonly players = 2 as const;
  readonly split = { type: "soft" as const, marginPct: 0.1 };

  private rules!: RuleCard;
  private width = 0;
  private height = 0;
  private p1!: SaberFighter;
  private p2!: SaberFighter;
  private round = 1;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private flash = "";
  private flashUntil = 0;
  private guardActive: Record<PlayerId, boolean> = { p1: false, p2: false };
  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.width = ctx.width;
    this.height = ctx.height;
    this.p1 = Saber.fresh();
    this.p2 = Saber.fresh();
    this.round = 1;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
    this.flash = "";
    this.flashUntil = 0;
    this.guardActive = { p1: false, p2: false };
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private static fresh(): SaberFighter {
    return {
      hp: SaberRules.startingHealth,
      swinging: false,
      swingReach: 0,
      swingFrom: null,
      tip: { x: 0.5, y: 0.4 },
      hand: "right",
      wrists: null,
      aim: { x: 0, y: -1 },
      lean: 0,
      stunnedUntil: 0,
      cooldownUntil: 0,
      recoilUntil: 0,
      wins: 0,
      stamina: SaberRules.staminaMax,
      lastStepMs: 0,
    };
  }

  private fighter(id: PlayerId): SaberFighter {
    return id === "p1" ? this.p1 : this.p2;
  }

  private other(id: PlayerId): PlayerId {
    return id === "p1" ? "p2" : "p1";
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.sweat += features.reduce((s, f) => s + f.energy, 0);
    const now = performance.now();
    const observed = features.filter((f) => f.limbDirections[8] && (f.arms.left || f.arms.right));

    const committed: PlayerId[] = [];
    for (const id of ["p1", "p2"] as PlayerId[]) {
      const f = this.fighter(id);
      const tracked = observed.find((feature) => feature.player === id);
      this.guardActive[id] = !!tracked && now >= f.stunnedUntil &&
        (tracked.armsCrossed || events.some((e) => e.player === id && e.type === "block"));
      f.lean = tracked?.lean ?? 0;
      if (!tracked) {
        f.wrists = null;
        f.swinging = false;
        f.swingFrom = null;
      }
      if (now - f.lastStepMs >= SaberRules.staminaRegenDelayMs) {
        f.stamina = Math.min(
          SaberRules.staminaMax,
          f.stamina + (SaberRules.staminaRegenPerSec * dtMs) / 1000,
        );
      }
    }

    for (const f of observed) {
      const self = this.fighter(f.player);
      const previous = self.wrists;
      self.wrists = { left: f.leftWrist, right: f.rightWrist };
      if (now < self.stunnedUntil || (self.swinging && !f.arms[self.hand])) {
        self.swinging = false;
        self.swingFrom = null;
        continue;
      }
      if (!self.swinging) {
        if (!f.arms[self.hand]) self.hand = self.hand === "left" ? "right" : "left";
        else if (Math.abs(f.leftWristSpeed - f.rightWristSpeed) > 0.15) {
          self.hand = f.leftWristSpeed > f.rightWristSpeed ? "left" : "right";
        }
      }
      const tipSpeed = self.hand === "left" ? f.leftWristSpeed : f.rightWristSpeed;
      const tip = self.wrists[self.hand];
      const dir = self.hand === "left" ? f.leftWristDir : f.rightWristDir;
      if (tipSpeed > SaberRules.swingEndSpeed) {
        const magnitude = Math.hypot(dir.x, dir.y);
        if (magnitude > 0) self.aim = { x: -dir.x / magnitude, y: dir.y / magnitude };
      }
      self.tip = tip;

      // Swing start / end from tip speed
      if (
        !self.swinging &&
        !!f.arms[self.hand] &&
        tipSpeed >= SaberRules.swingStartSpeed &&
        now >= self.cooldownUntil &&
        now >= self.recoilUntil
      ) {
        self.swinging = true;
        self.swingReach = 0;
        self.swingFrom = previous?.[self.hand] ?? tip;
      }
      if (self.swinging) {
        if (self.swingFrom) {
          self.swingReach = Math.max(
            self.swingReach,
            Math.hypot(tip.x - self.swingFrom.x, tip.y - self.swingFrom.y),
          );
        }
        if (tipSpeed < SaberRules.swingEndSpeed) {
          if (self.swingReach >= SaberRules.minSwingTravel) {
            committed.push(f.player);
          }
          self.swinging = false;
          self.swingFrom = null;
          self.cooldownUntil = now + SaberRules.swingCooldownMs;
        }
      }

      // Sidestep (dodge) spends stamina
      if (Math.abs(f.lean) > 0.4 && now - self.lastStepMs > 200) {
        const cost = SaberRules.stepStamina.left;
        if (self.stamina >= cost || self.stamina >= SaberRules.windedRecoverAt) {
          if (self.stamina >= cost) {
            self.stamina -= cost;
            self.lastStepMs = now;
          }
        }
      }
    }

    for (const player of committed) {
      if (this.p1.hp <= 0 || this.p2.hp <= 0) break;
      this.resolveCommittedSwing(player, now);
    }

    if (this.p1.hp <= 0 || this.p2.hp <= 0) this.endRound();
  }

  private resolveCommittedSwing(attacker: PlayerId, now: number): void {
    const defenderId = this.other(attacker);
    const def = this.fighter(defenderId);
    if (!def.wrists || now < def.stunnedUntil || now < this.fighter(attacker).stunnedUntil) return;

    if (this.guardActive[defenderId]) {
      // Guard break when attack aligns with a static guard (simplified angle proxy)
      const atk = this.fighter(attacker);
      const aligned =
        def.swingFrom === null &&
        Math.abs(atk.tip.x - def.tip.x) * 180 < SaberRules.guardMatchDeg;
      if (aligned) {
        def.stunnedUntil = now + SaberRules.stunMs;
        this.flash = "GUARD BREAK";
        this.flashUntil = now + 500;
        this.notable.push(`${attacker} broke guard`);
        return;
      }
      def.recoilUntil = now + SaberRules.recoilMs;
      this.flash = "BLOCKED";
      this.flashUntil = now + 400;
      this.notable.push("blade clash");
      return;
    }

    let dmg = SaberRules.damage;
    if (this.rules.target === attacker) dmg *= this.rules.damageMultiplier;
    def.hp = Math.max(0, def.hp - dmg);
    this.flash = `HIT  −${Math.round(dmg)}`;
    this.flashUntil = now + 450;
    this.notable.push(`${attacker} struck ${defenderId}`);
  }

  private endRound(): void {
    const winner: PlayerId = this.p1.hp > this.p2.hp ? "p1" : "p2";
    this.fighter(winner).wins += 1;
    if (this.fighter(winner).wins >= 2 || this.round >= 3) {
      this.finished = true;
      this.result = {
        winner,
        scores: { p1: this.p1.wins, p2: this.p2.wins },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
      return;
    }
    this.round += 1;
    const w1 = this.p1.wins;
    const w2 = this.p2.wins;
    this.p1 = Saber.fresh();
    this.p2 = Saber.fresh();
    this.p1.wins = w1;
    this.p2.wins = w2;
    this.guardActive = { p1: false, p2: false };
    this.flash = `ROUND ${this.round}`;
    this.flashUntil = performance.now() + 800;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const now = performance.now();
    ctx.save();
    ctx.fillStyle = "#14151c";
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(23);
    ctx.fillText(`ROUND ${this.round}  ·  ${this.p1.wins}–${this.p2.wins}`, w / 2, 32);
    ctx.font = CanvasFonts.label(18);
    ctx.fillText("↗ Swing one wrist in a wide arc   ·   × Cross arms to guard", w / 2, 60, w - 30);
    ctx.fillStyle = "#292b36";
    ctx.fillRect(w / 2 - 1, 114, 2, h - 210);
    const flash = now < this.flashUntil;
    (["p1", "p2"] as const).forEach((id, i) => {
      const f = this.fighter(id);
      const half = w / 2;
      const left = i * half;
      const color = i ? "#d1fa62" : "#ff9866";
      const cx = left + half / 2;
      const guarding = this.guardActive[id];
      const status = !f.wrists ? "STEP INTO FRAME" : now < f.stunnedUntil ? "! STUNNED" :
        guarding ? "× GUARDING" : f.swinging ? "↗ SWINGING" : now < f.cooldownUntil ? "RECOVERING" : "READY";
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.label(19);
      ctx.fillText(`P${i + 1}  ·  ${status}`, cx, 104, half - 24);
      if (f.wrists) {
        const bodyX = cx - Math.max(-1, Math.min(1, f.lean)) * 25;
        const bodyY = h * 0.54;
        ctx.strokeStyle = "#545767";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(bodyX, bodyY - 22, 13, 0, Math.PI * 2);
        ctx.moveTo(bodyX, bodyY - 8);
        ctx.lineTo(bodyX, bodyY + 35);
        ctx.stroke();
        const cropMid = i === 0 ? 0.25 : 0.75;
        const gripX = cx - Math.max(-0.25, Math.min(0.25, f.tip.x - cropMid)) * half * 1.4;
        const gripY = h * (0.31 + Math.max(0, Math.min(1, f.tip.y)) * 0.36);
        ctx.strokeStyle = color;
        ctx.lineWidth = f.swinging ? 8 : 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (guarding) {
          ctx.moveTo(bodyX - 22, bodyY + 14);
          ctx.lineTo(bodyX + 22, bodyY - 12);
          ctx.moveTo(bodyX + 22, bodyY + 14);
          ctx.lineTo(bodyX - 22, bodyY - 12);
        } else {
          ctx.moveTo(gripX, gripY);
          ctx.lineTo(gripX + f.aim.x * 47, gripY + f.aim.y * 47);
        }
        ctx.stroke();
      }
      ctx.font = CanvasFonts.label(16);
      ctx.fillStyle = "#f4f4f0";
      ctx.fillText(`${Math.round(f.hp)} HP  ·  ${Math.round(f.stamina)} STAMINA`, cx, h - 61);
      Saber.drawHp(ctx, left + 24, h - 46, half - 48, f.hp, color);
    });
    if (flash) {
      ctx.fillStyle = "#272a36";
      ctx.fillRect(w / 2 - 120, h - 119, 240, 38);
      ctx.font = CanvasFonts.title(20);
      ctx.fillStyle = "#f4f4f0";
      ctx.fillText(this.flash, w / 2, h - 93, 224);
    }
    ctx.restore();
  }

  private static drawHp(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    hp: number,
    color: string,
  ): void {
    ctx.strokeStyle = "#f4f4f0";
    ctx.strokeRect(x, y, width, 14);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width * (hp / SaberRules.startingHealth), 14);
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return (
      this.result ?? {
        winner: "draw",
        scores: { p1: this.p1.wins, p2: this.p2.wins },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return {
      p1hp: Math.round(this.p1.hp),
      p2hp: Math.round(this.p2.hp),
      round: this.round,
    };
  }

  destroy(): void {}
}
