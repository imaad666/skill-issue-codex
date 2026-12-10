import { Mode, ModeId } from "../modes/Mode";

/** Formats the centred play-screen score from mode HUD — no game logic. */
export class PlayScore {
  static mainLine(mode: Mode, hud: Record<string, string | number>, solo = false): string {
    if (solo) return String(hud.p2hp ?? hud.p1reps ?? hud.p1dist ?? hud.p1tell ?? hud.p1 ?? hud.distance ?? hud.score ?? "—");
    const n = (k: string) => {
      const v = hud[k];
      return typeof v === "number" ? v : Number(v);
    };
    const has = (...keys: string[]) => keys.every((k) => hud[k] !== undefined);

    if (has("p1hp", "p2hp")) return `${hud.p1hp} : ${hud.p2hp}`;
    if (has("p1wins", "p2wins")) return `${hud.p1wins} : ${hud.p2wins}`;
    if (has("p1reps", "p2reps")) return `${hud.p1reps} : ${hud.p2reps}`;
    if (has("p1dist", "p2dist")) return `${String(hud.p1dist).replace(/ m$/, "")} : ${String(hud.p2dist).replace(/ m$/, "")}`;
    if (has("p1", "p2") && typeof hud.p1 === "number") return `${hud.p1} : ${hud.p2}`;
    if (has("p1tell", "p2tell")) return `${hud.p1tell} : ${hud.p2tell}`;
    if (has("distance", "hits")) return `${hud.distance} : ${hud.hits}`;
    if (has("score")) return String(hud.score);

    const p1 = n("p1");
    const p2 = n("p2");
    if (!Number.isNaN(p1) && !Number.isNaN(p2)) return `${p1} : ${p2}`;
    return mode.name.toUpperCase();
  }

  static metaLine(hud: Record<string, string | number>, solo = false): string {
    const bits: string[] = [];
    if (solo) bits.push(hud.p2hp !== undefined ? "TARGET HP" : "SOLO TEST");
    if (!solo && hud.p1dist !== undefined) bits.push("METRES");
    if (!solo && hud.distance !== undefined && hud.hits !== undefined) bits.push("RUN · CASTS");
    if (hud.score !== undefined) bits.push(solo ? "SCORE" : "TEAM SCORE");
    if (hud.round !== undefined) bits.push(`R${hud.round}`);
    if (hud.exercise !== undefined) bits.push(String(hud.exercise));
    if (hud.pose !== undefined) bits.push(String(hud.pose));
    if (hud.beat !== undefined) bits.push(`BEAT ${hud.beat}`);
    if (hud.combo !== undefined) bits.push(`x${hud.combo}`);
    if (hud.phase !== undefined) bits.push(String(hud.phase));
    if (hud.stage !== undefined) bits.push(String(hud.stage));
    if (hud.target !== undefined) bits.push(String(hud.target));
    if (hud.legal !== undefined) bits.push(String(hud.legal));
    if (hud.remaining !== undefined) {
      bits.push(PlayScore.clock(hud.remaining));
    }
    if (hud.time !== undefined) {
      bits.push(PlayScore.clock(hud.time));
    }
    if (hud.message !== undefined) bits.push(String(hud.message));
    return bits.join(" · ");
  }

  static clock(value: string | number): string {
    return typeof value === "number" ? `${Math.max(0, Math.ceil(value / 1000))}s` : value;
  }

  static panelValue(player: "p1" | "p2", hud: Record<string, string | number>): string {
    const keys =
      player === "p1"
        ? ["p1hp", "p1reps", "p1dist", "p1wins", "p1tell", "p1", "distance", "score"]
        : ["p2hp", "p2reps", "p2dist", "p2wins", "p2tell", "p2", "hits", "score"];
    for (const k of keys) {
      if (hud[k] !== undefined) return String(hud[k]);
    }
    return "—";
  }

  static panelFill(player: "p1" | "p2", hud: Record<string, string | number>, mode: ModeId): number | null {
    const hp = hud[player === "p1" ? "p1hp" : "p2hp"];
    if (typeof hp === "number") return Math.max(0, Math.min(1, hp / (mode === "boxing" ? 200 : 100)));
    return null;
  }
}
