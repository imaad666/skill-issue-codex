import { BRAND, TAGLINE } from "../../brand";

export class TitleScreen {
  static render(root: HTMLElement, onStart: () => void, onSettings: () => void): void {
    root.innerHTML = `
      <section class="screen screen--title">
        <div class="title-stack">
          <div class="title-box title-box--brand">
            <h1 class="hero-brand">${BRAND}<span>!!</span></h1>
          </div>
          <div class="title-box title-copy">
            <p class="hero-tag">${TAGLINE}</p>
            <p class="title-description">A body-powered arcade. Eleven games. Lose the round and the next one gets patched.</p>
          </div>
          <div class="title-box title-actions">
            <div class="title-wave-layer" aria-hidden="true"></div>
            <div class="cta-row">
              <button class="btn btn--coin" data-act="start" type="button"><span>Insert Coin</span></button>
              <button class="btn btn--ghost" data-act="settings" type="button">Settings</button>
            </div>
            <p class="privacy-note">Your video and player selfies stay on this device.</p>
          </div>
        </div>
      </section>
    `;
    const startButton = root.querySelector<HTMLButtonElement>('[data-act="start"]');
    const actionPanel = root.querySelector<HTMLElement>(".title-actions");
    startButton?.addEventListener("click", () => {
      if (!startButton || !actionPanel) {
        onStart();
        return;
      }

      startButton.disabled = true;
      startButton.classList.add("is-dithering");
      actionPanel.classList.add("is-dithering");

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        onStart();
        return;
      }

      window.setTimeout(onStart, 1120);
    });
    root.querySelector('[data-act="settings"]')?.addEventListener("click", onSettings);
  }
}
