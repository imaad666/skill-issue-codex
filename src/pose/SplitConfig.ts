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

  /** Follow the player horizontally, keeping the full camera height and staying on their side. */
  static portraitWindow(player: PlayerId, vw: number, vh: number, solo = false, focusX?: number): CropWindow {
    const view = SplitLayout.displayWindow(player, solo);
    if (!vw || !vh) return view;
    const width = Math.min(view.x1 - view.x0, (4 / 5) * vh / vw);
    const center = focusX ?? (view.x0 + view.x1) / 2;
    const left = Math.max(view.x0, Math.min(view.x1 - width, center - width / 2));
    return { x0: left, x1: Math.min(view.x1, left + width) };
  }

  static project(player: PlayerId, vw: number, vh: number, w: number, h: number, solo = false, portrait?: { focusX?: number }) {
    const half = portrait ? SplitLayout.portraitWindow(player, vw, vh, solo, portrait.focusX) : SplitLayout.displayWindow(player, solo);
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
