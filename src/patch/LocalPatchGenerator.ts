import { PlayerId } from "../pose/types";
import { RuleCard, RuleCardFactory } from "./RuleCard";
import { RuleCardSchema } from "./schema";

export class LocalPatchGenerator {
  private version = 4;

  generate(loser: PlayerId, notable: string[]): { card: RuleCard; source: "cached" | "local" } {
    const pool = RuleCardFactory.cachedPool();
    const template = pool[Math.floor(Math.random() * pool.length)]!;
    this.version += 1;
    const draft: RuleCard = {
      ...template,
      version: `v0.1.${this.version}`,
      target: loser,
      reason: notable[0] ?? template.reason,
      changelog: template.changelog.replace(/^P[12]/, loser.toUpperCase()),
    };
    const checked = RuleCardSchema.validate(draft);
    if (!checked.ok) {
      const fallback = { ...RuleCardFactory.cachedPool()[0]!, target: loser };
      return { card: fallback, source: "cached" };
    }
    return { card: checked.card, source: "local" };
  }
}
