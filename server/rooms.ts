import { WebSocket } from "ws";

interface Client {
  socket: WebSocket;
  code: string | null;
  role: "host" | "guest" | null;
}

export class RoomHub {
  private readonly clients = new Map<WebSocket, Client>();
  private readonly rooms = new Map<string, Set<WebSocket>>();

  attach(socket: WebSocket): void {
    const client: Client = { socket, code: null, role: null };
    this.clients.set(socket, client);

    socket.on("message", (raw) => {
      let msg: { type: string; code?: string; payload?: unknown; text?: string };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        RoomHub.send(socket, { type: "error", message: "bad json" });
        return;
      }

      if (msg.type === "create") {
        const code = RoomHub.code();
        this.join(socket, code, "host");
        RoomHub.send(socket, { type: "welcome", code, role: "host" });
        this.broadcastCount(code);
        return;
      }

      if (msg.type === "join" && msg.code) {
        const code = msg.code.toUpperCase();
        if (!this.rooms.has(code)) {
          RoomHub.send(socket, { type: "error", message: "room not found" });
          return;
        }
        this.join(socket, code, "guest");
        RoomHub.send(socket, { type: "welcome", code, role: "guest" });
        this.broadcastCount(code);
        return;
      }

      if ((msg.type === "event" || msg.type === "feature" || msg.type === "chat") && client.code) {
        this.fanout(client.code, socket, msg);
      }
    });

    socket.on("close", () => {
      const c = this.clients.get(socket);
      if (c?.code) {
        this.rooms.get(c.code)?.delete(socket);
        if (this.rooms.get(c.code)?.size === 0) this.rooms.delete(c.code);
        else this.broadcastCount(c.code);
      }
      this.clients.delete(socket);
    });
  }

  private join(socket: WebSocket, code: string, role: "host" | "guest"): void {
    const client = this.clients.get(socket);
    if (!client) return;
    if (client.code) this.rooms.get(client.code)?.delete(socket);
    client.code = code;
    client.role = role;
    if (!this.rooms.has(code)) this.rooms.set(code, new Set());
    this.rooms.get(code)!.add(socket);
  }

  private fanout(code: string, from: WebSocket, msg: object): void {
    for (const peer of this.rooms.get(code) ?? []) {
      if (peer !== from && peer.readyState === WebSocket.OPEN) {
        RoomHub.send(peer, msg);
      }
    }
  }

  private broadcastCount(code: string): void {
    const count = this.rooms.get(code)?.size ?? 0;
    for (const peer of this.rooms.get(code) ?? []) {
      RoomHub.send(peer, { type: "peer_count", count });
    }
  }

  private static send(socket: WebSocket, obj: object): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(obj));
  }

  private static code(): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 4; i++) {
      out += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return out;
  }
}
