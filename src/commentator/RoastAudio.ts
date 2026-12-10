import timing from "./roast-voice.json";
import type { RoastClip } from "./RoastClips";

type VoicePlayback = { playerCall: boolean; stop: () => void };

export class RoastAudio {
  private static readonly url = new URL("../assets/roast-voice.mp3", import.meta.url);
  private static readonly timing: Readonly<Record<string, { offset: number; duration: number }>> = timing;
  private context?: AudioContext;
  private sprite?: AudioBuffer;
  private loading = false;
  private playing?: VoicePlayback;
  private quietUntil = -Infinity;

  constructor(private readonly now: () => number = () => performance.now()) {}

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
    if (!context || context.state !== "running" || !this.sprite || !clipTiming || this.busy()) return;

    const source = context.createBufferSource();
    const gain = context.createGain();
    gain.gain.value = .72;
    source.buffer = this.sprite;
    source.connect(gain).connect(context.destination);
    const playback = { playerCall: clip.player !== undefined, stop: () => source.stop() };
    const finish = () => {
      this.release(playback);
      source.disconnect();
      gain.disconnect();
    };
    source.onended = finish;
    this.playing = playback;
    try {
      source.start(0, clipTiming.offset, clipTiming.duration);
    } catch {
      finish();
    }
  }

  speak(text: string): void {
    if (typeof window === "undefined" || typeof SpeechSynthesisUtterance === "undefined" || this.busy()) return;
    const speech = window.speechSynthesis;
    if (!speech) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = .95;
    utterance.volume = .72;
    const playback = { playerCall: true, stop: () => speech.cancel() };
    utterance.onend = utterance.onerror = () => this.release(playback);
    this.playing = playback;
    try {
      speech.speak(utterance);
    } catch {
      this.release(playback);
    }
  }

  stopPlayers(): void {
    if (this.playing?.playerCall) this.stopAll();
  }

  stopAll(): void {
    const playback = this.playing;
    if (!playback) return;
    this.release(playback);
    playback.stop();
  }

  private busy(): boolean {
    const speech = typeof window === "undefined" ? undefined : window.speechSynthesis;
    return !!(this.playing || speech?.speaking || speech?.pending || this.now() < this.quietUntil);
  }

  private release(playback: VoicePlayback): void {
    if (this.playing !== playback) return;
    this.playing = undefined;
    this.quietUntil = this.now() + 500;
  }
}
