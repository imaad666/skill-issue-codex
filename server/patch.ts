import type { IncomingMessage } from "node:http";

/** Server-side RuleCard generation. Key never leaves the relay. */
export class PatchEndpoint {
  async handle(body: string): Promise<{ status: number; body: unknown }> {
    let parsed: { loser?: string; notable?: string[]; modeName?: string };
    try {
      parsed = JSON.parse(body);
    } catch {
      return { status: 400, body: { error: "bad json" } };
    }

    const loser = parsed.loser === "p1" || parsed.loser === "p2" ? parsed.loser : "p2";
    const key = process.env.OPENAI_API_KEY;

    if (!key) {
      return { status: 200, body: PatchEndpoint.localCard(loser, parsed.notable ?? []) };
    }

    try {
      const card = await PatchEndpoint.fromOpenAI(key, loser, parsed.notable ?? [], parsed.modeName ?? "mode");
      return { status: 200, body: card };
    } catch (err) {
      return {
        status: 200,
        body: PatchEndpoint.localCard(loser, parsed.notable ?? [], String(err)),
      };
    }
  }

  static async readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString("utf8");
  }

  private static localCard(loser: string, notable: string[], reasonExtra = ""): object {
    const version = `v0.1.${10 + Math.floor(Math.random() * 40)}`;
    return {
      version,
      target: loser,
      changelog: `${loser.toUpperCase()} damage cut to 0.6x; block arm locked to left`,
      reason: notable[0] ?? reasonExtra ?? "local fallback patch",
      damageMultiplier: 0.6,
      speedMultiplier: 1,
      gravityMultiplier: 1.2,
      allowedMoves: ["jab", "block", "dodge"],
      blockArm: "left",
      repRangeScale: 0.7,
      poseWindowMs: 1600,
      handicapLabel: "server local patch",
    };
  }

  private static async fromOpenAI(
    key: string,
    loser: string,
    notable: string[],
    modeName: string,
  ): Promise<object> {
    const prompt = `Return ONLY JSON for a fitness arcade RuleCard nerfing player ${loser} after mode ${modeName}. Notable: ${notable.join(
      "; ",
    )}. Fields: version (string), target ("p1"|"p2"), changelog, reason, damageMultiplier (0.25-2.5), speedMultiplier (0.5-2), gravityMultiplier (0.5-3), allowedMoves (array of jab|cross|block|dodge|all), blockArm (either|left|right), repRangeScale (0.35-1.5), poseWindowMs (800-4000), handicapLabel.`;

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
        temperature: 0.7,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You write tiny validated game rule patches as JSON." },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`openai ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error("empty openai content");
    return JSON.parse(content) as object;
  }
}
