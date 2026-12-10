import { PlayerFeatures } from "./Features";
import { FramePoses, PoseIndex } from "./types";
import { PoseEvent } from "./EventLayer";
import { CanvasFonts } from "../shell/CanvasFonts";

const BONES: Array<[number, number]> = [
  [PoseIndex.LEFT_SHOULDER, PoseIndex.RIGHT_SHOULDER],
  [PoseIndex.LEFT_SHOULDER, PoseIndex.LEFT_ELBOW],
  [PoseIndex.LEFT_ELBOW, PoseIndex.LEFT_WRIST],
  [PoseIndex.RIGHT_SHOULDER, PoseIndex.RIGHT_ELBOW],
  [PoseIndex.RIGHT_ELBOW, PoseIndex.RIGHT_WRIST],
  [PoseIndex.LEFT_SHOULDER, PoseIndex.LEFT_HIP],
  [PoseIndex.RIGHT_SHOULDER, PoseIndex.RIGHT_HIP],
  [PoseIndex.LEFT_HIP, PoseIndex.RIGHT_HIP],
  [PoseIndex.LEFT_HIP, PoseIndex.LEFT_KNEE],
  [PoseIndex.LEFT_KNEE, PoseIndex.LEFT_ANKLE],
  [PoseIndex.RIGHT_HIP, PoseIndex.RIGHT_KNEE],
  [PoseIndex.RIGHT_KNEE, PoseIndex.RIGHT_ANKLE],
];

export class DebugOverlay {
  static draw(
    ctx: CanvasRenderingContext2D,
    poses: FramePoses | null,
    features: PlayerFeatures[],
    recentEvents: PoseEvent[],
    enabled: boolean,
  ): void {
    if (!enabled || !poses) return;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;

    for (const p of poses.players) {
      const color = p.player === "p1" ? "#ff5a00" : "#c8ff00";
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      for (const [a, b] of BONES) {
        const la = p.landmarks[a];
        const lb = p.landmarks[b];
        if (!la || !lb) continue;
        ctx.beginPath();
        ctx.moveTo(la.x * w, la.y * h);
        ctx.lineTo(lb.x * w, lb.y * h);
        ctx.stroke();
      }
      for (const lm of p.landmarks) {
        if ((lm.visibility ?? 1) < 0.3) continue;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(lm.x * w, lm.y * h, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = CanvasFonts.hud(12);
    ctx.fillStyle = "#f4f4f0";
    let y = 18;
    for (const f of features) {
      ctx.fillText(
        `${f.player} lean=${f.lean.toFixed(2)} still=${f.stillness.toFixed(2)} E=${f.energy.toFixed(2)}`,
        10,
        y,
      );
      y += 16;
    }
    for (const e of recentEvents.slice(-6)) {
      ctx.fillStyle = e.player === "p1" ? "#ff5a00" : "#c8ff00";
      ctx.fillText(`${e.player}:${e.type}${e.side ? "/" + e.side : ""}`, 10, y);
      y += 14;
    }
    ctx.restore();
  }
}
