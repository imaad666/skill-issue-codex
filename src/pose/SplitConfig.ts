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
