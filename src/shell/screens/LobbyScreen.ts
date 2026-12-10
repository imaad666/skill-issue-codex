import { BRAND } from "../../brand";
import { AppState } from "../AppState";

export class LobbyScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: {
      local: () => void;
      createRoom: () => void;
      joinRoom: (code: string) => void;
      back: () => void;
    },
  ): void {
    root.innerHTML = `
      <section class="screen">
        <div>
          <h2 class="panel__title">LOBBY</h2>
          <p style="color:var(--brand-muted);margin:0">Same cabinet. Two seats. Pick local split-cam or online room codes.</p>
        </div>
        <div class="grid-2">
          <div class="panel">
            <h3 class="mode-card__name">LOCAL</h3>
            <p class="mode-card__blurb">One webcam. Frame splits left/right by hip position (or synthetic dual feed).</p>
            <div class="split-hint"><span>P1 LEFT</span><span>P2 RIGHT</span></div>
            <div class="cta-row" style="justify-content:flex-start;margin-top:16px">
              <button class="btn" data-act="local" type="button">Play Local</button>
            </div>
          </div>
          <div class="panel">
            <h3 class="mode-card__name">ONLINE</h3>
            <p class="mode-card__blurb">4-letter room. Events over WebSocket. Host referees. Best with Mirror Match.</p>
            <div class="field" style="margin-top:12px">
              <label for="join-code">Join code</label>
              <input id="join-code" maxlength="4" placeholder="AB12" value="${state.roomCode}" />
            </div>
            <div class="cta-row" style="justify-content:flex-start;margin-top:16px">
              <button class="btn btn--lime" data-act="create" type="button">Create Room</button>
              <button class="btn btn--ghost" data-act="join" type="button">Join</button>
            </div>
            ${
              state.roomCode
                ? `<p style="margin-top:12px">Room <span class="room-code">${state.roomCode}</span></p>`
                : ""
            }
          </div>
        </div>
        <div class="cta-row" style="justify-content:flex-start">
          <button class="btn btn--ghost" data-act="back" type="button">Back to ${BRAND}</button>
        </div>
      </section>
    `;
    root.querySelector('[data-act="local"]')?.addEventListener("click", handlers.local);
    root.querySelector('[data-act="create"]')?.addEventListener("click", handlers.createRoom);
    root.querySelector('[data-act="join"]')?.addEventListener("click", () => {
      const code = (root.querySelector("#join-code") as HTMLInputElement).value.trim();
      handlers.joinRoom(code);
    });
    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
  }
}
