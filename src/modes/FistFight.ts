import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";
import { ArtPose, DuelMotionArt } from "./DuelMotionArt";

interface Fighter {
  hp: number;
  blockingUntil: number;
  dodgeUntil: number;
  lastPunchAt: number;
  punchShownAt: number;
  punchSide: PoseEvent["side"];
  struckAt: number;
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

class BoxingArt {
  private static readonly GUARD: ArtPose = {
    head: [4, -105], neck: [-5, -87], waist: [-9, -48],
    arms: [[[4, -85], [24, -69], [29, -96]], [[-14, -85], [-7, -69], [12, -94]]],
    legs: [[[-5, -48], [16, -24], [28, -2]], [[-18, -49], [-27, -26], [-37, -2]]],
  };
  private static readonly PUNCH: ArtPose = {
    head: [19, -104], neck: [10, -86], waist: [-3, -49],
    arms: [[[21, -85], [51, -89], [79, -94]], [[1, -85], [9, -67], [26, -94]]],
    legs: [[[-1, -49], [26, -26], [36, -2]], [[-14, -49], [-22, -23], [-37, -2]]],
  };
  private static readonly CROSS: ArtPose = {
    ...BoxingArt.PUNCH,
    arms: [[[22, -84], [32, -67], [41, -94]], [[4, -85], [36, -90], [76, -95]]],
  };
  private static readonly DUCK: ArtPose = {
    head: [-13, -78], neck: [-22, -64], waist: [-19, -37],
    arms: [[[-14, -63], [11, -52], [21, -77]], [[-32, -62], [-26, -46], [-10, -72]]],
    legs: [[[-9, -36], [20, -20], [28, -2]], [[-28, -37], [-35, -22], [-37, -2]]],
  };
  private static readonly BRACE: ArtPose = {
    ...BoxingArt.GUARD,
    arms: [[[4, -85], [24, -75], [23, -104]], [[-14, -85], [-7, -73], [11, -104]]],
  };
  private static readonly TARGET: ArtPose = {
    ...BoxingArt.GUARD,
    arms: [[[4, -85], [13, -67], [8, -51]], [[-14, -85], [-24, -61], [-19, -49]]],
  };

  static draw(ctx: CanvasRenderingContext2D, w: number, h: number, now: number, p1: Fighter, p2: Fighter, solo: boolean): void {
    const reduced = DuelMotionArt.reduced();
    const top = 85;
    const height = Math.max(90, h - top - 15);
    const arenaWidth = w * 0.50 - 20;
    DuelMotionArt.stage(ctx, 12, top, arenaWidth, height, "#ff885b");
    const scale = Math.min(arenaWidth / 305, (height - 42) / 153, 1.44);
    const floor = top + height - 43;
    const fighter = (f: Fighter, x: number, flipped: boolean, target = false) => {
      const hit = (now - f.punchShownAt) / 360;
      const striking = hit < 1;
      const p = striking ? reduced ? 1 : Math.sin(Math.PI * Math.min(1, hit) ** 0.58) : 0;
      const knocked = Math.max(0, 1 - (now - f.struckAt) / 440);
      const guarding = f.blockingUntil > now;
      const idle = target ? BoxingArt.TARGET : guarding ? BoxingArt.BRACE : BoxingArt.GUARD;
      const pose = f.dodgeUntil > now ? BoxingArt.DUCK : DuelMotionArt.mix(idle,
        f.punchSide === "left" ? BoxingArt.PUNCH : BoxingArt.CROSS, p);
      ctx.save();
      ctx.translate(x + (flipped ? 1 : -1) * (reduced ? 0 : knocked * 13), floor);
      ctx.scale(flipped ? -scale : scale, scale);
      DuelMotionArt.fighter(ctx, pose, flipped ? "#c8ff91" : "#ff885b", "gloves");
      if (target) {
        DuelMotionArt.oval(ctx, [-6, -68], 12, 12, "#172021");
        DuelMotionArt.oval(ctx, [-6, -68], 8, 8, "#d8ff9e");
        DuelMotionArt.oval(ctx, [-6, -68], 4, 4, "#172021");
      }
      if (knocked > 0) DuelMotionArt.burst(ctx, 29, -91, 29, reduced ? 0.35 : 1 - knocked, "#ffb754");
      ctx.restore();
    };
    fighter(p1, 12 + arenaWidth * 0.26, false);
    fighter(p2, 12 + arenaWidth * 0.75, true, solo);
    DuelMotionArt.label(ctx, solo ? "PRACTICE RING" : "LIVE RING", 12 + arenaWidth / 2, top + height - 14);

    const right = 12 + arenaWidth + 10;
    const tileW = (w - right - 12 - 12) / 3;
    const labels = ["PUNCH", "GUARD", "DODGE"];
    const tint = ["#ff885b", "#99d7ff", "#c8ff91"];
    for (let i = 0; i < 3; i++) {
      const x = right + i * (tileW + 6);
      const phase = ((now + i * 490) % 1760) / 1760;
      const cycle = reduced ? 1 : Math.max(0, Math.sin(phase * Math.PI) ** (i === 0 ? 5 : 2));
      const pose = DuelMotionArt.mix(BoxingArt.GUARD, [BoxingArt.PUNCH, BoxingArt.BRACE, BoxingArt.DUCK][i], cycle);
      DuelMotionArt.stage(ctx, x, top, tileW, height, tint[i]);
      ctx.save();
      const s = Math.min(tileW / 183, (height - 40) / 144);
      ctx.translate(x + tileW * 0.42, floor);
      ctx.scale(s, s);
      if (i === 2 && cycle > 0.18) {
        ctx.globalAlpha = 0.22 * cycle;
        DuelMotionArt.fighter(ctx, BoxingArt.GUARD, tint[i], "gloves");
        ctx.globalAlpha = 1;
        DuelMotionArt.line(ctx, tint[i], 3, [-14, -123], [-35, -111], [-36, -94]);
        DuelMotionArt.polygon(ctx, tint[i], [-43, -103], [-36, -92], [-30, -104]);
      }
      DuelMotionArt.fighter(ctx, pose, tint[i], "gloves");
      if (i === 0 && cycle > 0.72) DuelMotionArt.burst(ctx, 105, -95, 24, reduced ? 0.2 : 1 - cycle, "#ffbf60");
      if (i === 1 && cycle > 0.56) {
        DuelMotionArt.line(ctx, "#99d7ff", 3, [27, -115], [47, -105], [47, -88], [38, -77], [27, -73]);
      }
      ctx.restore();
      DuelMotionArt.label(ctx, labels[i], x + tileW / 2, top + height - 14, tint[i]);
    }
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
  private solo = false;
  private elapsed = 0;
  private notable: string[] = [];
  private sweat = 0;
  private legalAnnounce = "";
  private reportFeedback?: ModeContext["reportFeedback"];

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.solo = ctx.solo ?? false;
    this.reportFeedback = ctx.reportFeedback;
    this.roundTimeMs = this.solo ? 25000 : 45000;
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
      punchShownAt: -Infinity,
      punchSide: undefined,
      struckAt: -Infinity,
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
    const activeFeatures = this.solo ? features.filter((f) => f.player === "p1") : features;
    const activeEvents = this.solo ? events.filter((e) => e.player === "p1") : events;
    const ts = poses?.timestampMs ?? activeEvents[0]?.timestampMs;
    // Set both defenses before resolving either punch. Live features also carry guard on eventless frames.
    if (ts === undefined || ts > this.lastFrame) {
      for (const player of ["p1", "p2"] as const) {
        const f = activeFeatures.find((feature) => feature.player === player);
        const guardArm = this.rules.target === player ? this.rules.blockArm : "either";
        const high = (side: "left" | "right") => this.moveAllowed(player, "block", side) && (f
          ? f.arms[side]?.guarding
          : activeEvents.some((e) => e.player === player && e.type === "block" && e.side === side));
        const guarding = guardArm === "either" ? high("left") && high("right") : high(guardArm);
        this.fighter(player).blockingUntil = guarding ? now + 190 : 0;
      }
    }
    if (ts !== undefined && ts > this.lastFrame) {
      this.lastFrame = ts;
      this.sweat += activeFeatures.reduce((s, f) => s + f.energy, 0);

      for (const e of activeEvents) {
        if (e.type === "dodge" && this.moveAllowed(e.player, "dodge")) {
          this.fighter(e.player).dodgeUntil = now + 380;
        }
      }
      for (const e of activeEvents) {
        if (e.type !== "punch") continue;
        const self = this.fighter(e.player);
        if (!this.moveAllowed(e.player, "punch", e.side)) {
          this.showFlash(`${e.player.toUpperCase()} ILLEGAL ${e.side === "left" ? "JAB" : "CROSS"}`, "info", now);
          continue;
        }
        if (e.timestampMs - self.lastPunchAt < CombatRules.PUNCH_COOLDOWN_MS) continue;
        self.lastPunchAt = e.timestampMs;
        self.punchShownAt = now;
        self.punchSide = e.side;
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
      this.reportFeedback?.({ player: defenderId, kind: "boxing-dodge" });
      return;
    }
    const base =
      strength > 0.85 ? CombatRules.UPPERCUT_DAMAGE_BASE : CombatRules.PUNCH_DAMAGE_BASE + strength * 6;
    const guarded = def.blockingUntil > now;
    let { amount: dmg } = CombatRules.applyDamage(base, guarded);
    if (this.rules.target === attacker) dmg *= this.rules.damageMultiplier;
    def.hp = Math.max(0, def.hp - dmg);
    def.struckAt = now;
    this.fighter(attacker).hitsLanded += 1;
    const defenderLabel = this.solo ? "TARGET" : defenderId.toUpperCase();
    this.showFlash(`${defenderLabel} ${guarded ? "BLOCKED" : "HIT"} −${dmg.toFixed(0)}`,
      guarded ? "guard" : "hit", now);
    if (!this.solo || defenderId === "p1") {
      this.reportFeedback?.({ player: defenderId, kind: guarded ? "boxing-block" : "boxing-hit" });
    }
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
    ctx.fillText(this.solo ? `PRACTICE ${this.round}/3` : `ROUND ${this.round}/3`, 16, 27);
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
    FistFight.drawHp(ctx, w / 2 + 8, 46, barWidth, this.p2, this.solo ? "TARGET" : "P2", "#c8ff00", now);
    BoxingArt.draw(ctx, w, h, now, this.p1, this.p2, this.solo);

    if (now < this.flashUntil) {
      const y = Math.max(111, h * 0.30);
      const width = Math.min(w * 0.42, 315);
      ctx.fillStyle = "rgba(15,15,14,0.91)";
      ctx.fillRect(w * 0.25 - width / 2, y - 19, width, 27);
      ctx.fillStyle = this.flashTone === "hit" ? "#ff6e80" : this.flashTone === "guard" ? "#c8ff00" : "#f4f4f0";
      ctx.font = CanvasFonts.title(17);
      ctx.textAlign = "center";
      ctx.fillText(this.flash, w * 0.25, y, width - 16);
    }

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
      legal: this.legalAnnounce + (this.rules.blockArm === "either" ? "" : ` · ${this.rules.blockArm.toUpperCase()} GUARD ONLY`),
      call: performance.now() < this.flashUntil ? this.flash : "",
    };
  }

  destroy(): void {}
}
