import type { GameFeedback, ModeResult } from "../modes/Mode";
import type { PlayerId } from "../pose/types";
import { RoastBank, type Persona } from "./lines";

export type RoastClip = { id: string; text: string; player?: PlayerId };

export class RoastClips {
  private static readonly lines = {
    english: {
      "boxing-hit": "Aura deleted.",
      "boxing-block": "Bro found the block button.",
      "boxing-dodge": "Hitbox not found.",
      "rhythm-perfect": "Certified beat goblin.",
      "rhythm-miss": "The beat cooked you.",
    },
    hinglish: {
      "boxing-hit": "Aura gaya, bro.",
      "boxing-block": "Arre, block bhi aata hai.",
      "boxing-dodge": "Hitbox gayab.",
      "rhythm-perfect": "Beat pe full aura.",
      "rhythm-miss": "Beat ne paka diya.",
    },
    manglish: {
      "boxing-hit": "Aura poyi, bro.",
      "boxing-block": "Block cheythu, alle.",
      "boxing-dodge": "Hitbox evide, bro?",
      "rhythm-perfect": "Beat pidichu, da.",
      "rhythm-miss": "Beat poyi, da.",
    },
  } satisfies Record<Persona, Record<GameFeedback["kind"], string>>;

  static forFeedback({ kind, player }: GameFeedback, persona: Persona): RoastClip {
    return {
      id: `${persona}/${kind}/${player}`,
      player,
      text: `${player === "p1" ? "Player one" : "Player two"}. ${this.lines[persona][kind]}`,
    };
  }

  static forResult(winner: ModeResult["winner"], persona: Persona): RoastClip {
    return {
      id: `${persona}/result/${winner}`,
      text: RoastBank.matchEnd(winner, persona).replace(/^P[12]/, winner === "p1" ? "Player one" : "Player two"),
    };
  }

  static all(): RoastClip[] {
    const clips: RoastClip[] = [];
    for (const persona of ["english", "hinglish", "manglish"] as const) {
      for (const kind of Object.keys(this.lines[persona]) as GameFeedback["kind"][]) {
        for (const player of ["p1", "p2"] as const) {
          clips.push(this.forFeedback({ kind, player }, persona));
        }
      }
      for (const winner of ["p1", "p2", "draw", "coop"] as const) {
        clips.push(this.forResult(winner, persona));
      }
    }
    return clips;
  }
}
