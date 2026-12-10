import { BRAND } from "../../brand";
import { AppState } from "../AppState";

export class ResultsScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { again: () => void; lobby: () => void; title: () => void },
  ): void {
    const r = state.lastResult;
    const loser =
      r && r.winner !== "draw" && r.winner !== "coop"
        ? r.winner === "p1"
          ? "P2"
          : "P1"
        : "SOMEONE";
    root.innerHTML = `
      <section class="screen">
        <h2 class="panel__title">RESULTS</h2>
        <div class="grid-2">
          <div class="panel" style="position:relative">
            <div class="stamp stamp--show">${BRAND}</div>
            <p style="margin-top:48px">Mode: <strong>${r?.modeName ?? "—"}</strong></p>
            <p>Winner: <strong>${(r?.winner ?? "—").toString().toUpperCase()}</strong></p>
            <p>Sweat score: <strong>${r?.sweat ?? 0}</strong></p>
            <p style="color:var(--brand-muted)">${(r?.notable ?? []).join(" · ") || "No notable moments."}</p>
          </div>
          <div class="patch-panel">
            <div class="patch-panel__badge patch-panel__badge--${
              state.patchBadge === "LIVE" ? "live" : "cached"
            }">${state.patchBadge}</div>
            <div class="hud__label">Patch Notes — nerfing ${loser}</div>
            <pre style="white-space:pre-wrap;margin:0;font-family:var(--font-mono)">${state.patchDiff.join(
              "\n",
            )}</pre>
          </div>
        </div>
        <div class="cta-row" style="justify-content:flex-start">
          <button class="btn" data-act="again" type="button">Next Round (patched)</button>
          <button class="btn btn--lime" data-act="lobby" type="button">Lobby</button>
          <button class="btn btn--ghost" data-act="title" type="button">Title</button>
        </div>
      </section>
    `;
    root.querySelector('[data-act="again"]')?.addEventListener("click", handlers.again);
    root.querySelector('[data-act="lobby"]')?.addEventListener("click", handlers.lobby);
    root.querySelector('[data-act="title"]')?.addEventListener("click", handlers.title);
  }
}
