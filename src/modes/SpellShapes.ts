import type { Vec2 } from "../pose/types";

export type SpellGesture = "V" | "circle" | "line" | "zigzag";
export type PathPoint = Vec2 & { t: number };

export class SpellTrail {
  static readonly HINTS = {
    V: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.9 }, { x: 0.9, y: 0.1 }],
    circle: Array.from({ length: 33 }, (_, i) => {
      const angle = Math.PI * (i / 16 - 0.5);
      return { x: 0.5 + 0.4 * Math.cos(angle), y: 0.5 + 0.4 * Math.sin(angle) };
    }),
    line: [{ x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }],
    zigzag: [{ x: 0.82, y: 0.08 }, { x: 0.15, y: 0.43 }, { x: 0.8, y: 0.6 }, { x: 0.2, y: 0.92 }],
  };

  static distance(a: Vec2, b: Vec2): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private static segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const denominator = dx * dx + dy * dy;
    if (denominator === 0) return SpellTrail.distance(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / denominator));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }

  private static simplify(points: Vec2[], tolerance: number): Vec2[] {
    let max = 0;
    let at = 0;
    for (let i = 1; i < points.length - 1; i += 1) {
      const distance = SpellTrail.segmentDistance(points[i]!, points[0]!, points[points.length - 1]!);
      if (distance > max) { max = distance; at = i; }
    }
    if (max <= tolerance) return [points[0]!, points[points.length - 1]!];
    return [...SpellTrail.simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...SpellTrail.simplify(points.slice(at), tolerance)];
  }

  static recognize(points: PathPoint[], torso: number): SpellGesture | null {
    if (points.length < 5 || !(torso > 0)) return null;
    const first = points[0]!;
    const last = points[points.length - 1]!;
    if (last.t - first.t < 120) return null;
    const minX = Math.min(...points.map((p) => p.x));
    const maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxY = Math.max(...points.map((p) => p.y));
    const w = maxX - minX;
    const h = maxY - minY;
    const span = Math.max(w, h);
    if (span < torso * 0.54) return null;
    const chord = SpellTrail.distance(first, last);
    const track = points.slice(1).reduce((sum, p, i) => sum + SpellTrail.distance(points[i]!, p), 0);

    // A closed loop needs one complete, consistently directed turn, not just nearby endpoints.
    if (points.length >= 9 && chord < span * 0.31 && Math.min(w, h) > span * 0.57 && track > span * 2.35) {
      const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      const angles = points.map((p) => Math.atan2((p.y - center.y) / h, (p.x - center.x) / w));
      const radii = points.map((p) => Math.hypot((p.y - center.y) / h, (p.x - center.x) / w));
      let turns = 0;
      let travel = 0;
      for (let i = 1; i < angles.length; i++) {
        const angle = angles[i]! - angles[i - 1]!;
        const delta = Math.atan2(Math.sin(angle), Math.cos(angle));
        turns += delta;
        travel += Math.abs(delta);
      }
      if (Math.abs(turns) >= 5.05 && Math.abs(turns) <= 7.3 && Math.abs(turns) / travel > 0.88 &&
          radii.every((r) => r >= 0.31 && r <= 0.65)) return "circle";
    }

    const corners = SpellTrail.simplify(points, span * 0.12);
    if (corners.length === 4 && w > span * 0.4 && h > span * 0.4 && last.y - first.y > h * 0.67) {
      const legs = corners.slice(1).map((p, i) => ({ x: p.x - corners[i]!.x, y: p.y - corners[i]!.y }));
      const [a, b, c] = legs as [Vec2, Vec2, Vec2];
      if (legs.every((leg) => Math.abs(leg.x) > w * 0.36 && leg.y > h * 0.07) && a.x * b.x < 0 && b.x * c.x < 0) {
        return "zigzag";
      }
    }
    if (corners.length === 3 && w > span * 0.48 && h > span * 0.38) {
      const tip = corners[1]!;
      if (tip.y - Math.max(first.y, last.y) >= h * 0.59 &&
          Math.abs(first.x - last.x) > w * 0.7 &&
          (tip.x - first.x) * (tip.x - last.x) < 0 &&
          Math.min(Math.abs(tip.x - first.x), Math.abs(tip.x - last.x)) >= w * 0.17) return "V";
    }
    if (corners.length === 2 && chord >= torso * 0.66 && track <= chord * 1.24 &&
        points.every((point) => SpellTrail.segmentDistance(point, first, last) < chord * 0.095)) return "line";
    return null;
  }
}
