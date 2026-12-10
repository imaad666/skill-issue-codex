import type { Vec2 } from "../pose/types";
import { SpellTrail } from "./SpellShapes";

/** Procedural spell artwork: luminous strokes, a hand-led wand, and impact particles. */
export class SpellEffects {
  static sample(points: readonly Vec2[], progress: number): Vec2[] {
    const length = points.slice(1).reduce((sum, p, i) => sum + SpellTrail.distance(points[i]!, p), 0);
    let distance = length * progress;
    const path = [points[0]!];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const segment = SpellTrail.distance(a, b);
      if (segment > distance) {
        path.push({ x: a.x + (b.x - a.x) * distance / segment, y: a.y + (b.y - a.y) * distance / segment });
        break;
      }
      path.push(b);
      distance -= segment;
    }
    return path;
  }

  static trail(ctx: CanvasRenderingContext2D, points: readonly Vec2[], color: string, alpha = 1, guide = false): void {
    if (points.length < 2) return;
    ctx.save();
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.beginPath();
    for (const [i, p] of points.entries()) {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = guide ? 8 : 13;
    ctx.globalAlpha = alpha * 0.2;
    ctx.stroke();
    ctx.lineWidth = guide ? 3 : 5;
    ctx.globalAlpha = alpha;
    ctx.stroke();
    ctx.strokeStyle = "#f9ffff";
    ctx.lineWidth = guide ? 1 : 1.7;
    ctx.stroke();
    ctx.restore();
  }

  static wand(ctx: CanvasRenderingContext2D, p: Vec2, angle: number, color: string, time: number, scale: number): void {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.strokeStyle = "#081a20";
    ctx.fillStyle = "#d2edf2";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-24, -3.8);
    ctx.lineTo(0, -1);
    ctx.lineTo(0, 1);
    ctx.lineTo(-24, 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(-23, -2.5, 7, 5);
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 17);
    glow.addColorStop(0, "#ffffff");
    glow.addColorStop(0.34, color);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(-17, -17, 34, 34);
    ctx.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      const f = (time / 470 + i * 0.2) % 1;
      ctx.globalAlpha = 1 - f;
      const a = i * 2.4 + time / 300;
      ctx.fillRect(Math.cos(a) * f * 20, Math.sin(a) * f * 20, 2 + (i % 2), 2 + (i % 2));
    }
    ctx.restore();
  }

  static orb(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, time: number, life: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#0a2028";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, -Math.PI / 2, -Math.PI / 2 + life * Math.PI * 2);
    ctx.stroke();
    ctx.rotate(time / 1150);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * i / 2;
      const px = r * 0.6 * Math.cos(a), py = r * 0.6 * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  static burst(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, progress: number, shield: boolean): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.globalAlpha = (1 - progress) ** 1.4;
    ctx.lineWidth = 3;
    const radius = 12 + progress * 85;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 14; i++) {
      const angle = i * Math.PI / 7 + progress * (shield ? 1.1 : 0.18);
      const distance = radius * (shield ? 0.75 : 0.7 + (i % 4) * 0.18);
      const px = Math.cos(angle) * distance, py = Math.sin(angle) * distance;
      ctx.beginPath();
      ctx.arc(px, py, 1.6 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
