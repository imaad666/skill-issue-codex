import { Mode } from "../modes/Mode";

/** Formats the centred play-screen score from mode HUD — no game logic. */
export class PlayScore {
  static mainLine(mode: Mode, hud: Record<string, string | number>): string {
    const n = (k: string) => {
      const v = hud[k];
      return typeof v === "number" ? v : Number(v);
    };
    const has = (...keys: string[]) => keys.every((k) => hud[k] !== undefined);

    if (has("p1wins", "p2wins")) return `P1 ${hud.p1wins} : ${hud.p2wins} P2`;
    if (has("p1hp", "p2hp")) return `P1 ${hud.p1hp} : ${hud.p2hp} P2`;
    if (has("p1reps", "p2reps")) return `P1 ${hud.p1reps} : ${hud.p2reps} P2`;
    if (has("p1dist", "p2dist")) return `P1 ${hud.p1dist} : ${hud.p2dist} P2`;
    if (has("p1", "p2") && typeof hud.p1 === "number") return `P1 ${hud.p1} : ${hud.p2} P2`;
    if (has("p1tell", "p2tell")) return `P1 ${hud.p1tell} : ${hud.p2tell} P2`;
    if (has("distance", "hits")) return `RUN ${hud.distance}  ·  HIT ${hud.hits}`;
    if (has("score") && mode.players === 2) return `TEAM ${hud.score}`;
    if (has("score")) return `SCORE ${hud.score}`;

    const p1 = n("p1");
    const p2 = n("p2");
    if (!Number.isNaN(p1) && !Number.isNaN(p2)) return `P1 ${p1} : ${p2} P2`;
    return mode.name.toUpperCase();
  }

  static metaLine(hud: Record<string, string | number>): string {
    const bits: string[] = [];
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
      const sec = Math.ceil(Number(hud.remaining) / 1000);
      bits.push(`${sec}s`);
    }
    if (hud.time !== undefined) {
      const sec = Math.ceil(Number(hud.time) / 1000);
      bits.push(`${sec}s`);
    }
    if (hud.message !== undefined) bits.push(String(hud.message));
    return bits.join(" · ");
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

  static panelFill(player: "p1" | "p2", hud: Record<string, string | number>): number | null {
    const hp = hud[player === "p1" ? "p1hp" : "p2hp"];
    if (typeof hp === "number") return Math.max(0, Math.min(1, hp / 200));
    const reps = hud[player === "p1" ? "p1reps" : "p2reps"];
    if (typeof reps === "number") return Math.max(0, Math.min(1, reps / 10));
    const tell = hud[player === "p1" ? "p1tell" : "p2tell"];
    if (typeof tell === "number") return Math.max(0, Math.min(1, tell));
    return null;
  }
}
