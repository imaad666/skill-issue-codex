import type { Vec2 } from "../pose/types";

export type FigureLimb = readonly [Vec2, Vec2, Vec2];
export type FigureRig = {
  arms: readonly [FigureLimb, FigureLimb];
  legs: readonly [FigureLimb, FigureLimb];
};

/** Original procedural artwork. A common articulated rig keeps targets and live comparisons readable. */
export class MotionFigure {
  static draw(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, rig: FigureRig, color: string): void {
    const [left, right] = rig.arms;
    const [leftLeg, rightLeg] = rig.legs;
    const neck = MotionFigure.mid(left[0], right[0]);
    const waist = MotionFigure.mid(leftLeg[0], rightLeg[0]);
    const head = { x: neck.x + (neck.x - waist.x) * 0.24, y: neck.y - 21 };
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineJoin = ctx.lineCap = "round";

    // Outline and fill the whole figure as one continuous silhouette.
    for (const outline of [true, false]) {
      const extra = outline ? 2.5 : 0;
      ctx.fillStyle = ctx.strokeStyle = outline ? "#07181d" : color;
      for (const limb of rig.legs) {
        MotionFigure.limb(ctx, limb, [13 + extra, 9 + extra, 6 + extra]);
        const foot = limb[2];
        const side = limb[0].x < waist.x ? -1 : 1;
        MotionFigure.ellipse(ctx, { x: foot.x + 4 * side, y: foot.y + 3 }, 10 + extra, 5 + extra);
      }
      for (const limb of rig.arms) {
        MotionFigure.limb(ctx, limb, [10 + extra, 7 + extra, 5 + extra]);
        MotionFigure.ellipse(ctx, limb[2], 6 + extra, 7 + extra);
      }
      ctx.beginPath();
      ctx.moveTo(left[0].x - extra, left[0].y - 8 - extra);
      ctx.quadraticCurveTo(neck.x, neck.y - 12 - extra, right[0].x + extra, right[0].y - 8 - extra);
      ctx.lineTo(right[0].x + extra, right[0].y + 9);
      ctx.lineTo(rightLeg[0].x + extra + 3, rightLeg[0].y + 9 + extra);
      ctx.quadraticCurveTo(waist.x, waist.y + 22 + extra, leftLeg[0].x - extra - 3, leftLeg[0].y + 9 + extra);
      ctx.lineTo(left[0].x - extra, left[0].y + 9);
      ctx.closePath();
      ctx.fill();
      MotionFigure.ellipse(ctx, { x: neck.x, y: neck.y - 10 }, 7 + extra, 10 + extra);
      MotionFigure.ellipse(ctx, head, 13 + extra, 16 + extra);
    }
    ctx.strokeStyle = "#0d282d";
    ctx.lineWidth = 2.8;
    ctx.globalAlpha *= 0.65;
    ctx.beginPath();
    ctx.moveTo(head.x - 7, head.y - 1);
    ctx.quadraticCurveTo(head.x, head.y + 2, head.x + 7, head.y - 1);
    ctx.moveTo(left[0].x + 8, left[0].y + 8);
    ctx.quadraticCurveTo(neck.x, neck.y + 19, right[0].x - 8, right[0].y + 8);
    ctx.stroke();
    ctx.globalAlpha *= 0.7;
    ctx.beginPath();
    for (const [, elbow, wrist] of rig.arms) {
      ctx.moveTo(elbow.x, elbow.y);
      ctx.lineTo(elbow.x + (wrist.x - elbow.x) * 0.78, elbow.y + (wrist.y - elbow.y) * 0.78);
    }
    ctx.stroke();
    ctx.restore();
  }

  static mix(a: FigureRig, b: FigureRig, t: number): FigureRig {
    return {
      arms: [MotionFigure.blendLimb(a.arms[0], b.arms[0], t), MotionFigure.blendLimb(a.arms[1], b.arms[1], t)],
      legs: [MotionFigure.blendLimb(a.legs[0], b.legs[0], t), MotionFigure.blendLimb(a.legs[1], b.legs[1], t)],
    };
  }

  private static blendLimb(a: FigureLimb, b: FigureLimb, t: number): FigureLimb {
    const point = (i: number) => ({ x: a[i]!.x + (b[i]!.x - a[i]!.x) * t, y: a[i]!.y + (b[i]!.y - a[i]!.y) * t });
    return [point(0), point(1), point(2)];
  }

  private static mid(a: Vec2, b: Vec2): Vec2 { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  private static ellipse(ctx: CanvasRenderingContext2D, p: Vec2, rx: number, ry: number): void {
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private static limb(ctx: CanvasRenderingContext2D, limb: FigureLimb, radius: readonly [number, number, number]): void {
    for (let i = 0; i < 2; i += 1) {
      const a = limb[i]!, b = limb[i + 1]!;
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (a.y - b.y) / d, ny = (b.x - a.x) / d;
      const ra = radius[i]!, rb = radius[i + 1]!;
      ctx.beginPath();
      ctx.moveTo(a.x + nx * ra, a.y + ny * ra);
      ctx.lineTo(b.x + nx * rb, b.y + ny * rb);
      ctx.lineTo(b.x - nx * rb, b.y - ny * rb);
      ctx.lineTo(a.x - nx * ra, a.y - ny * ra);
      ctx.closePath();
      ctx.fill();
      MotionFigure.ellipse(ctx, a, ra, ra);
      MotionFigure.ellipse(ctx, b, rb, rb);
    }
  }
}
