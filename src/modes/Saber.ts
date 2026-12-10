import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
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
  readonly onlineCapable = false;
  readonly split = { type: "soft" as const, marginPct: 0.1 };

  private rules!: RuleCard;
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
    this.p1 = Saber.fresh();
    this.p2 = Saber.fresh();
    this.round = 1;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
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

    // Stamina regen after delay
    for (const id of ["p1", "p2"] as PlayerId[]) {
      const f = this.fighter(id);
      if (now - f.lastStepMs >= SaberRules.staminaRegenDelayMs) {
        f.stamina = Math.min(
          SaberRules.staminaMax,
          f.stamina + (SaberRules.staminaRegenPerSec * dtMs) / 1000,
        );
      }
    }

    for (const f of features) {
      const self = this.fighter(f.player);
      if (now < self.stunnedUntil) continue;
      this.guardActive[f.player] = f.armsCrossed;
      const tipSpeed = Math.max(f.leftWristSpeed, f.rightWristSpeed);
      const tip =
        f.leftWristSpeed >= f.rightWristSpeed
          ? { ...f.leftWrist }
          : { ...f.rightWrist };
      self.tip = tip;

      // Swing start / end from tip speed
      if (
        !self.swinging &&
        tipSpeed >= SaberRules.swingStartSpeed &&
        now >= self.cooldownUntil &&
        now >= self.recoilUntil
      ) {
        self.swinging = true;
        self.swingReach = 0;
        self.swingFrom = { ...tip };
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
            this.resolveCommittedSwing(f.player, now);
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

    for (const e of events) {
      if (e.type === "block") this.guardActive[e.player] = true;
    }

    if (this.p1.hp <= 0 || this.p2.hp <= 0) this.endRound();
  }

  private resolveCommittedSwing(attacker: PlayerId, now: number): void {
    const defenderId = this.other(attacker);
    const def = this.fighter(defenderId);
    if (now < def.stunnedUntil) return;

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
    this.flash = `HIT -${dmg}`;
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
    this.flash = `ROUND ${this.round}`;
    this.flashUntil = performance.now() + 800;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 56);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(16);
    ctx.fillText(`SABER R${this.round}  P1 ${this.p1.wins}-${this.p2.wins} P2`, 16, 28);
    ctx.fillText(`STA ${Math.round(this.p1.stamina)}/${Math.round(this.p2.stamina)}`, 16, 48);
    Saber.drawHp(ctx, 16, h - 36, w * 0.4, this.p1.hp, "#ff5a00");
    Saber.drawHp(ctx, w * 0.58, h - 36, w * 0.4, this.p2.hp, "#c8ff00");
    if (performance.now() < this.flashUntil) {
      ctx.font = CanvasFonts.title(36);
      ctx.fillStyle = "#ff1e3c";
      ctx.textAlign = "center";
      ctx.fillText(this.flash, w / 2, h * 0.2);
      ctx.textAlign = "left";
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
      pairUrl: "https://example.com/saber-pair",
    };
  }

  destroy(): void {}
}
