import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, PlayerId, Vec2 } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";
import { ArtPoint, ArtPose, DuelMotionArt } from "./DuelMotionArt";
import type { MarkerPoint } from "../shell/SaberMarker";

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
  static readonly minSwingTravel = 0.72; // Relative to torso length.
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
  hitAt: number;
  trail: Array<{ x: number; y: number; ax: number; ay: number; at: number }>;
}

class SaberArt {
  private static image: HTMLImageElement | undefined;
  private static readonly READY: ArtPose = {
    head: [0, -101], neck: [0, -82], waist: [0, -44],
    arms: [[[12, -81], [24, -64], [38, -72]], [[-12, -81], [-24, -62], [-7, -61]]],
    legs: [[[9, -44], [21, -24], [32, -4]], [[-9, -44], [-19, -25], [-29, -4]]],
  };
  private static readonly GUARD: ArtPose = {
    ...SaberArt.READY,
    arms: [[[13, -82], [10, -65], [-17, -91]], [[-13, -82], [-10, -65], [17, -91]]],
  };
  private static readonly TARGET: ArtPose = {
    ...SaberArt.READY,
    arms: [[[12, -81], [20, -61], [17, -42]], [[-12, -81], [-20, -61], [-17, -42]]],
  };

  static load(): void {
    if (SaberArt.image || typeof Image === "undefined") return;
    SaberArt.image = new Image();
    SaberArt.image.src = `${import.meta.env.BASE_URL}guides/saber/blade.png`;
  }

  private static blade(ctx: CanvasRenderingContext2D, hand: ArtPoint, angle: number, color: string, length: number): void {
    ctx.save();
    ctx.translate(...hand);
    ctx.rotate(angle + Math.PI / 2);
    const base: ArtPoint = [0, -length * 0.15];
    const tip: ArtPoint = [0, -length];
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    DuelMotionArt.line(ctx, color, 5, base, tip);
    ctx.shadowBlur = 0;
    ctx.globalAlpha *= 0.84;
    DuelMotionArt.line(ctx, color, 10, base, tip);
    ctx.globalAlpha = Math.min(1, ctx.globalAlpha / 0.84);
    const image = SaberArt.image;
    if (image?.complete && image.naturalWidth) {
      const scale = length / 307.4;
      ctx.drawImage(image, -40 * scale, -333 * scale, 80 * scale, 384 * scale);
    } else {
      DuelMotionArt.line(ctx, "#dff9ff", 2.7, base, tip);
      DuelMotionArt.line(ctx, "#758da0", 7, [0, -length * 0.15], [0, length * 0.1]);
      DuelMotionArt.line(ctx, "#e2eef7", 2, [-1.6, -length * 0.10], [-1.6, length * 0.07]);
    }
    ctx.restore();
  }

  private static sweep(ctx: CanvasRenderingContext2D, hand: ArtPoint, angle: number, distance: number, color: string): void {
    const span = 0.95;
    for (let i = 0; i < 9; i++) {
      const from = angle - span + i * span / 9;
      const to = from + span / 9 + 0.025;
      ctx.globalAlpha = 0.05 + 0.055 * i;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 + 0.8 * i;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(...hand, distance, from, to);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  static guide(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, guard: boolean, now: number): void {
    const tint = guard ? "#c8ff91" : "#80dfff";
    DuelMotionArt.stage(ctx, x, y, width, height, tint);
    const scale = Math.min(width / (guard ? 190 : 250), (height - 48) / 165);
    const t = DuelMotionArt.reduced() ? 0.82 : (1 - Math.cos(now * Math.PI * 2 / 1700)) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, width - 2, height - 27);
    ctx.clip();
    ctx.translate(x + width * (guard ? 0.5 : 0.39), y + height - 39);
    ctx.scale(scale, scale);
    if (guard) {
      ctx.globalAlpha = 0.18 * t;
      DuelMotionArt.fighter(ctx, SaberArt.READY, tint, "visor");
      ctx.globalAlpha = 1;
      DuelMotionArt.fighter(ctx, DuelMotionArt.mix(SaberArt.READY, SaberArt.GUARD, t), tint, "visor");
      if (t > 0.5) {
        DuelMotionArt.line(ctx, "#c8ff91", 2.4, [-35, -106], [-24, -116], [24, -116], [35, -106]);
        DuelMotionArt.line(ctx, "#c8ff91", 2.4, [-24, -65], [-33, -72], [-36, -83]);
        DuelMotionArt.line(ctx, "#c8ff91", 2.4, [36, -83], [33, -72], [24, -65]);
      }
    } else {
      const reach: ArtPoint = [32 + t * 19, -69 + Math.sin(t * Math.PI) * -9];
      const angle = -1.48 + t * 1.84;
      const pose = DuelMotionArt.mix(SaberArt.READY, {
        ...SaberArt.READY, head: [7, -101], neck: [4, -82],
        arms: [[[15, -81], [31, -71], reach], SaberArt.READY.arms[1]],
      }, t);
      const hand = pose.arms[0][2];
      SaberArt.sweep(ctx, hand, angle, 93, tint);
      SaberArt.blade(ctx, hand, angle, tint, 93);
      DuelMotionArt.fighter(ctx, pose, tint, "visor");
    }
    ctx.restore();
    DuelMotionArt.label(ctx, guard ? "CROSS GUARD" : "WIDE SWING", x + width / 2, y + height - 13, tint);
  }

  static live(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number,
    fighter: SaberFighter, enemy: boolean, guard: boolean, target: boolean, solo: boolean, now: number): void {
    const color = enemy ? "#c8ff91" : "#80dfff";
    DuelMotionArt.stage(ctx, x, y, width, height, color);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, width - 2, height - 27);
    ctx.clip();
    const scale = Math.min(width / 197, (height - 40) / 147);
    ctx.translate(x + width / 2, y + height - 39);
    ctx.scale(scale, scale);
    const lean = Math.max(-1, Math.min(1, fighter.lean)) * 15;
    const hit = Math.max(0, 1 - (now - fighter.hitAt) / 460);
    const wristCenter = solo ? 0.5 : enemy ? 0.75 : 0.25;
    const gripAt = (px: number, py: number): ArtPoint => [
      -Math.max(-0.29, Math.min(0.29, px - wristCenter)) * 167,
      -50 - (1 - Math.max(0, Math.min(1, py))) * 66,
    ];
    const tracked = !!fighter.wrists;
    const grip: ArtPoint = tracked ? gripAt(fighter.tip.x, fighter.tip.y) : SaberArt.READY.arms[0][2];
    const pose: ArtPose = target ? SaberArt.TARGET : guard ? SaberArt.GUARD : {
      ...SaberArt.READY, head: [-lean, -101], neck: [-lean, -82],
      arms: [[[12 - lean, -81], [(grip[0] + 12 - lean) / 2, (grip[1] - 68) / 2], grip], SaberArt.READY.arms[1]],
    };
    if (!tracked && !target) ctx.globalAlpha = 0.42;
    if (tracked && !guard) {
      if (!DuelMotionArt.reduced()) {
        const recent = fighter.trail.filter((sample) => now - sample.at < 260);
        for (let i = 1; i < recent.length; i++) {
          const a = recent[i - 1], b = recent[i];
          const p = gripAt(a.x, a.y), q = gripAt(b.x, b.y);
          ctx.globalAlpha = 0.14 + (1 - (now - b.at) / 260) * 0.55;
          DuelMotionArt.line(ctx, color, 1 + i * 0.35, [p[0] + a.ax * 60, p[1] + a.ay * 60], [q[0] + b.ax * 60, q[1] + b.ay * 60]);
        }
        ctx.globalAlpha = 1;
      }
      SaberArt.blade(ctx, grip, Math.atan2(fighter.aim.y, fighter.aim.x), color, 64);
    }
    DuelMotionArt.fighter(ctx, pose, color, "visor");
    if (target) {
      DuelMotionArt.oval(ctx, [0, -63], 12, 12, "#172021");
      DuelMotionArt.oval(ctx, [0, -63], 8, 8, color);
      DuelMotionArt.oval(ctx, [0, -63], 4, 4, "#172021");
    }
    if (hit > 0) DuelMotionArt.burst(ctx, 10, -78, 36, DuelMotionArt.reduced() ? 0.28 : 1 - hit, "#fff6ae");
    ctx.restore();
    const state = target ? "TARGET" : !tracked ? "NO TRACK" : now < fighter.stunnedUntil ? "STUNNED" :
      guard ? "GUARD" : fighter.swinging ? "SWING" : "LIVE";
    DuelMotionArt.label(ctx, target ? state : `${enemy ? "P2" : "P1"} / ${state}`, x + width / 2, y + height - 13, color);
  }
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
  private solo = false;
  private elapsed = 0;
  private clock = 0;
  private cameraAspect = 16 / 9;
  private practiceDamage = 0;
  private practiceHits = 0;
  private markerEnabled = false;
  private marker: Partial<Record<PlayerId, MarkerPoint>> = {};
  private previousMarker: Partial<Record<PlayerId, MarkerPoint>> = {};
  private previousFeatures: Partial<Record<PlayerId, PlayerFeatures>> = {};
  private static readonly SOLO_ROUND_MS = 25000;
  private guardActive: Record<PlayerId, boolean> = { p1: false, p2: false };
  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.solo = ctx.solo ?? false;
    this.elapsed = 0;
    this.clock = 0;
    this.cameraAspect = ctx.cameraAspect ?? 16 / 9;
    this.practiceDamage = this.practiceHits = 0;
    this.markerEnabled = false;
    this.marker = {};
    this.previousMarker = {};
    this.previousFeatures = {};
    SaberArt.load();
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
      hitAt: -Infinity,
      trail: [],
    };
  }

  private fighter(id: PlayerId): SaberFighter {
    return id === "p1" ? this.p1 : this.p2;
  }

  private other(id: PlayerId): PlayerId {
    return id === "p1" ? "p2" : "p1";
  }

  setMarkers(enabled: boolean, markers: Partial<Record<PlayerId, MarkerPoint>> = {}): void {
    if (enabled !== this.markerEnabled) {
      this.previousMarker = {};
      for (const f of [this.p1, this.p2]) {
        f.swinging = false;
        f.swingFrom = null;
        f.wrists = null;
      }
    }
    this.markerEnabled = enabled;
    this.marker = markers;
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], _poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    const active = this.solo ? features.filter((f) => f.player === "p1") : features;
    this.sweat += active.reduce((s, f) => s + f.energy, 0);
    const now = this.clock += dtMs;
    const observed = active.filter((f) => f.limbDirections[8] && (f.arms.left || f.arms.right));

    const committed: PlayerId[] = [];
    for (const id of ["p1", "p2"] as PlayerId[]) {
      const f = this.fighter(id);
      const tracked = observed.find((feature) => feature.player === id);
      this.guardActive[id] = !!tracked && now >= f.stunnedUntil &&
        (tracked.armsCrossed || events.some((e) => e.player === id && e.type === "block"));
      f.lean = tracked?.lean ?? 0;
      if (!tracked) {
        delete this.previousFeatures[id];
        delete this.previousMarker[id];
        f.wrists = null;
        f.swinging = false;
        f.swingFrom = null;
        f.trail = [];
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
      if (this.previousFeatures[f.player] === f) continue;
      this.previousFeatures[f.player] = f;
      const previous = self.wrists;
      self.wrists = { left: f.leftWrist, right: f.rightWrist };
      if (now < self.stunnedUntil || (self.swinging && !f.arms[self.hand])) {
        self.swinging = false;
        self.swingFrom = null;
        continue;
      }
      const marker = this.marker[f.player];
      const priorMarker = this.previousMarker[f.player];
      if (this.markerEnabled && f.player === "p1") {
        if (!marker || !priorMarker || marker.hand !== priorMarker.hand || marker.at - priorMarker.at > 250) {
          this.previousMarker[f.player] = marker;
          self.swinging = false;
          self.swingFrom = null;
          if (marker) {
            self.tip = marker.point;
            self.wrists[marker.hand] = marker.point;
          }
          continue;
        }
        if (marker.at <= priorMarker.at) continue;
        this.previousMarker[f.player] = marker;
        self.hand = marker.hand;
        self.wrists[self.hand] = marker.point;
      } else if (!self.swinging) {
        if (!f.arms[self.hand]) self.hand = self.hand === "left" ? "right" : "left";
        else if (Math.abs(f.leftWristSpeed - f.rightWristSpeed) > 0.15) {
          self.hand = f.leftWristSpeed > f.rightWristSpeed ? "left" : "right";
        }
      }
      const tip = self.wrists[self.hand];
      const dir = marker && priorMarker ? { x: tip.x - priorMarker.point.x, y: tip.y - priorMarker.point.y }
        : self.hand === "left" ? f.leftWristDir : f.rightWristDir;
      const tipSpeed = marker && priorMarker
        ? Math.hypot(dir.x * this.cameraAspect, dir.y) * 1000 / ((marker.at - priorMarker.at) * f.torsoLen)
        : self.hand === "left" ? f.leftWristSpeed : f.rightWristSpeed;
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
        const last = self.trail[self.trail.length - 1];
        if (!last || last.x !== tip.x || last.y !== tip.y) {
          self.trail = [...self.trail.filter((sample) => now - sample.at < 260),
            { ...tip, ax: self.aim.x, ay: self.aim.y, at: now }].slice(-11);
        }
        if (self.swingFrom) {
          self.swingReach = Math.max(
            self.swingReach,
            Math.hypot((tip.x - self.swingFrom.x) * this.cameraAspect, tip.y - self.swingFrom.y) / f.torsoLen,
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

    if (this.p1.hp <= 0 || this.p2.hp <= 0 || (this.solo && this.elapsed >= Saber.SOLO_ROUND_MS)) this.endRound();
  }

  private resolveCommittedSwing(attacker: PlayerId, now: number): void {
    const defenderId = this.other(attacker);
    const def = this.fighter(defenderId);
    const practiceTarget = this.solo && defenderId === "p2";
    if ((!practiceTarget && !def.wrists) || now < def.stunnedUntil || now < this.fighter(attacker).stunnedUntil) return;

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
    if (practiceTarget) {
      this.practiceDamage += Math.min(def.hp, dmg);
      this.practiceHits++;
    }
    def.hp = Math.max(0, def.hp - dmg);
    def.hitAt = now;
    this.flash = `HIT  −${Math.round(dmg)}`;
    this.flashUntil = now + 450;
    this.notable.push(`${attacker} struck ${defenderId}`);
  }

  private endRound(): void {
    const winner: PlayerId | "draw" = this.solo && this.p1.hp === this.p2.hp ? "draw" : this.p1.hp > this.p2.hp ? "p1" : "p2";
    if (winner !== "draw") this.fighter(winner).wins += 1;
    if (this.p1.wins >= 2 || this.p2.wins >= 2 || this.round >= 3) {
      this.finished = true;
      this.result = {
        winner: this.p1.wins === this.p2.wins ? "draw" : this.p1.wins > this.p2.wins ? "p1" : "p2",
        scores: this.scores(),
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
      return;
    }
    this.round += 1;
    this.elapsed = 0;
    const w1 = this.p1.wins;
    const w2 = this.p2.wins;
    this.p1 = Saber.fresh();
    this.p2 = Saber.fresh();
    this.p1.wins = w1;
    this.p2.wins = w2;
    this.guardActive = { p1: false, p2: false };
    this.flash = `ROUND ${this.round}`;
    this.flashUntil = this.clock + 800;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const now = this.clock;
    ctx.save();
    ctx.fillStyle = "#11151a";
    ctx.fillRect(0, 0, w, 66);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(18);
    ctx.fillText(`${this.solo ? "PRACTICE" : "ROUND"} ${this.round}/3   ·   ${this.p1.wins}–${this.p2.wins}`, w / 2, 24);
    if (this.solo) {
      ctx.fillStyle = "#80dfff";
      ctx.font = CanvasFonts.label(13);
      ctx.fillText(`${Math.ceil(Math.max(0, Saber.SOLO_ROUND_MS - this.elapsed) / 1000)}s`, w / 2, 48);
    }
    const guideTop = 78;
    const guideHeight = h - guideTop - 15;
    const width = (w - 24 - 3 * 8) / 4;
    (["p1", "p2"] as const).forEach((id, i) => {
      const f = this.fighter(id);
      const color = i ? "#c8ff91" : "#80dfff";
      const target = this.solo && i === 1;
      const tileX = 12 + i * (width + 8);
      const meterWidth = Math.min(w * 0.33, 260);
      const meterX = i ? w - 14 - meterWidth : 14;
      ctx.textAlign = i ? "right" : "left";
      ctx.font = CanvasFonts.label(13);
      ctx.fillStyle = "#f4f4f0";
      ctx.fillText(`${target ? "TARGET" : id.toUpperCase()} · ${Math.round(f.hp)} HP`, i ? w - 14 : 14, 22);
      Saber.drawMeter(ctx, meterX, 31, meterWidth, 10, f.hp / SaberRules.startingHealth, color);
      if (!target) Saber.drawMeter(ctx, meterX, 47, meterWidth, 4, f.stamina / SaberRules.staminaMax, "#e1aa66");
      SaberArt.live(ctx, tileX, guideTop, width, guideHeight, f, i === 1, this.guardActive[id], target, this.solo, now);
    });
    SaberArt.guide(ctx, 12 + 2 * (width + 8), guideTop, width, guideHeight, false, now);
    SaberArt.guide(ctx, 12 + 3 * (width + 8), guideTop, width, guideHeight, true, now + 650);
    if (now < this.flashUntil) {
      ctx.fillStyle = "#11151a";
      ctx.fillRect(w * 0.25 - 80, guideTop + 10, 160, 24);
      DuelMotionArt.label(ctx, this.flash, w * 0.25, guideTop + 27, "#fff6ae");
    }
    ctx.restore();
  }

  private static drawMeter(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    fraction: number,
    color: string,
  ): void {
    ctx.fillStyle = "#303a44";
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width * Math.max(0, Math.min(1, fraction)), height);
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return (
      this.result ?? {
        winner: "draw",
        scores: this.scores(),
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      }
    );
  }

  private scores(): Record<PlayerId, number> {
    return this.solo ? { p1: Math.round(this.practiceDamage), p2: 0 } : { p1: this.p1.wins, p2: this.p2.wins };
  }

  getHud(): Record<string, string | number> {
    return {
      p1hp: Math.round(this.p1.hp),
      p2hp: Math.round(this.p2.hp),
      round: this.round,
      ...(this.solo ? { remaining: Saber.SOLO_ROUND_MS - this.elapsed } : {}),
      message: [
        this.markerEnabled ? this.marker.p1 ? "Phone tracked" : "Looking for phone screen" : "",
        this.clock < this.flashUntil ? this.flash : "",
        this.solo ? `${this.practiceHits} ${this.practiceHits === 1 ? "hit" : "hits"} · ${Math.round(this.practiceDamage)} damage` : "",
      ].filter(Boolean).join(" · "),
    };
  }

  destroy(): void {}
}
