import { BRAND, TAGLINE } from "../../brand";
import fistFightGlyph from "../../assets/modes/fist-fight.svg?raw";

export class TitleScreen {
  static render(root: HTMLElement, onStart: () => void, onSettings: () => void): void {
    root.innerHTML = `
      <section class="screen screen--title">
        <p class="scoreboard__meta">CODEX COMMUNITY · KOCHI FITNESS EDITION</p>
        <h1 class="hero-brand">${BRAND}<span>!!</span></h1>
        <div>
          <p class="hero-tag">${TAGLINE}</p>
          <p class="title-description">A body-powered arcade. Three live games. Lose the round and the next one gets patched.</p>
        </div>
        <div class="cta-row">
          <button class="btn" data-act="start" type="button">Insert Coin</button>
          <button class="btn btn--ghost" data-act="settings" type="button">Settings</button>
        </div>
        <p class="privacy-note">Video stays on this device. Online play ships movement events only — never your camera feed.</p>
        <div class="title-scene" aria-hidden="true">${fistFightGlyph}</div>
      </section>
    `;
    root.querySelector('[data-act="start"]')?.addEventListener("click", onStart);
    root.querySelector('[data-act="settings"]')?.addEventListener("click", onSettings);
  }
}
