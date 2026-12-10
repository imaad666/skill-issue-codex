import { ModeRegistry } from "../../modes/registry";
import { ModeId } from "../../modes/Mode";
import { TrackingProfile } from "../../pose/TrackingProfile";
import fistFightGlyph from "../../assets/modes/fist-fight.svg?raw";
import repRivalGlyph from "../../assets/modes/rep-rival.svg?raw";
import mirrorMatchGlyph from "../../assets/modes/mirror-match.svg?raw";
import rhythmGlyph from "../../assets/modes/rhythm.svg?raw";
import saberGlyph from "../../assets/modes/saber.svg?raw";
import platformerGlyph from "../../assets/modes/platformer.svg?raw";
import runnerGlyph from "../../assets/modes/runner.svg?raw";
import spellsGlyph from "../../assets/modes/spells.svg?raw";
import freezeGlyph from "../../assets/modes/freeze.svg?raw";
import poseGlyph from "../../assets/modes/pose.svg?raw";
import keysGlyph from "../../assets/modes/keys.svg?raw";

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
  pose: "2 PLAYERS · SHOWDOWN",
  keys: "2 PLAYERS · ARCADE",
};

export class ModeSelectScreen {
  static render(
    root: HTMLElement,
    handlers: { pick: (id: ModeId) => void; back: () => void; setSolo: (on: boolean) => void },
    solo: boolean,
  ): void {
    const modes = ModeRegistry.meta();
    const glyphs: Record<ModeId, string> = {
      boxing: fistFightGlyph,
      reps: repRivalGlyph,
      mirror: mirrorMatchGlyph,
      rhythm: rhythmGlyph,
      saber: saberGlyph,
      platformer: platformerGlyph,
      runner: runnerGlyph,
      spells: spellsGlyph,
      freeze: freezeGlyph,
      pose: poseGlyph,
      keys: keysGlyph,
    };
    const tile = (mode: (typeof modes)[number], index: number): string => {
      const tracking = TrackingProfile.forMode(mode.id).label;
      return `<button class="mode-tile" data-mode="${mode.id}" type="button" aria-label="${mode.name}. Tracks ${tracking.toLowerCase()}. ${mode.blurb}">
        <span class="mode-tile__top"><span>${String(index + 1).padStart(2, "0")}</span><span>${tracking}</span></span>
        <span class="mode-tile__art">${glyphs[mode.id]}</span>
        <span class="mode-tile__name">${mode.name}</span>
        <span class="mode-tile__blurb">${mode.blurb}</span>
        <span class="mode-tile__bottom"><span data-format="${PLAYERS[mode.id] ?? "2 PLAYERS"} · LOCAL">${solo ? "SOLO PRACTICE" : `${PLAYERS[mode.id]} · LOCAL`}</span><span>${MOVES[mode.id] ?? ""}</span></span>
      </button>`;
    };
    root.innerHTML = `
      <section class="screen screen--scene mode-select">
        <header class="mode-select__header">
          <div>
            <h2 class="mode-select__title">CHOOSE YOUR<br><span>MODE</span></h2>
            <p class="mode-select__sub">LOCAL ARCADE / SELECT A GAME</p>
          </div>
          <div class="mode-select__controls">
            <button class="btn solo-toggle" data-act="solo" type="button" aria-pressed="${solo}">Solo test <span aria-hidden="true">${solo ? "ON" : "OFF"}</span></button>
            <div class="mode-select__status"><span></span>${modes.length} MODES</div>
          </div>
        </header>
        <div class="mode-grid">
          ${modes.map(tile).join("")}
        </div>
        <footer class="mode-select__footer">
          <button class="btn btn--ghost" data-act="back" type="button">← BACK TO TITLE</button>
          <span class="mode-select__hint">SELECT A TILE</span>
        </footer>
      </section>
    `;
    root.querySelectorAll("button[data-mode]:not(:disabled)").forEach((el) => {
      el.addEventListener("click", () => {
        handlers.pick((el as HTMLButtonElement).dataset.mode as ModeId);
      });
    });
    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
    const toggle = root.querySelector<HTMLButtonElement>('[data-act="solo"]')!;
    toggle.addEventListener("click", () => {
      solo = !solo;
      handlers.setSolo(solo);
      toggle.setAttribute("aria-pressed", String(solo));
      toggle.querySelector("span")!.textContent = solo ? "ON" : "OFF";
      root.querySelectorAll<HTMLElement>("[data-format]").forEach((el) => {
        el.textContent = solo ? "SOLO PRACTICE" : el.dataset.format!;
      });
    });
  }
}
