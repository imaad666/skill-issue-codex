import { BRAND } from "../../brand";
import { AppState } from "../AppState";
import { RhythmEngine } from "../../modes/Rhythm";
import { MoveGallery } from "../MoveGallery";
import type { PlayScore } from "../PlayScore";

export class PlayScreen {
  static render(root: HTMLElement, state: AppState): {
    video: HTMLVideoElement;
    canvas: HTMLCanvasElement;
    canvasP1: HTMLCanvasElement;
    canvasP2: HTMLCanvasElement | null;
    cards: HTMLElement;
    scoreMeta: HTMLElement;
    arena: HTMLElement;
    sets: HTMLElement[];
    pick: HTMLElement;
    error: HTMLElement;
    retry: HTMLButtonElement;
    debug: HTMLElement;
    commentator: HTMLElement;
    patch: HTMLElement;
    quitBtn: HTMLButtonElement;
    backBtn: HTMLButtonElement;
    dispose: () => void;
    phoneBtn: HTMLButtonElement | null;
  } {
    root.innerHTML = `
      <section class="screen screen--play" style="padding-top:12px">
        <div class="play-actions">
          <button class="btn" id="play-back" type="button">Back to games</button>
          <button class="btn btn--ghost" id="quit" type="button">End round</button>
        </div>
        <div class="play-layout">
          <div class="play-arena${state.solo ? " play-arena--solo" : ""}" id="play-arena">
            <video id="cam" class="play-cam" playsinline muted aria-hidden="true"></video>
            <div class="play-score" id="play-score">
              <div class="play-score__cards" id="score-cards" aria-label="Live scores"></div>
              <div class="play-score__meta" id="score-meta"></div>
            </div>
            <canvas id="game" class="play-fx" aria-label="Live gameplay guides"></canvas>
            <div class="play-panel play-panel--p1">
              <canvas id="panel-p1" aria-label="Player 1 camera"></canvas>
            </div>
            ${state.solo ? "" : `<div class="play-panel play-panel--p2">
              <canvas id="panel-p2" aria-label="Player 2 camera"></canvas>
            </div>`}
            <p id="play-error" class="play-error" role="alert" hidden></p>
            <div class="stamp" id="stamp">${BRAND}</div>
          </div>
          <aside class="hud">
            ${MoveGallery.supports(state.modeId) ? MoveGallery.markup(state.modeId, state.modeId === "reps" && state.solo) : ""}
            ${state.modeId === "rhythm" ? `<section class="mode-notes"><h3>Move guide</h3>
              <p>Start the move so it finishes as the symbol reaches your colored line.</p>
              <dl>${Object.entries(RhythmEngine.INSTRUCTIONS).map(([move, text]) => `<dt>${move}</dt><dd>${text}</dd>`).join("")}</dl>
            </section>` : ""}
            ${state.modeId === "saber" ? `<section class="mode-notes"><h3>Phone saber</h3>
              <p>Open the <a href="?saber-marker=1" target="_blank" rel="noopener">phone marker</a> on your phone using the same site address. Face the bright screen toward the webcam and keep your wrist visible.</p>
              <button class="btn" id="saber-phone" type="button" aria-pressed="false">P1 phone tracking</button>
              ${state.solo ? "<p>Make a wide sweep, then stop. Check the Target HP and hit message above the arena.</p>" : ""}
            </section>` : ""}
            ${state.modeId === "spells" ? `<section class="mode-notes"><h3>Cast a spell</h3>
              <p>Start with Bolt: trace a wide straight line with one hand, then hold still. Keep your wrist visible; face a light if tracking drops.</p>
            </section>` : ""}
            <div class="hud__block play-pick" id="exercise-pick" hidden></div>
            <div class="commentator"${state.solo ? " hidden" : ""}>
              <div class="commentator__who">Commentator · ${state.settings.persona}</div>
              <div id="commentator-line">Warming up the roast engine…</div>
            </div>
            <div class="patch-panel"${state.solo ? " hidden" : ""}>
              <div class="patch-panel__badge patch-panel__badge--${
                state.patchBadge === "LIVE" ? "live" : "cached"
              }" id="patch-badge">${state.patchBadge}</div>
              <div class="hud__label">Active rules</div>
              <div id="patch-lines" style="white-space:pre-wrap">${state.rules.changelog}</div>
            </div>
            <button class="btn" id="play-retry" type="button" hidden>Return to camera setup</button>
            <pre id="play-debug" class="hud__block" hidden></pre>
          </aside>
        </div>
      </section>
    `;
    return {
      video: root.querySelector("#cam") as HTMLVideoElement,
      canvas: root.querySelector("#game") as HTMLCanvasElement,
      canvasP1: root.querySelector("#panel-p1") as HTMLCanvasElement,
      canvasP2: root.querySelector<HTMLCanvasElement>("#panel-p2"),
      cards: root.querySelector("#score-cards") as HTMLElement,
      scoreMeta: root.querySelector("#score-meta") as HTMLElement,
      arena: root.querySelector("#play-arena") as HTMLElement,
      sets: [...root.querySelectorAll<HTMLElement>(".move-gallery__item[data-exercise]")],
      pick: root.querySelector("#exercise-pick") as HTMLElement,
      error: root.querySelector("#play-error") as HTMLElement,
      retry: root.querySelector("#play-retry") as HTMLButtonElement,
      debug: root.querySelector("#play-debug") as HTMLElement,
      commentator: root.querySelector("#commentator-line") as HTMLElement,
      patch: root.querySelector("#patch-lines") as HTMLElement,
      quitBtn: root.querySelector("#quit") as HTMLButtonElement,
      backBtn: root.querySelector("#play-back") as HTMLButtonElement,
      dispose: MoveGallery.mount(root),
      phoneBtn: root.querySelector<HTMLButtonElement>("#saber-phone"),
    };
  }

  static updateCards(root: HTMLElement, cards: ReturnType<typeof PlayScore.cards>, names: AppState["profiles"]): void {
    if (root.children.length !== cards.length) {
      root.innerHTML = cards.map((_, i) => `<div class="score-card score-card--${i + 1}">
        <span class="score-card__label"></span><strong></strong><small></small>
        <meter min="0" max="1" value="0" hidden></meter></div>`).join("");
    }
    cards.forEach(({ label, value, unit, fill }, i) => {
      const card = root.children[i]!;
      const player = label === "P1" ? names.p1 : label === "P2" ? names.p2 : null;
      const display = player?.name ? `${label} / ${player.name}` : label;
      [display, value, unit].forEach((text, k) => {
        if (card.children[k]!.textContent !== text) card.children[k]!.textContent = text;
      });
      const meter = card.children[3] as HTMLMeterElement;
      meter.hidden = fill === undefined;
      if (fill !== undefined) {
        if (meter.value !== fill) meter.value = fill;
        if (meter.getAttribute("aria-label") !== `${display} health`) meter.setAttribute("aria-label", `${display} health`);
      }
    });
  }

  static showStamp(root: HTMLElement): void {
    const stamp = root.querySelector("#stamp");
    stamp?.classList.add("stamp--show");
  }

}
