/** Synthetic / debug feeds are off unless `?debug=1` is in the URL. */
export class DebugGate {
  static enabled(): boolean {
    try {
      return new URLSearchParams(window.location.search).get("debug") === "1";
    } catch {
      return false;
    }
  }
}
