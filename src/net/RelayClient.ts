export type NetRole = "host" | "guest";

export interface RoomState {
  code: string;
  role: NetRole;
  peers: number;
}

type Handler = (msg: RelayMessage) => void;

export type RelayMessage =
  | { type: "welcome"; code: string; role: NetRole }
  | { type: "peer_count"; count: number }
  | { type: "event"; payload: unknown }
  | { type: "feature"; payload: unknown }
  | { type: "chat"; text: string }
  | { type: "error"; message: string };

export class RelayClient {
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  private state: RoomState | null = null;

  getState(): RoomState | null {
    return this.state;
  }

  onMessage(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  private emit(msg: RelayMessage): void {
    for (const h of this.handlers) h(msg);
  }

  connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(url);
      } catch (err) {
        reject(err);
        return;
      }
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", () => reject(new Error("relay connection failed")));
      this.ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as RelayMessage;
          if (msg.type === "welcome") {
            this.state = { code: msg.code, role: msg.role, peers: 1 };
          }
          if (msg.type === "peer_count" && this.state) {
            this.state = { ...this.state, peers: msg.count };
          }
          this.emit(msg);
        } catch {
          // ignore malformed
        }
      });
    });
  }

  createRoom(): void {
    this.send({ type: "create" });
  }

  joinRoom(code: string): void {
    this.send({ type: "join", code: code.toUpperCase() });
  }

  sendEvent(payload: unknown): void {
    this.send({ type: "event", payload });
  }

  sendFeature(payload: unknown): void {
    this.send({ type: "feature", payload });
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
    this.state = null;
  }

  private send(obj: object): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(obj));
  }
}
