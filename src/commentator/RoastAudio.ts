import type { PlayerId } from "../pose/types";
import timing from "./roast-voice.json";
import type { RoastClip } from "./RoastClips";

type Lane = PlayerId | "center";

export class RoastAudio {
  private static readonly url = new URL("../assets/roast-voice.mp3", import.meta.url);
  private static readonly timing: Readonly<Record<string, { offset: number; duration: number }>> = timing;
  private context?: AudioContext;
  private sprite?: AudioBuffer;
  private loading = false;
  private readonly playing = new Map<Lane, AudioBufferSourceNode>();

  /** Call from a trusted gesture, before the click animation replays it. */
  prepare(): void {
    if (typeof AudioContext === "undefined") return;
    try {
      const context = this.context ??= new AudioContext({ latencyHint: "interactive" });
      if (context.state !== "running") void context.resume().catch(() => {});
      if (!this.sprite && !this.loading) {
        this.loading = true;
        void fetch(RoastAudio.url)
          .then((response) => {
            if (!response.ok) throw new Error("Voice asset unavailable");
            return response.arrayBuffer();
          })
          .then((bytes) => context.decodeAudioData(bytes))
          .then((buffer) => { this.sprite = buffer; })
          .catch(() => { /* Text feedback still works. Retry on the next gesture. */ })
          .finally(() => { this.loading = false; });
      }
    } catch {
      // Voice is optional on browsers without Web Audio output.
    }
  }

  play(clip: RoastClip): void {
    const context = this.context;
    const clipTiming = RoastAudio.timing[clip.id];
    const lane = clip.player ?? "center";
    if (!context || context.state !== "running" || !context.createStereoPanner ||
        !this.sprite || !clipTiming || this.playing.has(lane)) return;

    const source = context.createBufferSource();
    const pan = context.createStereoPanner();
    pan.pan.value = lane === "p1" ? -1 : lane === "p2" ? 1 : 0;
    source.buffer = this.sprite;
    source.connect(pan).connect(context.destination);
    source.onended = () => {
      if (this.playing.get(lane) === source) this.playing.delete(lane);
      source.disconnect();
      pan.disconnect();
    };
    this.playing.set(lane, source);
    source.start(0, clipTiming.offset, clipTiming.duration);
  }

  stopPlayers(): void {
    this.stop("p1");
    this.stop("p2");
  }

  stopAll(): void {
    this.stopPlayers();
    this.stop("center");
  }

  private stop(lane: Lane): void {
    const source = this.playing.get(lane);
    if (!source) return;
    this.playing.delete(lane);
    source.stop();
  }
}
