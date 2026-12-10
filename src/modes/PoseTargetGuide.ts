import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import { CanvasFonts } from "../shell/CanvasFonts";
import { DuelMotionArt } from "./DuelMotionArt";
import { MotionFigure, type FigureLimb, type FigureRig } from "./MotionFigure";

type Body = readonly [Vec2, Vec2, Vec2, Vec2];
type Target = { label: string; left: Body; right: Body; tilt: number; squat: boolean };
type Arm = [elbowX: number, elbowY: number, handX: number, handY: number];
type Meter = { value: number; rig?: FigureRig; mark?: number };

export class PoseTargetGuide {
  static readonly PLAYERS = ["p1", "p2"] as const;
  static readonly COLORS = { p1: "#ff8754", p2: "#d6ff5a" };
  static readonly TARGETS = {
    t: PoseTargetGuide.target("T-POSE", [-59, -45, -94, -45], [59, -45, 94, -45]),
    y: PoseTargetGuide.target("Y-RAISE", [-51, -76, -77, -106], [51, -76, 77, -106]),
    guard: PoseTargetGuide.target("GUARD", [-39, -15, -16, -51], [39, -15, 16, -51]),
    squat: PoseTargetGuide.target("SQUAT REACH", [-44, -12, -55, 16], [44, -12, 55, 16], 0, true),
    left: PoseTargetGuide.target("LEAN LEFT", [-75, -31, -105, -20], [40, -67, 76, -79], -1),
    right: PoseTargetGuide.target("LEAN RIGHT", [-40, -67, -76, -79], [75, -31, 105, -20], 1),
    wave: PoseTargetGuide.target("WAVE", [-39, -15, -52, 10], [65, -45, 66, -85]),
    cheer: PoseTargetGuide.target("CHEER", [-28, -78, -31, -111], [28, -78, 31, -111]),
  };
  private static readonly REST = PoseTargetGuide.target("", [-34, -12, -37, 25], [34, -12, 37, 25]);

  // Points are artwork coordinates in mirrored player space, not tracking data.
  private static target(label: string, l: Arm, r: Arm, tilt = 0, squat = false): Target {
    const side = (sign: number, arm: Arm): Body => [
      { x: sign * 25 + 20 * tilt, y: -45 + sign * 8 * tilt },
      { x: arm[0], y: arm[1] },
      { x: arm[2], y: arm[3] },
      { x: sign * 20, y: 4 },
    ];
    return { label, left: side(-1, l), right: side(1, r), tilt, squat };
  }

  private static leg(side: Body, squat: boolean): [Vec2, Vec2, Vec2] {
    const hip = side[3];
    const sign = Math.sign(hip.x);
    return [hip, { x: sign * (squat ? 49 : 22), y: squat ? 34 : 48 }, { x: sign * (squat ? 33 : 25), y: squat ? 72 : 89 }];
  }

  private static rig(target: Target): FigureRig {
    const { left: l, right: r, squat } = target;
    const lower = (p: Vec2) => ({ x: p.x, y: p.y + (squat ? 17 : 0) });
    const leg = (side: Body): FigureLimb => {
      const [hip, knee, ankle] = PoseTargetGuide.leg(side, squat);
      return [lower(hip), lower(knee), lower(ankle)];
    };
    return {
      arms: [[lower(l[0]), lower(l[1]), lower(l[2])], [lower(r[0]), lower(r[1]), lower(r[2])]],
      legs: [leg(l), leg(r)],
    };
  }

  static tracked(f: PlayerFeatures, prior: FigureRig | undefined, dt: number): FigureRig | undefined {
    const live = f.limbDirections;
    if (!live?.slice(0, 8).every(Boolean) || !live[8] || !live[9]) return undefined;
    const extend = (a: Vec2, i: number, distance: number): Vec2 => {
      const v = live[i]!;
      return { x: a.x - v.x * distance, y: a.y + v.y * distance };
    };
    const hip = { x: 0, y: 4 + Math.max(0, Math.min(23, f.hipDrop * 45)) };
    const torso = extend(hip, 8, -49);
    const shoulder = Math.max(13, Math.min(29, f.shoulderWidth * 24.5));
    const limb = (base: Vec2, i: number, first: number, second: number): FigureLimb => {
      const joint = extend(base, i, first);
      return [base, joint, extend(joint, i + 1, second)];
    };
    const next: FigureRig = {
      arms: [limb(extend(torso, 9, -shoulder), 0, 34, 35), limb(extend(torso, 9, shoulder), 2, 34, 35)],
      legs: [limb({ x: -20, y: hip.y }, 4, 44, 41), limb({ x: 20, y: hip.y }, 6, 44, 41)],
    };
    return prior ? MotionFigure.mix(prior, next, 1 - Math.exp(-dt / 62)) : next;
  }

  private static segments(target: Target): [Vec2, Vec2][] {
    const { left: l, right: r } = target;
    const [lh, lk, la] = PoseTargetGuide.leg(l, target.squat);
    const [rh, rk, ra] = PoseTargetGuide.leg(r, target.squat);
    return [[l[0], l[1]], [l[1], l[2]], [r[0], r[1]], [r[1], r[2]], [lh, lk], [lk, la], [rh, rk], [rk, ra],
      [{ x: (l[0].x + r[0].x) / 2, y: (l[0].y + r[0].y) / 2 }, { x: 0, y: 4 }], [l[0], r[0]]];
  }

  static match(target: Target, f: PlayerFeatures): { score: number; tracked: boolean } {
    const live = f.limbDirections;
    if (!live) return { score: 0, tracked: false };
    const stance = !target.squat || (f.leftKneeAngle < 150 && f.rightKneeAngle < 150);
    const weights = [1, 1, 1, 1, 0.7, 0.7, 0.7, 0.7, 0.9, 0.4];
    let seen = 0;
    let total = 0;
    const parts = PoseTargetGuide.segments(target).map(([a, b], i) => {
      const vector = live[i];
      if (!vector) return 0;
      seen += 1;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dot = (-vector.x * dx + vector.y * dy) / Math.hypot(dx, dy);
      const error = Math.acos(Math.max(-1, Math.min(1, dot)));
      return Math.exp(-((error / 0.57) ** 2));
    });
    parts.forEach((part, i) => { total += part * weights[i]!; });
    const tracked = seen >= 8 && live.slice(0, 4).every(Boolean);
    const score = total / weights.reduce((a, b) => a + b, 0);
    const armQuality = Math.min((parts[0]! + parts[1]!) / 2, (parts[2]! + parts[3]!) / 2);
    const torso = live[8];
    const tilt = target.tilt === 0 ? 1 : Math.max(0, Math.min(1, (target.tilt * (torso?.x ?? 0) - 0.06) / 0.24));
    const targetQuality = Math.min(score, armQuality * 1.2, stance ? 1 : 0.4, tilt);
    return { score: tracked ? targetQuality : 0, tracked };
  }

  static drawPreview(ctx: CanvasRenderingContext2D, target: Target): void {
    const { width, height } = ctx.canvas;
    const color = "#99f3ff";
    const scale = Math.min(width / 240, height / 250);
    const x = width / 2;
    const floor = height - 20;
    DuelMotionArt.stage(ctx, 0, 0, width, height, color);
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, floor, 53 * scale, 6 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    MotionFigure.draw(ctx, x, floor - 98 * scale, scale, PoseTargetGuide.rig(target), color);
  }

  static draw(
    ctx: CanvasRenderingContext2D, w: number, h: number, detail: string, target: Target, previous: Target | undefined,
    elapsed: number, timer: number, meters: Record<PlayerId, Meter>, solo: boolean, hold?: number,
    flash?: { success: boolean; strength: number },
  ): void {
    const panels = solo ? ["target", "p1"] as const : ["p1", "target", "p2"] as const;
    const cell = Math.min(w / panels.length, 256);
    const origin = (w - cell * panels.length) / 2;
    const scale = Math.min(cell / 237, (h - 96) / 248);
    const floor = h - 64;
    const y = floor - 99 * scale;
    const ease = 1 - (1 - Math.min(1, elapsed / 200)) ** 3;
    const targetRig = MotionFigure.mix(PoseTargetGuide.rig(previous ?? PoseTargetGuide.REST), PoseTargetGuide.rig(target), ease);
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = CanvasFonts.hud(14);
    ctx.fillStyle = "#d4faff";
    ctx.fillText(detail, w / 2, 23, w - 20);
    for (const [i, panel] of panels.entries()) {
      const x = origin + cell * (i + 0.5);
      const isGuide = panel === "target";
      const meter = isGuide ? undefined : meters[panel];
      const color = isGuide ? "#99f3ff" : PoseTargetGuide.COLORS[panel];
      const rig = isGuide ? targetRig : meter?.rig;
      ctx.fillStyle = isGuide ? "#0e2b35" : "#0a1d24";
      ctx.fillRect(x - cell / 2 + 5, 35, cell - 10, h - 47);
      if (isGuide && flash) {
        ctx.globalAlpha = flash.strength * 0.8;
        ctx.strokeStyle = flash.success ? "#b7ff93" : "#ff947a";
        ctx.lineWidth = 2 + flash.strength * 3;
        ctx.strokeRect(x - cell / 2 + 7, 37, cell - 14, h - 51);
        if (flash.success) {
          ctx.fillStyle = ctx.strokeStyle;
          for (let n = 0; n < 10; n++) {
            const angle = n * Math.PI / 5;
            const d = (1 - flash.strength) * 54;
            ctx.fillRect(x + (59 + d) * Math.cos(angle), y + (74 + d) * Math.sin(angle), 3, 3);
          }
        }
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = "#27434b";
      for (const fraction of [0.22, 0.46, 0.7]) {
        ctx.fillRect(x - cell * 0.42, 40 + (floor - 40) * fraction, cell * 0.84, 1);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(x, floor, Math.min(61, cell * 0.28), 8, 0, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.globalAlpha = rig ? 1 : 0.19;
      MotionFigure.draw(ctx, x, y, scale, rig ?? PoseTargetGuide.rig(PoseTargetGuide.REST), color);
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.font = CanvasFonts.hud(14);
      ctx.fillText(isGuide ? target.label : `${panel.toUpperCase()}  ${meter?.rig ? Math.round(meter.value * 100) + "%" : "—"}`, x, h - 37, cell - 18);
      const barW = cell - 44;
      const start = x - barW / 2;
      ctx.fillStyle = "#294044";
      ctx.fillRect(start, h - 27, barW, 5);
      ctx.fillStyle = color;
      ctx.fillRect(start, h - 27, barW * (isGuide ? Math.max(0, timer) : meter?.value ?? 0), 5);
      if (meter?.mark !== undefined) {
        ctx.fillStyle = "#f5ffff";
        ctx.fillRect(start + barW * meter.mark, h - 30, 2, 11);
      }
      if (hold !== undefined && (isGuide || solo)) {
        ctx.fillStyle = "#f5ffff";
        ctx.fillRect(start, h - 18, barW * hold, 2);
      }
    }
    ctx.restore();
  }
}
