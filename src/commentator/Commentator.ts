import type { GameFeedback, ModeId, ModeResult } from "../modes/Mode";
import type { PoseEvent } from "../pose/EventLayer";
import type { PlayerId } from "../pose/types";
import { Persona, RoastBank } from "./lines";
import { RoastAudio } from "./RoastAudio";
import { RoastClips } from "./RoastClips";

export class Commentator {
  private static readonly READY = "Camera warmed up. Try not to flinch.";
  private static readonly PLAYER_COOLDOWN_MS = 2800;
  private line = Commentator.READY;
  private persona: Persona = "english";
  private voice = true;
  private lastSpeak = -Infinity;
  private readonly lastPlayerCall: Record<PlayerId, number> = { p1: -Infinity, p2: -Infinity };

  constructor(private readonly audio: Pick<RoastAudio, "prepare" | "play" | "stopPlayers" | "stopAll"> = new RoastAudio()) {}

  static usesGameFeedback(mode: ModeId): boolean {
    return mode === "boxing" || mode === "rhythm";
  }

  prepare(): void {
    if (this.voice) this.audio.prepare();
  }

  beginMatch(): void {
    this.audio.stopAll();
    this.cancelLegacySpeech();
    this.lastSpeak = this.lastPlayerCall.p1 = this.lastPlayerCall.p2 = -Infinity;
    this.line = Commentator.READY;
  }

  leavePlay(): void {
    this.audio.stopPlayers();
    this.cancelLegacySpeech();
  }

  setPersona(persona: Persona): void {
    this.persona = persona;
  }

  setVoice(on: boolean): void {
    this.voice = on;
    if (!on) {
      this.audio.stopAll();
      this.cancelLegacySpeech();
    }
  }

  getLine(): string {
    return this.line;
  }

  getPersona(): Persona {
    return this.persona;
  }

  observe(events: PoseEvent[]): void {
    for (const e of events) {
      // Honesty rule: only cite emitted events.
      const roast = RoastBank.forEvent(e, this.persona);
      if (roast) this.sayLegacy(roast);
    }
  }

  feedback(event: GameFeedback): void {
    const now = performance.now();
    if (now - this.lastPlayerCall[event.player] < Commentator.PLAYER_COOLDOWN_MS) return;
    this.lastPlayerCall[event.player] = now;
    const clip = RoastClips.forFeedback(event, this.persona);
    this.line = clip.text;
    if (this.voice) this.audio.play(clip);
  }

  matchEnd(winner: ModeResult["winner"]): void {
    this.leavePlay();
    const clip = RoastClips.forResult(winner, this.persona);
    this.line = clip.text;
    if (this.voice) this.audio.play(clip);
  }

  private cancelLegacySpeech(): void {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }

  private sayLegacy(text: string): void {
    this.line = text;
    const now = performance.now();
    if (!this.voice || now - this.lastSpeak < 1600) return;
    this.lastSpeak = now;
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05;
      u.pitch = 1;
      window.speechSynthesis.speak(u);
    } catch {
      // voice optional
    }
  }
}
