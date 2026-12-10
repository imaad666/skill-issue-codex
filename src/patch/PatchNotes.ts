import { PlayerId } from "../pose/types";
import { OpenAIPatchGenerator } from "./OpenAIPatchGenerator";
import { RuleCard, RuleCardFactory } from "./RuleCard";

export interface PatchState {
  card: RuleCard;
  source: "live" | "local" | "cached";
  diffLines: string[];
}

export class PatchNotes {
  private state: PatchState = {
    card: RuleCardFactory.defaults(),
    source: "cached",
    diffLines: ["no patches applied"],
  };
  private readonly generator: OpenAIPatchGenerator;

  constructor(endpoint: string, liveEnabled: boolean) {
    this.generator = new OpenAIPatchGenerator(endpoint, liveEnabled);
  }

  getState(): PatchState {
    return this.state;
  }

  getCard(): RuleCard {
    return this.state.card;
  }

  async afterMatch(
    loser: PlayerId,
    notable: string[],
    modeName: string,
  ): Promise<PatchState> {
    const prev = this.state.card;
    const next = await this.generator.generate(loser, notable, modeName);
    const diffLines = PatchNotes.diff(prev, next.card);
    this.state = { card: next.card, source: next.source, diffLines };
    return this.state;
  }

  static diff(a: RuleCard, b: RuleCard): string[] {
    const lines: string[] = [`${b.version}: ${b.changelog}`];
    const keys: Array<keyof RuleCard> = [
      "damageMultiplier",
      "speedMultiplier",
      "gravityMultiplier",
      "blockArm",
      "repRangeScale",
      "poseWindowMs",
      "handicapLabel",
    ];
    for (const k of keys) {
      if (a[k] !== b[k]) {
        lines.push(`- ${k}: ${String(a[k])} → ${String(b[k])}`);
      }
    }
    if (a.allowedMoves.join() !== b.allowedMoves.join()) {
      lines.push(`- allowedMoves: [${a.allowedMoves.join(", ")}] → [${b.allowedMoves.join(", ")}]`);
    }
    lines.push(`target: ${b.target.toUpperCase()} — ${b.reason}`);
    return lines;
  }
}
