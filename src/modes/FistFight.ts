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
  lastPunchAt: number;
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
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private rules: RuleCard = null!;
  private p1!: Fighter;
  private p2!: Fighter;
  private round = 1;
  private wins: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private flash = "";
  private flashTone: "hit" | "guard" | "info" = "info";
  private flashUntil = 0;
  private lastFrame = -Infinity;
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
    this.flash = "";
    this.flashUntil = 0;
    this.lastFrame = -Infinity;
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
      lastPunchAt: -Infinity,
      hitsLanded: 0,
      punchesThrown: 0,
    };
  }

  private static announceLegal(rules: RuleCard): string {
    if (rules.allowedMoves.includes("all")) return "ALL MOVES LEGAL";
    return `${rules.target.toUpperCase()} LEGAL: ${rules.allowedMoves.join(" · ").toUpperCase()}`;
  }

  private fighter(id: PlayerId): Fighter {
    return id === "p1" ? this.p1 : this.p2;
  }

  private other(id: PlayerId): PlayerId {
    return id === "p1" ? "p2" : "p1";
  }

  private moveAllowed(player: PlayerId, type: "punch" | "block" | "dodge", side?: PoseEvent["side"]): boolean {
    if (this.rules.target !== player) return true;
    const allowed = this.rules.allowedMoves;
    if (type === "block") {
      return (allowed.includes("all") || allowed.includes("block")) &&
        (this.rules.blockArm === "either" || this.rules.blockArm === side);
    }
    if (allowed.includes("all")) return true;
    if (type === "punch") return allowed.includes(side === "left" ? "jab" : "cross");
    return allowed.includes("dodge");
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;

    const now = performance.now();
    const ts = poses?.timestampMs ?? events[0]?.timestampMs;
    if (ts !== undefined && ts > this.lastFrame) {
      this.lastFrame = ts;
      this.sweat += features.reduce((s, f) => s + f.energy, 0);

      // Use both players' current defenses before resolving either player's punch.
      for (const player of ["p1", "p2"] as const) {
        const f = features.find((feature) => feature.player === player);
        const guardArm = this.rules.target === player ? this.rules.blockArm : "either";
        const high = (side: "left" | "right") => this.moveAllowed(player, "block", side) && (f
          ? f.arms[side]?.guarding
          : events.some((e) => e.player === player && e.type === "block" && e.side === side));
        const guarding = guardArm === "either" ? high("left") && high("right") : high(guardArm);
        this.fighter(player).blockingUntil = guarding ? now + 190 : 0;
      }
      for (const e of events) {
        if (e.type === "dodge" && this.moveAllowed(e.player, "dodge")) {
          this.fighter(e.player).dodgeUntil = now + 380;
        }
      }
      for (const e of events) {
        if (e.type !== "punch") continue;
        const self = this.fighter(e.player);
        if (!this.moveAllowed(e.player, "punch", e.side)) {
          this.showFlash(`${e.player.toUpperCase()} ILLEGAL ${e.side === "left" ? "JAB" : "CROSS"}`, "info", now);
          continue;
        }
        if (e.timestampMs - self.lastPunchAt < CombatRules.PUNCH_COOLDOWN_MS) continue;
        self.lastPunchAt = e.timestampMs;
        self.punchesThrown += 1;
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
      this.showFlash(`${defenderId.toUpperCase()} DODGED`, "info", now);
      return;
    }
    const base =
      strength > 0.85 ? CombatRules.UPPERCUT_DAMAGE_BASE : CombatRules.PUNCH_DAMAGE_BASE + strength * 6;
    const guarded = def.blockingUntil > now;
    let { amount: dmg } = CombatRules.applyDamage(base, guarded);
    if (this.rules.target === attacker) dmg *= this.rules.damageMultiplier;
    def.hp = Math.max(0, def.hp - dmg);
    this.fighter(attacker).hitsLanded += 1;
    this.showFlash(`${defenderId.toUpperCase()} ${guarded ? "BLOCKED" : "HIT"} −${dmg.toFixed(0)}`,
      guarded ? "guard" : "hit", now);
    this.notable.push(`${attacker} cracked ${defenderId}`);
  }

  private showFlash(text: string, tone: FistFight["flashTone"], now: number, duration = 500): void {
    this.flash = text;
    this.flashTone = tone;
    this.flashUntil = now + duration;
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
    this.showFlash(`ROUND ${this.round}`, "info", performance.now(), 900);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const transform = ctx.getTransform();
    const w = ctx.canvas.width / (Math.hypot(transform.a, transform.b) || 1);
    const h = ctx.canvas.height / (Math.hypot(transform.c, transform.d) || 1);
    const now = performance.now();
    ctx.save();

    ctx.fillStyle = "rgba(15,15,14,0.86)";
    ctx.fillRect(0, 0, w, 78);
    ctx.font = CanvasFonts.title(18);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`ROUND ${this.round}/3`, 16, 27);
    const remain = Math.max(0, (this.roundTimeMs - this.elapsed) / 1000);
    ctx.textAlign = "center";
    ctx.font = CanvasFonts.hud(16);
    ctx.fillStyle = "#ffb020";
    ctx.fillText(`${remain.toFixed(1)}s`, w / 2, 26);
    ctx.textAlign = "right";
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`${this.wins.p1} — ${this.wins.p2}`, w - 16, 26);
    ctx.textAlign = "left";
    const barWidth = (w - 48) / 2;
    FistFight.drawHp(ctx, 16, 46, barWidth, this.p1, "P1", "#ff5a00", now);
    FistFight.drawHp(ctx, w / 2 + 8, 46, barWidth, this.p2, "P2", "#c8ff00", now);

    if (now < this.flashUntil) {
      const y = Math.max(118, h * 0.30);
      const width = Math.min(w - 32, 380);
      ctx.fillStyle = "rgba(15,15,14,0.91)";
      ctx.fillRect((w - width) / 2, y - 32, width, 48);
      ctx.fillStyle = this.flashTone === "hit" ? "#ff6e80" : this.flashTone === "guard" ? "#c8ff00" : "#f4f4f0";
      ctx.font = CanvasFonts.title(24);
      ctx.textAlign = "center";
      ctx.fillText(this.flash, w / 2, y, width - 22);
    }

    ctx.fillStyle = "rgba(15,15,14,0.86)";
    ctx.fillRect(0, h - 51, w, 51);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(13);
    ctx.fillText("PUNCH: extend + pull back   /   BLOCK: hands up, elbows bent   /   DODGE: lean", w / 2, h - 30, w - 28);
    ctx.fillStyle = "#ffb020";
    ctx.font = CanvasFonts.label(11);
    const arm = this.rules.blockArm === "either" ? "" : ` / ${this.rules.target.toUpperCase()} ${this.rules.blockArm.toUpperCase()} GUARD ONLY`;
    ctx.fillText(this.legalAnnounce + arm, w / 2, h - 13, w - 28);
    ctx.restore();
  }

  private static drawHp(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    fighter: Fighter,
    player: string,
    color: string,
    now: number,
  ): void {
    const guarding = fighter.blockingUntil > now;
    ctx.font = CanvasFonts.label(11);
    ctx.fillStyle = "#f4f4f0";
    ctx.fillText(`${player} · ${Math.round(fighter.hp)} HP${guarding ? " · GUARD" : ""}`, x, y, width);
    ctx.fillStyle = "#403e39";
    ctx.fillRect(x, y + 6, width, 12);
    ctx.fillStyle = color;
    ctx.fillRect(x, y + 6, width * (fighter.hp / CombatRules.MAX_HP), 12);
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
      call: performance.now() < this.flashUntil ? this.flash : "",
    };
  }

  destroy(): void {}
}
