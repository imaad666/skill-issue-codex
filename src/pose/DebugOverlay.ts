import { PlayerFeatures } from "./Features";
import { PoseEvent } from "./EventLayer";

export class DebugOverlay {
  static format(source: string, features: PlayerFeatures[], recentEvents: PoseEvent[]): string {
    return [
      `DEBUG · ${source.toUpperCase()}`,
      ...features.map((f) => `${f.player}  lean=${f.lean.toFixed(2)}  still=${f.stillness.toFixed(2)}  E=${f.energy.toFixed(2)}`),
      ...recentEvents.slice(-6).map((e) => `${e.player}: ${e.type}${e.side ? "/" + e.side : ""}`),
    ].join("\n");
  }
}
