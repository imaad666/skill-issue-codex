import { FramePoses, PlayerId, PoseIndex } from "../pose/types";
import { ModeId } from "../modes/Mode";
import { TrackingProfile } from "../pose/TrackingProfile";
import { SplitLayout } from "../pose/SplitConfig";
import { CanvasFonts } from "./CanvasFonts";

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

/** Paints one player's webcam half + skeleton into a panel canvas. */
export class PlayPanels {
  private static readonly focus = new WeakMap<HTMLCanvasElement, number>();

  static fit(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * devicePixelRatio));
    const h = Math.max(1, Math.round(rect.height * devicePixelRatio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  static paint(
    canvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    player: PlayerId,
    poses: FramePoses | null,
    visible: boolean,
    label: string,
    barValue: string,
    barFill: number | null,
    color: string,
    modeId: ModeId | null,
    status = visible ? "DETECTED" : "NOT DETECTED",
    solo = false,
  ): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#121212";
    ctx.fillRect(0, 0, w, h);

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const pose = poses?.players.find((p) => p.player === player);
    const half = SplitLayout.displayWindow(player, solo);
    const previous = PlayPanels.focus.get(canvas);
    const target = visible && pose ? pose.hipX : previous ?? (half.x0 + half.x1) / 2;
    const focus = previous === undefined ? target : previous + (target - previous) * .18;
    PlayPanels.focus.set(canvas, focus);
    const { source, x, y, width: viewW, height: viewH, mapX, mapY } =
      SplitLayout.project(player, vw, vh, w, h, solo, h > w ? focus : undefined);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, viewW, viewH);
    ctx.clip();
    if (video.readyState >= 2 && vw && vh) {
      ctx.save();
      ctx.translate(x + viewW, y);
      ctx.scale(-1, 1);
      ctx.drawImage(video, source.x, 0, source.width, vh, 0, 0, viewW, viewH);
      ctx.restore();
    }

    if (pose) PlayPanels.drawSkeleton(ctx, pose.landmarks, mapX, mapY, color, modeId);
    ctx.restore();

    const px = devicePixelRatio;
    ctx.fillStyle = "rgba(0,0,0,.8)";
    ctx.fillRect(0, 0, w, 54 * px);
    ctx.fillStyle = color;
    ctx.font = CanvasFonts.title(19 * px);
    ctx.fillText(label, 10 * px, 24 * px, w - 20 * px);

    ctx.fillStyle = visible ? "#f4f4f0" : "#ffaba8";
    ctx.font = CanvasFonts.label(12 * px);
    ctx.fillText(status, 10 * px, 44 * px, w - 20 * px);

    if (barValue) {
      ctx.fillStyle = "rgba(0,0,0,.8)";
      ctx.fillRect(0, h - 42 * px, w, 42 * px);
      ctx.fillStyle = "#f4f4f0";
      ctx.font = CanvasFonts.hud(16 * px);
      ctx.fillText(barValue, 10 * px, h - (barFill === null ? 14 : 22) * px, w - 20 * px);
    }

    if (barFill !== null) {
      const bx = 12 * devicePixelRatio;
      const by = h - 18 * devicePixelRatio;
      const bw = w - 24 * devicePixelRatio;
      const bh = 8 * devicePixelRatio;
      ctx.strokeStyle = "#f4f4f0";
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = color;
      ctx.fillRect(bx, by, bw * barFill, bh);
    }

  }

  static status(framing: "detected" | "missing" | "step-back"): string {
    return framing === "detected" ? "DETECTED"
      : framing === "step-back" ? "STEP BACK INTO FRAME" : "NOT DETECTED";
  }

  private static drawSkeleton(
    ctx: CanvasRenderingContext2D,
    landmarks: FramePoses["players"][0]["landmarks"],
    mapX: (x: number) => number,
    mapY: (y: number) => number,
    color: string,
    modeId: ModeId | null,
  ): void {
    const trackedJoints = modeId ? TrackingProfile.forMode(modeId).joints : null;
    ctx.save();
    for (const [a, b] of BONES) {
      const la = landmarks[a];
      const lb = landmarks[b];
      if (!la || !lb) continue;
      if ((la.visibility ?? 1) < 0.3 || (lb.visibility ?? 1) < 0.3) continue;
      const active = !trackedJoints || (trackedJoints.has(a) && trackedJoints.has(b));
      ctx.strokeStyle = color;
      ctx.globalAlpha = active ? 1 : 0.14;
      ctx.lineWidth = (active ? 4 : 2) * devicePixelRatio;
      ctx.beginPath();
      ctx.moveTo(mapX(la.x), mapY(la.y));
      ctx.lineTo(mapX(lb.x), mapY(lb.y));
      ctx.stroke();
    }
    for (let i = 0; i < landmarks.length; i += 1) {
      const lm = landmarks[i];
      if ((lm.visibility ?? 1) < 0.3) continue;
      const active = !trackedJoints || trackedJoints.has(i);
      ctx.fillStyle = color;
      ctx.globalAlpha = active ? 1 : 0.16;
      ctx.beginPath();
      ctx.arc(mapX(lm.x), mapY(lm.y), (active ? 5 : 2) * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
