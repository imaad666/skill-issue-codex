import { PlayerId } from "../pose/types";
import { RuleCard } from "./RuleCard";
import { RuleCardSchema } from "./schema";
import { LocalPatchGenerator } from "./LocalPatchGenerator";

export class OpenAIPatchGenerator {
  private readonly local = new LocalPatchGenerator();

  constructor(
    private readonly endpoint: string,
    private readonly enabled: boolean,
  ) {}

  async generate(
    loser: PlayerId,
    notable: string[],
    modeName: string,
  ): Promise<{ card: RuleCard; source: "live" | "local" | "cached" }> {
    if (!this.enabled || !this.endpoint) {
      const r = this.local.generate(loser, notable);
      return { card: r.card, source: r.source };
    }

    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loser, notable, modeName }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: unknown = await res.json();
      const checked = RuleCardSchema.validate(json);
      if (!checked.ok) throw new Error(checked.error);
      return { card: checked.card, source: "live" };
    } catch {
      const r = this.local.generate(loser, notable);
      return { card: r.card, source: r.source === "local" ? "local" : "cached" };
    }
  }
}
