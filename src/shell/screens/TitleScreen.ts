import { BRAND, TAGLINE } from "../../brand";

export class TitleScreen {
  static render(root: HTMLElement, onStart: () => void, onSettings: () => void): () => void {
    root.innerHTML = `
      <section class="screen screen--title">
        <div class="title-stack">
          <img class="title-mark" src="${import.meta.env.BASE_URL}brand-mark.png" width="256" height="256" alt="" />
          <div class="title-box title-box--brand">
            <h1 class="hero-brand">${BRAND}<span>!!</span></h1>
          </div>
          <div class="title-box title-copy">
            <p class="hero-tag">${TAGLINE}</p>
            <p class="title-description">A body-powered arcade. Lose the round and the next one gets patched.</p>
          </div>
          <div class="title-box title-actions">
            <p class="title-device-note">This works best on laptops or desktops.</p>
            <div class="cta-row">
              <button class="btn" data-act="start" type="button">Insert Coin</button>
              <button class="btn btn--ghost" data-act="settings" type="button">Settings</button>
            </div>
            <p class="privacy-note">Your video and player selfies stay on this device.</p>
          </div>
        </div>
      </section>
    `;
    root.querySelector('[data-act="start"]')?.addEventListener("click", onStart);
    root.querySelector('[data-act="settings"]')?.addEventListener("click", onSettings);

    const mark = root.querySelector<HTMLImageElement>(".title-mark")!;
    let inView = false;
    const sync = () => mark.classList.toggle("title-mark--live", inView && !document.hidden);
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    visibility.observe(mark);
    document.addEventListener("visibilitychange", sync);
    return () => {
      visibility.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }
}
