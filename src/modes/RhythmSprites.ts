import { CanvasFonts } from "../shell/CanvasFonts";
import { MotionFigure, type FigureRig } from "./MotionFigure";

export type RhythmMove = "block" | "uppercut" | "hook";

/** Original movement sprites, drawn at canvas resolution. */
export class RhythmSprites {
  static readonly COLORS = { block: "#bfb0ff", uppercut: "#ffb387", hook: "#8af6e2" };
  private static readonly LEGS = [[{ x: -20, y: 4 }, { x: -27, y: 46 }, { x: -41, y: 82 }],
    [{ x: 20, y: 4 }, { x: 30, y: 43 }, { x: 44, y: 82 }]] as const;
  private static readonly GUARD = RhythmSprites.rig([-46, -16, -25, -43], [46, -16, 25, -43]);
  private static readonly MOVES = {
    block: RhythmSprites.rig([-49, -20, 12, -57], [49, -24, -10, -63]),
    uppercut: RhythmSprites.rig([-47, -17, -25, -43], [62, -66, 52, -110]),
    hook: RhythmSprites.rig([-57, -36, -104, -49], [44, -16, 19, -40]),
  };

  private static rig(l: readonly number[], r: readonly number[]): FigureRig {
    const arm = (x: number, [ex, ey, wx, wy]: readonly number[]) => [{ x, y: -45 }, { x: ex!, y: ey! }, { x: wx!, y: wy! }] as const;
    return { arms: [arm(-25, l), arm(25, r)], legs: RhythmSprites.LEGS };
  }

  static draw(ctx: CanvasRenderingContext2D, move: RhythmMove, x: number, y: number, size: number, phase: number, label = false): void {
    const color = RhythmSprites.COLORS[move];
    const rig = MotionFigure.mix(RhythmSprites.GUARD, RhythmSprites.MOVES[move], phase);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 60, size / 60);
    ctx.fillStyle = "#0a1a20";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, 2 * Math.PI);
    ctx.clip();
    MotionFigure.draw(ctx, 2, 8, 0.245, rig, color);
    ctx.restore();
    ctx.fillStyle = ctx.strokeStyle = "#f6ffff";
    ctx.lineWidth = 2;
    ctx.lineJoin = ctx.lineCap = "round";
    const arrow = (a: number, b: number, c: number, d: number) => {
      const angle = Math.atan2(d - b, c - a);
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
      ctx.lineTo(c - 6 * Math.cos(angle - 0.66), d - 6 * Math.sin(angle - 0.66));
      ctx.moveTo(c, d);
      ctx.lineTo(c - 6 * Math.cos(angle + 0.66), d - 6 * Math.sin(angle + 0.66));
    };
    ctx.beginPath();
    if (move === "block") {
      arrow(-26, 3, -12, 3);
      arrow(26, 3, 12, 3);
    } else if (move === "uppercut") {
      arrow(23, 12, 23, -17);
    } else {
      arrow(13, -16, -23, -16);
    }
    ctx.stroke();
    ctx.restore();
    if (label) {
      ctx.font = CanvasFonts.hud(10);
      ctx.fillStyle = color;
      ctx.fillText(move.toUpperCase(), x, y + size / 2 + 10);
    }
  }

  static burst(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, progress: number, success: boolean): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = (1 - progress) ** 1.5;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    const radius = 20 + 50 * progress;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.75, radius * 0.64, 0, 0, 2 * Math.PI);
    ctx.stroke();
    if (success) {
      ctx.fillStyle = color;
      for (let i = 0; i < 12; i++) {
        ctx.save();
        ctx.rotate(i * 2 * Math.PI / 12 + progress * 0.2);
        ctx.fillRect(radius, -1.3, 7 + (i % 3) * 4, 3);
        ctx.restore();
      }
    }
    ctx.restore();
  }
}
