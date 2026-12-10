import http from "node:http";
import { PatchEndpoint } from "./patch";

const PORT = Number(process.env.PORT ?? 8787);

class SkillIssueRelay {
  static start(): void {
    const patch = new PatchEndpoint();

    const server = http.createServer(async (req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, brand: "SKILL ISSUE" }));
        return;
      }

      if (req.url === "/patch" && req.method === "POST") {
        const body = await PatchEndpoint.readBody(req);
        const result = await patch.handle(body);
        res.writeHead(result.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result.body));
        return;
      }

      res.writeHead(404);
      res.end("not found");
    });

    server.listen(PORT, () => {
      console.log(`[skill-issue patch service] http on :${PORT}`);
    });
  }
}

SkillIssueRelay.start();
