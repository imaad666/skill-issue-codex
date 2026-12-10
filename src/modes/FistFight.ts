import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

interface Fighter {
  hp: number;
  blockingUntil: number;
  dodgeUntil: number;
  hitsLanded: number;
  punchesThrown: number;
}

/** Combat tunables + guard-mitigated damage. */
export class CombatRules {
  static readonly MAX_HP = 200;
  static readonly PUNCH_DAMAGE_BASE = 10;
  static readonly UPPERCUT_DAMAGE_BASE = 35;
  static readonly GUARD_MULTIPLIER = 0.2;
  static readonly PUNCH_COOLDOWN_MS = 550;

  static applyDamage(base: number, guarded: boolean): { amount: number; guarded: boolean } {
    const amount = base * (guarded ? CombatRules.GUARD_MULTIPLIER : 1);
    return { amount, guarded };
  }
}

/** Best-of-3 boxing duel. Referee owns hits; pose is input only. */
export class FistFight implements Mode {
  readonly id = "boxing" as const;
  readonly name = "Boxing";
  readonly blurb = "Punches, guard, dodges. Best of 3. Referee decides the hit.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private rules: RuleCard = null!;
  private p1!: Fighter;
  private p2!: Fighter;
  private round = 1;
  private wins: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private flash = "";
  private flashUntil = 0;
  private roundTimeMs = 45000;
  private elapsed = 0;
  private notable: string[] = [];
  private sweat = 0;
  private legalAnnounce = "";

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.p1 = FistFight.fresh();
    this.p2 = FistFight.fresh();
    this.round = 1;
    this.wins = { p1: 0, p2: 0 };
    this.finished = false;
    this.result = null;
    this.elapsed = 0;
    this.notable = [];
    this.sweat = 0;
    this.legalAnnounce = FistFight.announceLegal(this.rules);
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
    this.legalAnnounce = FistFight.announceLegal(rules);
  }

  private static fresh(): Fighter {
    return {
      hp: CombatRules.MAX_HP,
      blockingUntil: 0,
      dodgeUntil: 0,
      hitsLanded: 0,
      punchesThrown: 0,
    };
  }

  private static announceLegal(rules: RuleCard): string {
    if (rules.allowedMoves.includes("all")) return "ALL MOVES LEGAL";
    return `LEGAL: ${rules.allowedMoves.join(" · ").toUpperCase()}`;
  }

  private fighter(id: PlayerId): Fighter {
    return id === "p1" ? this.p1 : this.p2;
  }

  private other(id: PlayerId): PlayerId {
    return id === "p1" ? "p2" : "p1";
  }

  private moveAllowed(type: string, side?: string): boolean {
    const allowed = this.rules.allowedMoves;
    if (allowed.includes("all")) return true;
    if (type === "punch") {
      if (side === "left") return allowed.includes("jab") || allowed.includes("cross");
      return allowed.includes("cross") || allowed.includes("jab");
    }
    if (type === "block") return allowed.includes("block");
    if (type === "dodge") return allowed.includes("dodge");
    return true;
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0);

    const now = performance.now();
    for (const e of events) {
      const self = this.fighter(e.player);
      if (e.type === "block" && this.moveAllowed("block")) {
        const armOk =
          this.rules.blockArm === "either" ||
          this.rules.target !== e.player ||
          !e.side ||
          e.side === this.rules.blockArm;
        if (armOk) self.blockingUntil = now + 420;
      }
      if (e.type === "dodge" && this.moveAllowed("dodge")) {
        self.dodgeUntil = now + 380;
      }
      if (e.type === "punch" && this.moveAllowed("punch", e.side)) {
        self.punchesThrown += 1;
        if (this.rules.target === e.player && this.rules.allowedMoves.includes("jab") && !this.rules.allowedMoves.includes("cross") && !this.rules.allowedMoves.includes("all") && e.side === "right") {
          // jabs-only patch: treat right as illegal miss
          this.flash = `${e.player.toUpperCase()} ILLEGAL CROSS`;
          this.flashUntil = now + 500;
          continue;
        }
        this.resolvePunch(e.player, e.strength, now);
      }
    }

    if (this.p1.hp <= 0 || this.p2.hp <= 0 || this.elapsed >= this.roundTimeMs) {
      this.endRound();
    }
  }

  private resolvePunch(attacker: PlayerId, strength: number, now: number): void {
    const defenderId = this.other(attacker);
    const def = this.fighter(defenderId);
    if (def.dodgeUntil > now) {
      this.flash = `${defenderId.toUpperCase()} DODGED`;
      this.flashUntil = now + 400;
      return;
    }
    const base =
      strength > 0.85 ? CombatRules.UPPERCUT_DAMAGE_BASE : CombatRules.PUNCH_DAMAGE_BASE + strength * 6;
    const guarded = def.blockingUntil > now;
    let { amount: dmg } = CombatRules.applyDamage(base, guarded);
    if (this.rules.target === attacker) dmg *= this.rules.damageMultiplier;
    def.hp = Math.max(0, def.hp - dmg);
    this.fighter(attacker).hitsLanded += 1;
    this.flash = guarded
      ? `GUARDED -${dmg.toFixed(0)}`
      : `HIT ${defenderId.toUpperCase()} -${dmg.toFixed(0)}`;
    this.flashUntil = now + 450;
    this.notable.push(`${attacker} cracked ${defenderId}`);
  }

  private endRound(): void {
    const winner: PlayerId | "draw" =
      this.p1.hp === this.p2.hp ? "draw" : this.p1.hp > this.p2.hp ? "p1" : "p2";
    if (winner !== "draw") this.wins[winner] += 1;

    if (this.wins.p1 >= 2 || this.wins.p2 >= 2 || this.round >= 3) {
      const matchWinner: PlayerId | "draw" =
        this.wins.p1 === this.wins.p2 ? "draw" : this.wins.p1 > this.wins.p2 ? "p1" : "p2";
      this.finished = true;
      this.result = {
        winner: matchWinner,
        scores: { p1: this.wins.p1, p2: this.wins.p2 },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
      return;
    }

    this.round += 1;
    this.p1 = FistFight.fresh();
    this.p2 = FistFight.fresh();
    this.elapsed = 0;
    this.flash = `ROUND ${this.round}`;
    this.flashUntil = performance.now() + 900;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(0, 0, w, 64);
    ctx.font = CanvasFonts.title(18);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`ROUND ${this.round}/3  ${this.legalAnnounce}`, 16, 28);
    ctx.fillText(`P1 ${this.wins.p1}  —  ${this.wins.p2} P2`, 16, 52);

    FistFight.drawHp(ctx, 16, h - 40, w * 0.4, this.p1.hp, "#ff5a00");
    FistFight.drawHp(ctx, w * 0.58, h - 40, w * 0.4, this.p2.hp, "#c8ff00");
    // HP bars use CombatRules.MAX_HP

    if (performance.now() < this.flashUntil) {
      ctx.font = CanvasFonts.title(42);
      ctx.fillStyle = "#ff1e3c";
      ctx.textAlign = "center";
      ctx.fillText(this.flash, w / 2, h * 0.2);
      ctx.textAlign = "left";
    }

    const remain = Math.max(0, (this.roundTimeMs - this.elapsed) / 1000);
    ctx.font = CanvasFonts.hud(16);
    ctx.fillStyle = "#ffb020";
    ctx.fillText(`${remain.toFixed(1)}s`, w / 2 - 20, 28);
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
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, width, 16);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width * (hp / CombatRules.MAX_HP), 16);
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
        sweat: 0,
      }
    );
  }

  getHud(): Record<string, string | number> {
    return {
      round: this.round,
      p1hp: Math.round(this.p1.hp),
      p2hp: Math.round(this.p2.hp),
      p1wins: this.wins.p1,
      p2wins: this.wins.p2,
      legal: this.legalAnnounce,
    };
  }

  destroy(): void {}
}
