import { Mode, ModeId } from "../modes/Mode";

/** Formats the centred play-screen score from mode HUD — no game logic. */
export class PlayScore {
  static cards(mode: Mode, hud: Record<string, string | number>, solo: boolean): { label: string; value: string; unit: string; fill?: number }[] {
    const hp = typeof hud.p1hp === "number" && typeof hud.p2hp === "number";
    const unit = hp ? "HP" : hud.p1reps !== undefined ? "reps" : hud.p1wins !== undefined ? "wins" :
      hud.p1dist !== undefined || hud.distance !== undefined ? "metres" : mode.id === "rhythm" ? "pts" : "";
    if (!hp && hud.score !== undefined && hud.p1 === undefined && hud.p1reps === undefined && hud.p1dist === undefined && hud.p1tell === undefined) {
      return [{ label: solo ? "Practice" : "Team", value: String(hud.score), unit: "pts" }];
    }
    return (solo && !hp ? ["p1"] as const : ["p1", "p2"] as const).map((player) => ({
      label: solo && player === "p2" ? "Target" : player.toUpperCase(),
      value: PlayScore.panelValue(player, hud).replace(/ m$/, ""),
      unit: player === "p2" && hud.hits !== undefined && !hp ? "casts" : unit,
      fill: PlayScore.panelFill(player, hud, mode.id) ?? undefined,
    }));
  }

  static metaLine(hud: Record<string, string | number>, solo = false): string {
    const bits: string[] = [];
    if (solo) bits.push("SOLO TEST");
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
