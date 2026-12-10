import { PlayerId } from "./types";

export interface ThumbLockState {
  p1: number;
  p2: number;
  bothLocked: boolean;
}

/**
 * Hold Thumb_Up ~0.8s per half to lock in. Both locked → ready.
 * Progress is 0..1 per player.
 */
export class ThumbLock {
  private static readonly HOLD_MS = 800;
  private hold: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private locked: Record<PlayerId, boolean> = { p1: false, p2: false };

  reset(player?: PlayerId): void {
    for (const id of player ? [player] : ["p1", "p2"] as const) {
      this.hold[id] = 0;
      this.locked[id] = false;
    }
  }

  /**
   * @param thumbsUp which players currently show Thumb_Up
   * @param dtMs frame delta
   */
  update(thumbsUp: Partial<Record<PlayerId, boolean>>, dtMs: number): ThumbLockState {
    for (const id of ["p1", "p2"] as PlayerId[]) {
      if (this.locked[id]) continue;
      if (thumbsUp[id]) {
        this.hold[id] = Math.min(ThumbLock.HOLD_MS, this.hold[id] + dtMs);
        if (this.hold[id] >= ThumbLock.HOLD_MS) this.locked[id] = true;
      } else {
        this.hold[id] = 0;
      }
    }
    return {
      p1: this.locked.p1 ? 1 : this.hold.p1 / ThumbLock.HOLD_MS,
      p2: this.locked.p2 ? 1 : this.hold.p2 / ThumbLock.HOLD_MS,
      bothLocked: this.locked.p1 && this.locked.p2,
    };
  }
}
