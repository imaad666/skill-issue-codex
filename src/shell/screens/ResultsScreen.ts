import { BRAND } from "../../brand";
import { AppState } from "../AppState";

export class ResultsScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { again: () => void; profiles: () => void; title: () => void },
  ): void {
    const r = state.lastResult;
    const nameFor = (player: "p1" | "p2"): string => state.profiles[player].name || player.toUpperCase();
    const loserPlayer =
      r && r.winner !== "draw" && r.winner !== "coop"
        ? r.winner === "p1"
          ? "p2"
          : "p1"
        : null;
    const loser = loserPlayer ? nameFor(loserPlayer) : "SOMEONE";
    const winner = r?.winner === "p1" || r?.winner === "p2"
      ? nameFor(r.winner)
      : r?.winner === "coop"
        ? "TEAM"
        : r?.winner === "draw"
          ? "DRAW"
          : "—";
    root.innerHTML = `
      <section class="screen screen--summary">
        <h2 class="panel__title">RESULTS</h2>
        <div class="grid-2">
          <div class="panel" style="position:relative">
            ${state.solo ? "" : `<div class="stamp stamp--show">${BRAND}</div>`}
            <div class="results-profiles">
              ${ResultsScreen.profileSummary("p1", state)}
              ${state.solo ? "" : ResultsScreen.profileSummary("p2", state)}
            </div>
            <p style="margin-top:48px">Mode: <strong>${r?.modeName ?? "—"}</strong></p>
            ${state.solo ? `<p>Practice score: <strong>${r?.scores.p1 ?? 0}</strong></p>` : `<p>Winner: <strong>${ResultsScreen.escapeHtml(winner)}</strong></p>`}
            <p>Sweat score: <strong>${r?.sweat ?? 0}</strong></p>
            <p style="color:var(--brand-muted)">${(r?.notable ?? []).join(" · ") || "No notable moments."}</p>
          </div>
          ${state.solo ? `<div class="panel"><h3>SOLO TEST</h3><p>Practice rounds do not apply Patch Notes.</p></div>` : `<div class="patch-panel">
            <div class="patch-panel__badge patch-panel__badge--${
              state.patchBadge === "LIVE" ? "live" : "cached"
            }">${state.patchBadge}</div>
            <div class="hud__label">Patch Notes — nerfing ${ResultsScreen.escapeHtml(loser)}</div>
            <pre style="white-space:pre-wrap;margin:0;font-family:var(--font-mono)">${state.patchDiff.join(
              "\n",
            )}</pre>
          </div>`}
        </div>
        <div class="cta-row" style="justify-content:flex-start">
          <button class="btn" data-act="again" type="button">${state.solo ? "Play again" : "Next Round (patched)"}</button>
          <button class="btn btn--lime" data-act="profiles" type="button">Edit Players</button>
          <button class="btn btn--ghost" data-act="title" type="button">Title</button>
        </div>
      </section>
    `;
    root.querySelector('[data-act="again"]')?.addEventListener("click", handlers.again);
    root.querySelector('[data-act="profiles"]')?.addEventListener("click", handlers.profiles);
    root.querySelector('[data-act="title"]')?.addEventListener("click", handlers.title);
  }

  private static profileSummary(player: "p1" | "p2", state: AppState): string {
    const profile = state.profiles[player];
    const avatar = profile.selfie
      ? `<img src="${profile.selfie}" alt="" />`
      : `<span class="results-profile__empty">${player.toUpperCase()}</span>`;
    return `<div class="results-profile">${avatar}<span>${ResultsScreen.escapeHtml(profile.name || player.toUpperCase())}</span></div>`;
  }

  private static escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => {
      const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return entities[char] ?? char;
    });
  }
}
