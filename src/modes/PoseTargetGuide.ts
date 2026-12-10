import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import { CanvasFonts } from "../shell/CanvasFonts";

type Body = readonly [Vec2, Vec2, Vec2, Vec2];
type Target = { label: string; cue: string; left: Body; right: Body; tilt: number; squat: boolean };
type Arm = [elbowX: number, elbowY: number, handX: number, handY: number];

export class PoseTargetGuide {
  static readonly PLAYERS = ["p1", "p2"] as const;
  static readonly COLORS = { p1: "#ff8754", p2: "#d6ff5a" };
  static readonly TARGETS = {
    t: PoseTargetGuide.target("T-POSE", "Arms straight out", [-59, -45, -94, -45], [59, -45, 94, -45]),
    y: PoseTargetGuide.target("Y-RAISE", "Reach up and out", [-51, -76, -77, -106], [51, -76, 77, -106]),
    guard: PoseTargetGuide.target("GUARD", "Elbows down, fists up", [-39, -15, -16, -51], [39, -15, 16, -51]),
    squat: PoseTargetGuide.target("SQUAT REACH", "Bend both knees, reach down", [-44, -12, -55, 16], [44, -12, 55, 16], 0, true),
    left: PoseTargetGuide.target("LEAN LEFT", "Tilt left, arms wide", [-75, -31, -105, -20], [40, -67, 76, -79], -1),
    right: PoseTargetGuide.target("LEAN RIGHT", "Tilt right, arms wide", [-40, -67, -76, -79], [75, -31, 105, -20], 1),
    wave: PoseTargetGuide.target("WAVE", "Right hand up, left hand down", [-39, -15, -52, 10], [65, -45, 66, -85]),
    cheer: PoseTargetGuide.target("CHEER", "Both hands straight overhead", [-28, -78, -31, -111], [28, -78, 31, -111]),
  };

  // Points are artwork coordinates in mirrored player space, not tracking data.
  private static target(label: string, cue: string, l: Arm, r: Arm, tilt = 0, squat = false): Target {
    const side = (sign: number, arm: Arm): Body => [
      { x: sign * 25 + 20 * tilt, y: -45 + sign * 8 * tilt },
      { x: arm[0], y: arm[1] },
      { x: arm[2], y: arm[3] },
      { x: sign * 20, y: 4 },
    ];
    return { label, cue, left: side(-1, l), right: side(1, r), tilt, squat };
  }

  private static leg(side: Body, squat: boolean): [Vec2, Vec2, Vec2] {
    const hip = side[3];
    const sign = Math.sign(hip.x);
    return [hip, { x: sign * (squat ? 49 : 22), y: squat ? 34 : 48 }, { x: sign * (squat ? 33 : 25), y: squat ? 72 : 89 }];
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

  static drawGhost(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, target: Target): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    const segments = PoseTargetGuide.segments(target);
    const adornments: [Vec2, Vec2][] = [
      [target.left[0], target.left[3]], [target.right[0], target.right[3]], [target.left[3], target.right[3]],
    ];
    const trace = (lines: [Vec2, Vec2][]) => {
      ctx.beginPath();
      for (const [a, b] of lines) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      ctx.stroke();
    };
    ctx.lineCap = "round";
    ctx.strokeStyle = "#061518";
    ctx.lineWidth = 11;
    trace([...segments, ...adornments]);
    ctx.strokeStyle = "#4ad6e5";
    ctx.lineWidth = 3;
    trace(adornments);
    ctx.strokeStyle = "#b2f8ff";
    ctx.lineWidth = 5;
    trace(segments);
    const neck = segments[8]![0];
    ctx.fillStyle = "#b2f8ff";
    ctx.beginPath();
    ctx.ellipse(neck.x, neck.y - 18, 11, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [a, b] of segments.slice(0, 8)) {
      for (const p of [a, b]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  static draw(
    ctx: CanvasRenderingContext2D, w: number, h: number, title: string, detail: string, target: Target,
    timer: number, meters: Record<PlayerId, { value: number; text: string; mark?: number }>,
  ): void {
    ctx.save();
    ctx.fillStyle = "rgba(6,15,20,.86)";
    ctx.fillRect(0, 0, w, 83);
    ctx.textAlign = "center";
    ctx.fillStyle = "#84e8f2";
    ctx.font = CanvasFonts.hud(13);
    ctx.fillText(`${title}  /  ${detail}`, w / 2, 20);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(27);
    ctx.fillText(target.label, w / 2, 48);
    ctx.font = CanvasFonts.hud(13);
    ctx.fillText(target.cue, w / 2, 68);
    ctx.fillStyle = "#19373d";
    ctx.fillRect(0, 79, w, 4);
    ctx.fillStyle = "#84e8f2";
    ctx.fillRect(0, 79, w * Math.max(0, Math.min(1, timer)), 4);

    const ghostSize = Math.min(1.7, w / 370, (h - 127) / 240);
    const ghostY = 83 + (h - 143) * 0.54;
    const ghostW = 232 * ghostSize;
    ctx.fillStyle = "rgba(6,15,20,.72)";
    ctx.fillRect((w - ghostW) / 2, ghostY - 120 * ghostSize, ghostW, 220 * ghostSize);
    PoseTargetGuide.drawGhost(ctx, w / 2, ghostY, ghostSize, target);
    const meterW = Math.min(250, w * 0.37);
    for (const player of PoseTargetGuide.PLAYERS) {
      const x = player === "p1" ? 16 : w - meterW - 16;
      const y = h - 59;
      const meter = meters[player];
      const color = PoseTargetGuide.COLORS[player];
      ctx.fillStyle = "rgba(6,15,20,.9)";
      ctx.fillRect(x - 6, y, meterW + 12, 47);
      ctx.font = CanvasFonts.hud(14);
      ctx.textAlign = "left";
      ctx.fillStyle = "#f4f4f0";
      ctx.fillText(`${player.toUpperCase()}  ${meter.text}`, x, y + 19, meterW);
      ctx.fillStyle = "#294044";
      ctx.fillRect(x, y + 27, meterW, 8);
      ctx.fillStyle = color;
      ctx.fillRect(x, y + 27, meterW * meter.value, 8);
      if (meter.mark !== undefined) {
        ctx.fillStyle = "#fff";
        ctx.fillRect(x + meterW * meter.mark, y + 24, 2, 14);
      }
    }
    ctx.restore();
  }
}
