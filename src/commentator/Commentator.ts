import type { GameFeedback, ModeId, ModeResult } from "../modes/Mode";
import type { PoseEvent } from "../pose/EventLayer";
import { Persona, RoastBank } from "./lines";
import { RoastAudio } from "./RoastAudio";
import { RoastClips } from "./RoastClips";

export class Commentator {
  private static readonly READY = "Camera warmed up. Try not to flinch.";
  private static readonly CALL_GAP_MS = 3600;
  private line = Commentator.READY;
  private persona: Persona = "english";
  private voice = true;
  private lastCall = -Infinity;

  constructor(private readonly audio: Pick<RoastAudio, "prepare" | "play" | "speak" | "stopPlayers" | "stopAll"> = new RoastAudio()) {}

  static usesGameFeedback(mode: ModeId): boolean {
    return mode === "boxing" || mode === "rhythm";
  }

  prepare(): void {
    if (this.voice) this.audio.prepare();
  }

  beginMatch(): void {
    this.audio.stopAll();
    this.lastCall = -Infinity;
    this.line = Commentator.READY;
  }

  leavePlay(keepResult = false): void {
    if (keepResult) this.audio.stopPlayers();
    else this.audio.stopAll();
  }

  setPersona(persona: Persona): void {
    this.persona = persona;
  }

  setVoice(on: boolean): void {
    this.voice = on;
    if (!on) this.audio.stopAll();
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
      if (roast && this.takeCall()) {
        this.line = roast;
        if (this.voice) this.audio.speak(roast);
        break;
      }
    }
  }

  feedback(event: GameFeedback): void {
    if (!this.takeCall()) return;
    const clip = RoastClips.forFeedback(event, this.persona);
    this.line = clip.text;
    if (this.voice) this.audio.play(clip);
  }

  matchEnd(winner: ModeResult["winner"]): void {
    const clip = RoastClips.forResult(winner, this.persona);
    this.line = clip.text;
    if (this.voice) this.audio.play(clip);
  }

  private takeCall(): boolean {
    const now = performance.now();
    if (now - this.lastCall < Commentator.CALL_GAP_MS) return false;
    this.lastCall = now;
    return true;
  }
}
