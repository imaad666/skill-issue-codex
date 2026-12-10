import { PlayerId } from "./types";

export interface SplitConfig {
  type: "hard" | "soft";
  marginPct: number;
}

export interface CropWindow {
  /** Normalized x start in full frame [0,1] */
  x0: number;
  /** Normalized x end in full frame [0,1] */
  x1: number;
}

export class SplitLayout {
  /** Screen left/right are reversed in the mirrored camera. */
  static cameraWindow(player: PlayerId, split: SplitConfig): CropWindow {
    return SplitLayout.windowFor(player === "p1" ? "p2" : "p1", split);
  }

  static fullWindow(): CropWindow {
    return { x0: 0, x1: 1 };
  }

  static displayWindow(player: PlayerId, solo = false): CropWindow {
    if (solo) return SplitLayout.fullWindow();
    return SplitLayout.cameraWindow(player, { type: "hard", marginPct: 0 });
  }

  /** During setup, require joints to be inside both the assigned half and the detector input. */
  static framingWindow(player: PlayerId, crop: CropWindow, solo: boolean): CropWindow {
    const view = SplitLayout.displayWindow(player, solo);
    return { x0: Math.max(crop.x0, view.x0), x1: Math.min(crop.x1, view.x1) };
  }

  static project(player: PlayerId, vw: number, vh: number, w: number, h: number, solo = false, portraitFocus?: number) {
    let half = SplitLayout.displayWindow(player, solo);
    if (portraitFocus !== undefined && vw > 0 && vh > 0 && w > 0 && h > 0) {
      const span = Math.min(half.x1 - half.x0, w * vh / (h * vw));
      const x0 = Math.max(half.x0, Math.min(half.x1 - span, portraitFocus - span / 2));
      half = { x0, x1: x0 + span };
    }
    const source = { x: half.x0 * vw, width: (half.x1 - half.x0) * vw };
    const scale = vw && vh ? Math.min(w / source.width, h / vh) : 0;
    const width = scale ? source.width * scale : w;
    const height = scale ? vh * scale : h;
    const x = (w - width) / 2;
    const y = (h - height) / 2;
    return {
      source, x, y, width, height,
      mapX: (px: number) => x + (half.x1 - px) / (half.x1 - half.x0) * width,
      mapY: (py: number) => y + py * height,
    };
  }

  static windowFor(player: PlayerId, split: SplitConfig): CropWindow {
    const m = Math.max(0, Math.min(0.25, split.marginPct));
    if (split.type === "hard") {
      // Gap in the middle — no overlap.
      if (player === "p1") return { x0: 0, x1: Math.max(0.35, 0.5 - m) };
      return { x0: Math.min(0.65, 0.5 + m), x1: 1 };
    }
    // Soft: overlapping halves toward center.
    if (player === "p1") return { x0: 0, x1: Math.min(0.75, 0.5 + m) };
    return { x0: Math.max(0.25, 0.5 - m), x1: 1 };
  }

  static remapX(localX: number, win: CropWindow): number {
    return win.x0 + localX * (win.x1 - win.x0);
  }
}
