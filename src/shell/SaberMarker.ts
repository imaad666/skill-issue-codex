import type { BodySide, PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";

export type MarkerPoint = { hand: BodySide; point: Vec2; at: number };

/** Read a fluorescent phone screen near a tracked wrist; never changes pose detection. */
export class SaberMarker {
  private readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d", { willReadFrequently: true });

  static show(root: HTMLElement): void {
    root.innerHTML = `<main class="saber-marker">
      <div class="saber-marker__signal"></div>
      <p>Face this screen toward the game camera. Raise your screen brightness.</p>
    </main>`;
  }

  sample(video: HTMLVideoElement, features: PlayerFeatures[], at: number): Partial<Record<PlayerId, MarkerPoint>> {
    const ctx = this.ctx;
    if (!ctx || video.readyState < 2 || !video.videoWidth || !video.videoHeight || !features.length) return {};
    const w = 224, h = Math.max(1, Math.round(w * video.videoHeight / video.videoWidth));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const result: Partial<Record<PlayerId, MarkerPoint>> = {};
    for (const f of features) {
      let best = 0;
      for (const hand of ["left", "right"] as const) {
        if (!f.arms[hand]) continue;
        const wrist = hand === "left" ? f.leftWrist : f.rightWrist;
        const radius = Math.max(8, f.torsoLen * h * .55);
        const cx = wrist.x * w, cy = wrist.y * h;
        let n = 0, xSum = 0, ySum = 0;
        for (let y = Math.max(0, Math.floor(cy - radius)); y < Math.min(h, cy + radius); y++) {
          for (let x = Math.max(0, Math.floor(cx - radius)); x < Math.min(w, cx + radius); x++) {
            if ((x - cx) ** 2 + (y - cy) ** 2 > radius ** 2) continue;
            const i = (y * w + x) * 4;
            const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
            if (r < 195 || b < 160 || Math.min(r, b) - g < 75) continue;
            n++; xSum += x + .5; ySum += y + .5;
          }
        }
        if (n < 8 || n <= best) continue;
        const point = { x: xSum / n / w, y: ySum / n / h };
        if (features.length > 1 && (f.player === "p1" ? point.x < .5 : point.x > .5)) continue;
        best = n;
        result[f.player] = { hand, point, at };
      }
    }
    return result;
  }
}
