export class TrackingLock {
  static readonly HOLD_MS = 5000;
  static readonly MAX_SAMPLE_GAP_MS = 300;
  private first: number | null = null;
  private last: number | null = null;

  reset(): void {
    this.first = this.last = null;
  }

  /** Pass a timestamp only when every required player is framed on a live camera sample. */
  update(sample: number | null, now: number): number | null {
    if (sample === null || now - sample >= TrackingLock.MAX_SAMPLE_GAP_MS) {
      this.reset();
      return null;
    }
    if (this.last === null || sample < this.last || sample - this.last >= TrackingLock.MAX_SAMPLE_GAP_MS) {
      this.first = sample;
    }
    this.last = sample;
    return Math.max(0, TrackingLock.HOLD_MS - (sample - this.first!));
  }
}
