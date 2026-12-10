import { PoseEvent } from "../pose/EventLayer";

export type Persona = "english" | "hinglish" | "manglish";

export class RoastBank {
  static forEvent(event: PoseEvent, persona: Persona): string | null {
    const p = event.player.toUpperCase();
    const table: Record<Persona, Partial<Record<PoseEvent["type"], string[]>>> = {
      english: {
        punch: [
          `${p} throwing hands like the Wi‑Fi depends on it.`,
          `That’s a punch with a skill issue attached, ${p}.`,
        ],
        block: [`${p} finally discovered defense. Growth.`],
        dodge: [`${p} leaned so hard they almost left the frame.`],
        rep: [`Rep counted. ${p} is farming sweat score.`],
        jump: [`${p} caught air. Gravity filed a complaint.`],
        still: [`${p} went statue. Is this a strategy or a nap?`],
        squat_down: [`${p} dropped it low. Knees negotiating.`],
        pose_hit: [`${p} locked the pose. Photogenic for once.`],
      },
      hinglish: {
        punch: [`Arre ${p}, punch maara — thoda aim bhi try karna.`],
        block: [`${p} ne block kiya. Thoda toh dimaag hai.`],
        dodge: [`${p} dodge — full filmy vibe.`],
        rep: [`Ek aur rep, ${p}. Sweat score badh raha hai.`],
        still: [`${p} bilkul frozen. Loading…`],
      },
      manglish: {
        punch: [`${p} punch adichu — oru proper form undo?`],
        block: [`${p} block vechu. Not bad alle.`],
        dodge: [`${p} lean cheythu — cinema level.`],
        rep: [`Rep kitti, ${p}. Keep going da.`],
        still: [`${p} stand still aayi. Battery saver mode?`],
      },
    };

    const pool = table[persona][event.type];
    if (!pool || pool.length === 0) return null;
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  }

  static matchEnd(winner: string, persona: Persona): string {
    if (winner === "coop") {
      const lines = {
        english: "Co-op clear. The room ate that sync.",
        hinglish: "Team sync on point. Mast tha.",
        manglish: "Rendum set aayi. Solid macha.",
      };
      return lines[persona];
    }
    if (winner === "draw") {
      return persona === "english"
        ? "Draw. Shared skill issue. Patch both."
        : persona === "hinglish"
          ? "Draw. Dono ko patch milega."
          : "Draw. Iruvarkkum nerf varum.";
    }
    const w = winner.toUpperCase();
    const lines = {
      english: `${w} takes it. Loser, open your patch notes.`,
      hinglish: `${w} jeet gaya. Loser, patch notes padh.`,
      manglish: `${w} adichu. Loser, patch notes nokku.`,
    };
    return lines[persona];
  }
}
