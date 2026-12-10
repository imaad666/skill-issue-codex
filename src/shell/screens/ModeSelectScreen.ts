import { ModeRegistry } from "../../modes/registry";
import { ModeId } from "../../modes/Mode";
import { AppState } from "../AppState";
import fistFightGlyph from "../../assets/modes/fist-fight.svg?raw";
import repRivalGlyph from "../../assets/modes/rep-rival.svg?raw";
import mirrorMatchGlyph from "../../assets/modes/mirror-match.svg?raw";

const FALLBACK_GLYPH = `<svg viewBox="0 0 96 96" aria-hidden="true"><rect x="16" y="16" width="64" height="64" fill="none" stroke="currentColor" stroke-width="4"/><path d="M32 48h32M48 32v32" stroke="currentColor" stroke-width="4"/></svg>`;

const MOVES: Partial<Record<ModeId, string>> = {
  boxing: "PUNCH / BLOCK / DODGE",
  reps: "SQUAT / JUMP / REPEAT",
  mirror: "MIRROR / HOLD / SYNC",
  rhythm: "PUNCH / BEAT / COMBO",
  saber: "SWING / BLOCK / PAIR",
  platformer: "LEAN / JUMP / LAND",
  runner: "RUN / DODGE / SABOTAGE",
  spells: "DRAW / MATCH / CAST",
  freeze: "HOLD / HIDE / OUTLAST",
  pose: "POSE / HOLD / SCORE",
  keys: "GESTURE / MAP / PLAY",
};

const PLAYERS: Partial<Record<ModeId, string>> = {
  boxing: "2 PLAYERS · VERSUS",
  reps: "2 PLAYERS · VERSUS",
  mirror: "2 PLAYERS · CO-OP",
  rhythm: "2 PLAYERS · VERSUS",
  saber: "2 PLAYERS · DUEL",
  platformer: "2 PLAYERS · CO-OP",
  runner: "2 PLAYERS · ASYMMETRIC",
  spells: "2 PLAYERS · DUEL",
  freeze: "2 PLAYERS · VERSUS",
  pose: "1–2 PLAYERS · SHOWDOWN",
  keys: "1–2 PLAYERS · ARCADE",
};

export class ModeSelectScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { pick: (id: ModeId) => void; back: () => void },
  ): void {
    const modes = ModeRegistry.meta();
    const glyphs: Record<string, string> = {
      boxing: fistFightGlyph,
      reps: repRivalGlyph,
      mirror: mirrorMatchGlyph,
    };
    const playableCount = modes.filter((mode) => state.path !== "online" || mode.onlineCapable).length;
    const tile = (mode: (typeof modes)[number], index: number): string => {
      const onlineBlocked = state.path === "online" && !mode.onlineCapable;
      const status = onlineBlocked ? "LOCAL ONLY" : "PLAYABLE";
      const disabled = onlineBlocked ? "disabled aria-disabled=\"true\"" : "";
      return `<button class="mode-tile" data-mode="${mode.id}" type="button" ${disabled} aria-label="${status}: ${mode.name}. ${mode.blurb}">
        <span class="mode-tile__top"><span>${String(index + 1).padStart(2, "0")}</span><span>${status}</span></span>
        <span class="mode-tile__art">${glyphs[mode.id] ?? FALLBACK_GLYPH}</span>
        <span class="mode-tile__name">${mode.name}</span>
        <span class="mode-tile__blurb">${mode.blurb}</span>
        <span class="mode-tile__bottom"><span>${PLAYERS[mode.id] ?? "2 PLAYERS"} · ${mode.onlineCapable ? "ONLINE" : "LOCAL"}</span><span>${MOVES[mode.id] ?? ""}</span></span>
      </button>`;
    };
    root.innerHTML = `
      <section class="screen screen--scene mode-select">
        <header class="mode-select__header">
          <div>
            <h2 class="mode-select__title">CHOOSE YOUR<br><span>MODE</span></h2>
            <p class="mode-select__sub">${state.path === "online" ? "ONLINE ROOM / LOCAL-ONLY GAMES ARE LOCKED" : "LOCAL ARCADE / SELECT A GAME"}</p>
          </div>
          <div class="mode-select__status"><span></span>${playableCount} PLAYABLE</div>
        </header>
        <div class="mode-grid">
          ${modes.map(tile).join("")}
        </div>
        <footer class="mode-select__footer">
          <button class="btn btn--ghost" data-act="back" type="button">← BACK TO LOBBY</button>
          <span class="mode-select__hint">SELECT A TILE</span>
        </footer>
      </section>
    `;
    root.querySelectorAll("button[data-mode]:not(:disabled)").forEach((el) => {
      el.addEventListener("click", () => {
        const section = root.querySelector<HTMLElement>(".mode-select");
        if (!section || section.classList.contains("mode-select--leaving")) return;

        const picked = el as HTMLButtonElement;
        const id = picked.dataset.mode as ModeId;
        const tiles = Array.from(root.querySelectorAll<HTMLElement>(".mode-grid .mode-tile"));
        tiles.forEach((tileEl, index) => {
          tileEl.style.setProperty("--tile-index", String(index));
          tileEl.style.setProperty("--tile-drift", `${((index % 5) - 2) * 48}px`);
          tileEl.style.setProperty("--tile-tilt", `${((index % 7) - 3) * 3}deg`);
          tileEl.classList.add("mode-tile--falling");
        });
        picked.classList.add("mode-tile--chosen");
        section.classList.add("mode-select--leaving");
        section.setAttribute("aria-busy", "true");
        root.querySelector<HTMLButtonElement>('[data-act="back"]')?.setAttribute("disabled", "true");

        const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1_140;
        window.setTimeout(() => handlers.pick(id), delay);
      });
    });
    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
  }
}
