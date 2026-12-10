import { FramePoses, PlayerId, PoseIndex } from "../pose/types";
import { ModeId } from "../modes/Mode";
import { TrackingProfile } from "../pose/TrackingProfile";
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
  static fit(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width * devicePixelRatio));
    const h = Math.max(240, Math.floor(rect.height * devicePixelRatio));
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
    modeId: ModeId,
  ): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#121212";
    ctx.fillRect(0, 0, w, h);

    if (video.readyState >= 2 && video.videoWidth > 0) {
      PlayPanels.drawHalf(ctx, video, player, w, h);
    }

    const pose = poses?.players.find((p) => p.player === player);
    if (pose) PlayPanels.drawSkeleton(ctx, pose.landmarks, player, w, h, color, modeId);

    ctx.fillStyle = color;
    ctx.font = CanvasFonts.title(22 * devicePixelRatio);
    ctx.fillText(label, 12 * devicePixelRatio, 30 * devicePixelRatio);

    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.label(11 * devicePixelRatio);
    ctx.fillText(`POSE TRACK · ${TrackingProfile.forMode(modeId).label}`, 12 * devicePixelRatio, 49 * devicePixelRatio);

    ctx.font = CanvasFonts.hud(14 * devicePixelRatio);
    ctx.fillText(barValue, 12 * devicePixelRatio, h - 28 * devicePixelRatio);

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

    if (!visible) {
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ff6666";
      ctx.font = CanvasFonts.label(14 * devicePixelRatio);
      ctx.fillText("Can't see you", 12 * devicePixelRatio, h / 2);
    }
  }

  private static drawHalf(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    player: PlayerId,
    w: number,
    h: number,
  ): void {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const sx = player === "p1" ? 0 : vw / 2;
    const sw = vw / 2;
    // Mirror like the previous single-stage video.
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, 0, sw, vh, 0, 0, w, h);
    ctx.restore();
  }

  private static drawSkeleton(
    ctx: CanvasRenderingContext2D,
    landmarks: FramePoses["players"][0]["landmarks"],
    player: PlayerId,
    w: number,
    h: number,
    color: string,
    modeId: ModeId,
  ): void {
    const mapX = (x: number): number => {
      // Landmarks are in full-frame space; map this player's half into the panel, then mirror.
      const local = player === "p1" ? x / 0.5 : (x - 0.5) / 0.5;
      const clamped = Math.max(0, Math.min(1, local));
      return (1 - clamped) * w;
    };
    const mapY = (y: number): number => y * h;

    const trackedJoints = TrackingProfile.forMode(modeId).joints;
    ctx.save();
    for (const [a, b] of BONES) {
      const la = landmarks[a];
      const lb = landmarks[b];
      if (!la || !lb) continue;
      if ((la.visibility ?? 1) < 0.3 || (lb.visibility ?? 1) < 0.3) continue;
      const active = trackedJoints.has(a) && trackedJoints.has(b);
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
      const active = trackedJoints.has(i);
      ctx.fillStyle = color;
      ctx.globalAlpha = active ? 1 : 0.16;
      ctx.beginPath();
      ctx.arc(mapX(lm.x), mapY(lm.y), (active ? 5 : 2) * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
