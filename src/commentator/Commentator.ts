import { PoseEvent } from "../pose/EventLayer";
import { Persona, RoastBank } from "./lines";

export class Commentator {
  private line = "Camera warmed up. Try not to flinch.";
  private persona: Persona = "english";
  private voice = true;
  private lastSpeak = 0;

  setPersona(persona: Persona): void {
    this.persona = persona;
  }

  setVoice(on: boolean): void {
    this.voice = on;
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
      if (roast) this.say(roast);
    }
  }

  matchEnd(winner: string): void {
    this.say(RoastBank.matchEnd(winner, this.persona));
  }

  say(text: string): void {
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
