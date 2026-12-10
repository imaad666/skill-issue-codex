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
          ? "Draw"
          : "—";
    const units = state.modeId === "reps" ? "reps" : state.modeId === "saber" && state.solo ? "damage dealt" :
      state.modeId === "saber" || state.modeId === "boxing" ? "round wins" :
      state.modeId === "spells" ? "HP left" : state.modeId === "platformer" ? "metres" : "score";
    root.innerHTML = `
      <section class="screen screen--summary">
        <div class="results-layout">
          <section class="results-board" aria-label="Round scorecard">
            <header class="results-board__header">
              <div><h2 class="panel__title">${state.solo ? "Practice results" : "Match results"}</h2><p>${ResultsScreen.escapeHtml(r?.modeName ?? "—")}</p></div>
              <span>${state.solo ? "Solo" : r?.winner === "coop" ? "Co-op" : r?.winner === "draw" ? "Draw" :
                r ? `${ResultsScreen.escapeHtml(winner)} wins` : "No result"}</span>
            </header>
            <div class="play-score__cards">
              ${ResultsScreen.profileSummary("p1", state, units)}
              ${!state.solo ? ResultsScreen.profileSummary("p2", state, state.modeId === "runner" ? "hits" : units) :
                state.modeId === "spells" ? `<div class="score-card score-card--2"><span class="score-card__label">Target</span>
                  <strong>${r?.scores.p2 ?? 0}</strong><small>HP left</small></div>` : ""}
            </div>
            <footer class="results-board__footer">Sweat score <strong>${r?.sweat ?? 0}</strong></footer>
          </section>
          <aside class="results-detail">
            <section class="mode-notes"><h3>Round highlights</h3>
              ${r?.notable.length ? `<ul>${r.notable.map((line) => `<li>${ResultsScreen.escapeHtml(line)}</li>`).join("")}</ul>` : "<p>No highlights recorded.</p>"}
            </section>
          ${state.solo ? "" : `<section class="mode-notes">
            <div class="patch-panel__badge patch-panel__badge--${
              state.patchBadge === "LIVE" ? "live" : "cached"
            }">${state.patchBadge}</div>
            <h3>${loserPlayer ? `Patch Notes · ${ResultsScreen.escapeHtml(loser)}` : "Patch Notes"}</h3>
            <pre>${ResultsScreen.escapeHtml(state.patchDiff.join(
              "\n",
            ))}</pre>
          </section>`}
          </aside>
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

  private static profileSummary(player: "p1" | "p2", state: AppState, unit: string): string {
    const profile = state.profiles[player];
    const avatar = profile.selfie
      ? `<img src="${ResultsScreen.escapeHtml(profile.selfie)}" alt="" />`
      : `<span class="results-profile__empty">${player.toUpperCase()}</span>`;
    return `<div class="score-card score-card--${player === "p1" ? 1 : 2}">
      <div class="results-profile">${avatar}<span>${ResultsScreen.escapeHtml(profile.name || player.toUpperCase())}</span></div>
      <strong>${state.lastResult?.scores[player] ?? 0}</strong><small>${unit}</small></div>`;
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
