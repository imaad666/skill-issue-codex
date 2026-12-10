import { Persona } from "../../commentator/lines";
import { DebugGate } from "../../pose/DebugGate";
import { AppState, SettingsState } from "../AppState";

export class SettingsScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { save: (s: SettingsState) => void; back: () => void },
  ): void {
    const s = state.settings;
    const debugOk = DebugGate.enabled();
    root.innerHTML = `
      <section class="screen">
        <h2 class="panel__title">SETTINGS</h2>
        <div class="panel grid-2">
          <div class="field">
            <label><input type="checkbox" id="dbg" ${s.debugOverlay ? "checked" : ""}/> Debug overlay</label>
          </div>
          <div class="field">
            <label><input type="checkbox" id="voice" ${s.voice ? "checked" : ""}/> Commentator voice</label>
          </div>
          <div class="field">
            <label><input type="checkbox" id="synth" ${s.preferSynthetic ? "checked" : ""} ${debugOk ? "" : "disabled"}/> Prefer synthetic poses ${debugOk ? "(?debug=1)" : "(needs ?debug=1)"}</label>
          </div>
          <div class="field">
            <label><input type="checkbox" id="live" ${s.livePatch ? "checked" : ""}/> Live OpenAI patches (via relay)</label>
          </div>
          <div class="field">
            <label for="persona">Commentator persona</label>
            <select id="persona">
              <option value="english" ${s.persona === "english" ? "selected" : ""}>English</option>
              <option value="hinglish" ${s.persona === "hinglish" ? "selected" : ""}>Hinglish</option>
              <option value="manglish" ${s.persona === "manglish" ? "selected" : ""}>Manglish</option>
            </select>
          </div>
          <div class="field">
            <label for="relay">Relay WebSocket URL</label>
            <input id="relay" value="${s.relayUrl}" />
          </div>
          <div class="field">
            <label for="patch">Patch endpoint</label>
            <input id="patch" value="${s.patchEndpoint}" />
          </div>
        </div>
        <p class="privacy-note">API keys live only in the relay server env (<code>OPENAI_API_KEY</code>). Never commit keys. Webcam is required unless <code>?debug=1</code>.</p>
        <div class="cta-row" style="justify-content:flex-start">
          <button class="btn" data-act="save" type="button">Save</button>
          <button class="btn btn--ghost" data-act="back" type="button">Back</button>
        </div>
      </section>
    `;
    root.querySelector('[data-act="save"]')?.addEventListener("click", () => {
      handlers.save({
        debugOverlay: (root.querySelector("#dbg") as HTMLInputElement).checked,
        voice: (root.querySelector("#voice") as HTMLInputElement).checked,
        preferSynthetic: debugOk && (root.querySelector("#synth") as HTMLInputElement).checked,
        livePatch: (root.querySelector("#live") as HTMLInputElement).checked,
        persona: (root.querySelector("#persona") as HTMLSelectElement).value as Persona,
        relayUrl: (root.querySelector("#relay") as HTMLInputElement).value.trim(),
        patchEndpoint: (root.querySelector("#patch") as HTMLInputElement).value.trim(),
      });
    });
    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
  }
}
