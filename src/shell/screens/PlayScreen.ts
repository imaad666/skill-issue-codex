import { BRAND } from "../../brand";
import { AppState } from "../AppState";

export class PlayScreen {
  static render(root: HTMLElement, state: AppState): {
    video: HTMLVideoElement;
    canvas: HTMLCanvasElement;
    canvasP1: HTMLCanvasElement;
    canvasP2: HTMLCanvasElement | null;
    scoreMain: HTMLElement;
    scoreMeta: HTMLElement;
    arena: HTMLElement;
    hud: HTMLElement;
    pick: HTMLElement;
    error: HTMLElement;
    retry: HTMLButtonElement;
    debug: HTMLElement;
    commentator: HTMLElement;
    patch: HTMLElement;
    quitBtn: HTMLButtonElement;
  } {
    root.innerHTML = `
      <section class="screen screen--play" style="padding-top:12px">
        <div class="play-layout">
          <div class="play-arena${state.solo ? " play-arena--solo" : ""}" id="play-arena">
            <video id="cam" class="play-cam" playsinline muted aria-hidden="true"></video>
            <div class="play-panel play-panel--p1">
              <canvas id="panel-p1"></canvas>
            </div>
            <div class="play-score" id="play-score">
              <div class="play-score__main" id="score-main"></div>
              <div class="play-score__meta" id="score-meta"></div>
            </div>
            ${state.solo ? "" : `<div class="play-panel play-panel--p2">
              <canvas id="panel-p2"></canvas>
            </div>`}
            <canvas id="game" class="play-fx" aria-label="Live gameplay guides"></canvas>
            <p id="play-error" class="play-error" role="alert" hidden></p>
            <div class="stamp" id="stamp">${BRAND}</div>
          </div>
          <aside class="hud">
            <div class="hud__block">
              <div class="hud__label">Mode</div>
              <div id="hud-mode">${state.solo ? "Solo test" : state.modeId ?? ""}</div>
            </div>
            <div class="hud__block" id="hud-stats"></div>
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
            <button class="btn btn--danger" id="quit" type="button">Quit to Results</button>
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
      scoreMain: root.querySelector("#score-main") as HTMLElement,
      scoreMeta: root.querySelector("#score-meta") as HTMLElement,
      arena: root.querySelector("#play-arena") as HTMLElement,
      hud: root.querySelector("#hud-stats") as HTMLElement,
      pick: root.querySelector("#exercise-pick") as HTMLElement,
      error: root.querySelector("#play-error") as HTMLElement,
      retry: root.querySelector("#play-retry") as HTMLButtonElement,
      debug: root.querySelector("#play-debug") as HTMLElement,
      commentator: root.querySelector("#commentator-line") as HTMLElement,
      patch: root.querySelector("#patch-lines") as HTMLElement,
      quitBtn: root.querySelector("#quit") as HTMLButtonElement,
    };
  }

  static showStamp(root: HTMLElement): void {
    const stamp = root.querySelector("#stamp");
    stamp?.classList.add("stamp--show");
  }

}
