import { CanvasFonts } from "../shell/CanvasFonts";

export type ArtPoint = readonly [number, number];
export type ArtLimb = readonly [ArtPoint, ArtPoint, ArtPoint];
export interface ArtPose {
  head: ArtPoint;
  neck: ArtPoint;
  waist: ArtPoint;
  arms: readonly [ArtLimb, ArtLimb];
  legs: readonly [ArtLimb, ArtLimb];
}

/** Original flat-shaded articulated figures in a common, floor-relative coordinate system. */
export class DuelMotionArt {
  static reduced(): boolean {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  }

  static mix(a: ArtPose, b: ArtPose, t: number): ArtPose {
    const pt = (p: ArtPoint, q: ArtPoint): ArtPoint => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const limb = (p: ArtLimb, q: ArtLimb): ArtLimb => [pt(p[0], q[0]), pt(p[1], q[1]), pt(p[2], q[2])];
    return {
      head: pt(a.head, b.head), neck: pt(a.neck, b.neck), waist: pt(a.waist, b.waist),
      arms: [limb(a.arms[0], b.arms[0]), limb(a.arms[1], b.arms[1])],
      legs: [limb(a.legs[0], b.legs[0]), limb(a.legs[1], b.legs[1])],
    };
  }

  static stage(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tint: string): void {
    const wash = ctx.createLinearGradient(x, y, x, y + h);
    wash.addColorStop(0, "#202631");
    wash.addColorStop(1, "#101316");
    ctx.fillStyle = wash;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#404754";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = tint;
    ctx.fillRect(x, y, 24, 2);
    ctx.save();
    ctx.globalAlpha = 0.17;
    ctx.strokeStyle = "#8e96a1";
    ctx.beginPath();
    for (let i = 1; i < 6; i++) {
      const px = x + i * w / 6;
      ctx.moveTo(px, y + 9);
      ctx.lineTo(px, y + h - 33);
    }
    for (let i = 1; i < 5; i++) {
      const py = y + i * (h - 30) / 5;
      ctx.moveTo(x + 8, py);
      ctx.lineTo(x + w - 8, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  static label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = "#f4f4f0"): void {
    ctx.textAlign = "center";
    ctx.font = CanvasFonts.label(15);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  static line(ctx: CanvasRenderingContext2D, color: string, width: number, ...points: ArtPoint[]): void {
    if (!points.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.stroke();
  }

  static oval(ctx: CanvasRenderingContext2D, p: ArtPoint, rx: number, ry: number, color: string, angle = 0): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(...p, rx, ry, angle, 0, Math.PI * 2);
    ctx.fill();
  }

  static polygon(ctx: CanvasRenderingContext2D, color: string, ...points: ArtPoint[]): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.closePath();
    ctx.fill();
  }

  static fighter(ctx: CanvasRenderingContext2D, pose: ArtPose, color: string, style: "gloves" | "training" | "visor"): void {
    const [backArm, frontArm] = pose.arms;
    const [backLeg, frontLeg] = pose.legs;
    const [hx, hy] = pose.head;
    const [wx, wy] = pose.waist;
    const [nx, ny] = pose.neck;
    const line = DuelMotionArt.line;
    const oval = DuelMotionArt.oval;
    const poly = DuelMotionArt.polygon;
    const limb = (p: ArtLimb, suit: string, edge: string, thickness: number) => {
      line(ctx, "#0b0d10", thickness + 4, ...p);
      line(ctx, suit, thickness, ...p);
      line(ctx, edge, thickness * 0.38, p[0], p[1]);
    };
    const leg = (p: ArtLimb, near: boolean) => {
      limb(p, near ? "#4b5563" : "#282e37", near ? "#7a8390" : "#414853", 13);
      line(ctx, "#101317", 11, [p[2][0] - 4, p[2][1] + 1], [p[2][0] + 9, p[2][1] + 1]);
      line(ctx, near ? color : "#687383", 3, [p[2][0] - 6, p[2][1] + 4], [p[2][0] + 10, p[2][1] + 4]);
    };
    const arm = (p: ArtLimb, near: boolean) => {
      limb(p, near ? "#a4afbb" : "#575f6b", near ? "#d4dae0" : "#7b8591", 10);
      const glove = Math.atan2(p[2][1] - p[1][1], p[2][0] - p[1][0]);
      oval(ctx, p[2], style === "gloves" ? 10 : 6.5, style === "gloves" ? 8 : 5, "#11151a", glove);
      oval(ctx, [p[2][0], p[2][1] - 1.5], style === "gloves" ? 8.5 : 5, style === "gloves" ? 6.5 : 4,
        near ? color : "#778290", glove);
    };
    oval(ctx, [0, 4], 51, 5.5, "rgba(0,0,0,0.38)");
    leg(backLeg, false);
    arm(backArm, false);
    leg(frontLeg, true);
    line(ctx, "#acb4bd", 10, [hx, hy + 6], pose.neck);
    poly(ctx, "#0b0d10", [nx - 20, ny - 2], [nx + 22, ny - 1], [wx + 15, wy + 10], [wx - 15, wy + 10]);
    poly(ctx, color, [nx - 17, ny + 1], [nx + 19, ny + 2], [wx + 10, wy + 3], [wx - 12, wy + 3]);
    poly(ctx, "rgba(15,19,24,0.38)", [nx + 9, ny + 3], [nx + 17, ny + 4], [wx + 10, wy + 3], [wx - 3, wy + 3]);
    line(ctx, "#d9dee3", 2, [nx - 9, ny + 7], [nx + 3, ny + 8]);
    oval(ctx, pose.head, 13, 15, "#101317", -0.08);
    oval(ctx, [hx + 0.5, hy + 0.5], 10.5, 12.5, style === "visor" ? "#3e4a59" : "#cbd2d9");
    line(ctx, style === "visor" ? color : "#3c4654", style === "visor" ? 4 : 3, [hx - 6, hy - 3], [hx + 9, hy - 2]);
    arm(frontArm, true);
  }

  static burst(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, phase: number, color: string): void {
    const p = Math.max(0, Math.min(1, phase));
    ctx.save();
    ctx.globalAlpha *= 1 - p * 0.88;
    ctx.translate(x, y);
    ctx.rotate(p * 0.34);
    const points: ArtPoint[] = [];
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI / 10;
      const r = size * (0.62 + p * 0.77) * (i % 2 ? 0.24 : i % 4 ? 0.72 : 1);
      points.push([Math.cos(angle) * r, Math.sin(angle) * r]);
    }
    DuelMotionArt.polygon(ctx, color, ...points);
    DuelMotionArt.oval(ctx, [0, 0], size * 0.20, size * 0.15, "#fbf6e8");
    for (let i = 0; i < 7; i++) {
      const a = (i + 0.45) * Math.PI * 2 / 7;
      const d = size * (0.64 + 1.12 * p);
      DuelMotionArt.line(ctx, i % 2 ? "#fbf6e8" : color, 2.2,
        [Math.cos(a) * d, Math.sin(a) * d], [Math.cos(a) * (d + 4), Math.sin(a) * (d + 4)]);
    }
    ctx.restore();
  }
}
