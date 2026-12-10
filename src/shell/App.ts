import { BRAND } from "../brand";
import codexMark from "../assets/openai-blossom.svg?raw";
import { Commentator } from "../commentator/Commentator";
import { Mode } from "../modes/Mode";
import { ModeRegistry } from "../modes/registry";
import { ExerciseId, RepRival } from "../modes/RepRival";
import { DebugGate } from "../pose/DebugGate";
import { DebugOverlay } from "../pose/DebugOverlay";
import { PoseEngine } from "../pose/PoseEngine";
import { PatchNotes } from "../patch/PatchNotes";
import { PlayerId } from "../pose/types";
import { AppState, AppStateFactory, SettingsState } from "./AppState";
import { PlayPanels } from "./PlayPanels";
import { PlayScore } from "./PlayScore";
import { CalibrationScreen } from "./screens/CalibrationScreen";
import { ModeSelectScreen } from "./screens/ModeSelectScreen";
import { ProfileSetupScreen } from "./screens/ProfileSetupScreen";
import { PlayScreen } from "./screens/PlayScreen";
import { ResultsScreen } from "./screens/ResultsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { TitleScreen } from "./screens/TitleScreen";

export class App {
  private state: AppState = AppStateFactory.initial();
  private readonly pose = new PoseEngine();
  private readonly commentator = new Commentator();
  private patch!: PatchNotes;
  private mode: Mode | null = null;
  private raf = 0;
  private lastFrame = 0;
  private playMounted = false;
  private canvas: HTMLCanvasElement | null = null;
  private canvasP1: HTMLCanvasElement | null = null;
  private canvasP2: HTMLCanvasElement | null = null;
  private ending = false;
  private screenDispose: (() => void) | null = null;

  constructor(private readonly root: HTMLElement) {
    this.patch = new PatchNotes(
      this.state.settings.patchEndpoint,
      this.state.settings.livePatch,
    );
  }

  async start(): Promise<void> {
    this.renderChrome();
    await this.pose.init();
    this.pose.start();
    if (this.bootstrapProof()) return;
    this.navigate("title");
  }

  /** `?proof=1&mode=boxing` jumps straight into play with debug overlay for capture. */
  private bootstrapProof(): boolean {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("proof") !== "1") return false;
      const mode = q.get("mode");
      const ids = ModeRegistry.meta().map((m) => m.id);
      if (!mode || !ids.includes(mode as (typeof ids)[number])) return false;
      this.state.modeId = mode as AppState["modeId"];
      this.state.settings.debugOverlay = true;
      this.navigate("play");
      return true;
    } catch {
      return false;
    }
  }

  private renderChrome(): void {
    this.root.innerHTML = `
      <div class="cabinet">
        <header class="scoreboard">
          <div class="scoreboard__brand">${BRAND} / FIT ARCADE</div>
          <div class="scoreboard__mark">
            <span class="scoreboard__mark-icon" aria-hidden="true">${codexMark}</span>
            <span>CODEX COMMUNITY HACKATHON · KOCHI FITNESS EDITION</span>
          </div>
          <div class="scoreboard__meta" id="sb-meta">TITLE</div>
        </header>
        <div id="screen"></div>
      </div>
    `;
  }

  private screenEl(): HTMLElement {
    return this.root.querySelector("#screen") as HTMLElement;
  }

  private setMeta(text: string): void {
    const el = this.root.querySelector("#sb-meta");
    if (el) el.textContent = text;
  }

  private navigate(screen: AppState["screen"]): void {
    this.teardownPlay();
    this.screenDispose?.();
    this.screenDispose = null;
    this.state.screen = screen;
    this.root.querySelector(".cabinet")?.classList.toggle("cabinet--title", screen === "title");
    const el = this.screenEl();
    switch (screen) {
      case "title":
        TitleScreen.render(
          el,
          () => this.navigate("profiles"),
          () => this.navigate("settings"),
        );
        this.setMeta("TITLE");
        break;
      case "profiles": {
        const profiles = ProfileSetupScreen.render(el, this.state, {
          continue: () => this.navigate("modes"),
          skip: () => this.navigate("modes"),
          back: () => this.navigate("title"),
        });
        this.screenDispose = profiles.dispose;
        this.setMeta("PLAYER SETUP");
        break;
      }
      case "modes":
        ModeSelectScreen.render(el, {
          pick: (id) => {
            this.state.modeId = id;
            this.navigate("calibration");
          },
          back: () => this.navigate("title"),
        });
        this.setMeta("MODE SELECT");
        break;
      case "calibration": {
        const cal = CalibrationScreen.render(
          el,
          this.state,
          {
            ready: () => this.navigate("play"),
            back: () => this.navigate("modes"),
          },
          this.pose,
        );
        this.screenDispose = cal.dispose;
        this.setMeta("CALIBRATION");
        break;
      }
      case "play":
        void this.mountPlay();
        break;
      case "results":
        ResultsScreen.render(el, this.state, {
          again: () => this.navigate("calibration"),
          profiles: () => this.navigate("profiles"),
          title: () => this.navigate("title"),
        });
        this.setMeta("RESULTS · PATCH NOTES");
        break;
      case "settings":
        SettingsScreen.render(el, this.state, {
          save: (s) => this.saveSettings(s),
          back: () => this.navigate("title"),
        });
        this.setMeta("SETTINGS");
        break;
    }
  }

  private saveSettings(s: SettingsState): void {
    this.state.settings = s;
    this.commentator.setPersona(s.persona);
    this.commentator.setVoice(s.voice);
    this.patch = new PatchNotes(s.patchEndpoint, s.livePatch);
    this.navigate("title");
  }

  private async mountPlay(): Promise<void> {
    const id = this.state.modeId ?? "boxing";
    const el = this.screenEl();
    const ui = PlayScreen.render(el, this.state);
    this.canvas = ui.canvas;
    this.playMounted = true;
    this.ending = false;
    this.commentator.setPersona(this.state.settings.persona);
    this.commentator.setVoice(this.state.settings.voice);

    this.mode = ModeRegistry.create(id);
    this.pose.setSplit(this.mode.split);
    this.canvasP1 = ui.canvasP1;
    this.canvasP2 = ui.canvasP2;
    PlayScreen.setSolo(ui.arena, this.mode.players === 1);
    this.fitCanvas(ui.canvas);
    PlayPanels.fit(ui.canvasP1);
    PlayPanels.fit(ui.canvasP2);
    this.mode.setup({
      width: ui.canvas.width,
      height: ui.canvas.height,
      rules: this.state.rules,
      localSplit: true,
    });
    this.mode.applyRules(this.state.rules);

    if (id === "boxing" || id === "saber" || id === "spells") this.pose.setSyntheticStyle("fighter");
    else if (id === "reps" || id === "platformer" || id === "runner") this.pose.setSyntheticStyle("squatter");
    else this.pose.setSyntheticStyle("mirroring");

    this.pose.resetSession();
    if (this.state.settings.preferSynthetic && DebugGate.enabled()) {
      this.pose.useSynthetic();
    } else {
      await this.pose.startCamera(ui.video);
      const err = this.pose.getSnapshot().error;
      if (err && this.pose.getSnapshot().source === "camera") {
        ui.hud.insertAdjacentHTML(
          "afterbegin",
          `<div style="color:#f66;margin-bottom:8px">${err}</div>`,
        );
      }
    }

    ui.quitBtn.addEventListener("click", () => void this.finishMatch(true));
    this.setMeta(`PLAY · ${this.mode.name}`);
    this.lastFrame = performance.now();
    const loop = (t: number) => {
      if (!this.playMounted) return;
      const dt = Math.min(50, t - this.lastFrame);
      this.lastFrame = t;
      this.tickPlay(dt, ui);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private fitCanvas(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(640, Math.floor(rect.width * devicePixelRatio));
    canvas.height = Math.max(360, Math.floor(rect.height * devicePixelRatio));
  }

  private tickPlay(
    dt: number,
    ui: ReturnType<typeof PlayScreen.render>,
  ): void {
    if (!this.mode || !this.canvas || !this.canvasP1 || !this.canvasP2) return;
    const snap = this.pose.getSnapshot();
    this.mode.update(dt, snap.features, snap.events, snap.poses);
    this.commentator.observe(snap.events);

    PlayPanels.fit(this.canvasP1);
    PlayPanels.fit(this.canvasP2);
    this.fitCanvas(this.canvas);

    const hud = this.mode.getHud();
    const solo = this.mode.players === 1;
    PlayPanels.paint(
      this.canvasP1,
      ui.video,
      "p1",
      snap.poses,
      snap.visible.p1 || snap.source !== "camera",
      this.state.profiles.p1.name || "P1",
      PlayScore.panelValue("p1", hud),
      PlayScore.panelFill("p1", hud),
      "#ff5a00",
      this.mode.id,
    );
    if (!solo) {
      PlayPanels.paint(
        this.canvasP2,
        ui.video,
        "p2",
        snap.poses,
        snap.visible.p2 || snap.source !== "camera",
        this.state.profiles.p2.name || "P2",
        PlayScore.panelValue("p2", hud),
        PlayScore.panelFill("p2", hud),
        "#c8ff00",
        this.mode.id,
      );
    }

    ui.scoreMain.textContent = PlayScore.mainLine(this.mode, hud);
    ui.scoreMeta.textContent = PlayScore.metaLine(hud);

    const ctx = this.canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.mode.draw(ctx);
      if (this.state.settings.debugOverlay) {
        DebugOverlay.draw(ctx, snap.poses, snap.features, this.pose.getRecentEvents(), true);
      }
    }

    ui.hud.innerHTML = Object.entries(hud)
      .map(([k, v]) => `<div><span style="color:var(--brand-muted)">${k}</span> ${v}</div>`)
      .join("");
    ui.commentator.textContent = this.commentator.getLine();

    if (this.mode instanceof RepRival && this.mode.getAwaitingPick()) {
      this.ensurePickUi(ui.hud, this.mode);
    }

    if (this.mode.isFinished() && !this.ending) {
      void this.finishMatch(false);
    }
  }

  private ensurePickUi(hud: HTMLElement, mode: RepRival): void {
    if (hud.querySelector("[data-pick]")) return;
    const loser = mode.getAwaitingPick();
    const wrap = document.createElement("div");
    wrap.style.marginTop = "8px";
    wrap.innerHTML = `<div class="hud__label">${loser?.toUpperCase()} picks next (also their handicap)</div>`;
    for (const opt of mode.getPickOptions()) {
      const b = document.createElement("button");
      b.className = "btn";
      b.style.margin = "4px 4px 0 0";
      b.style.padding = "8px 10px";
      b.dataset.pick = opt.id;
      b.textContent = opt.label;
      b.type = "button";
      b.addEventListener("click", () => {
        mode.chooseNext(opt.id as ExerciseId);
        wrap.remove();
        this.ending = false;
      });
      wrap.appendChild(b);
    }
    hud.appendChild(wrap);
  }

  private async finishMatch(forced: boolean): Promise<void> {
    if (this.ending || !this.mode) return;
    this.ending = true;
    PlayScreen.showStamp(this.screenEl());

    const result = this.mode.getResult();
    void forced;
    this.commentator.matchEnd(String(result.winner));

    this.state.lastResult = {
      winner: String(result.winner),
      scores: result.scores,
      notable: result.notable,
      sweat: result.sweat,
      modeName: this.mode.name,
    };

    let loser: PlayerId = "p2";
    if (result.winner === "p1") loser = "p2";
    else if (result.winner === "p2") loser = "p1";
    else if (result.winner === "draw") {
      // Draw: nobody gets nerfed — keep prior rules target as none by using a no-op path.
      // PatchNotes still runs; LocalPatchGenerator may target a player — we pass p1 but
      // RuleCardFactory can no-op. Prefer not inventing a loser.
      loser = "p1";
    } else if (result.winner === "coop") loser = Math.random() < 0.5 ? "p1" : "p2";

    // On draw, skip nerf: keep current rules.
    if (result.winner === "draw") {
      this.state.patchBadge = "LOCAL";
      this.state.patchDiff = ["draw — nobody patched"];
      setTimeout(() => this.navigate("results"), 700);
      return;
    }

    const patch = await this.patch.afterMatch(loser, result.notable, this.mode.name);
    this.state.rules = patch.card;
    this.state.patchDiff = patch.diffLines;
    this.state.patchBadge =
      patch.source === "live" ? "LIVE" : patch.source === "local" ? "LOCAL" : "CACHED";

    setTimeout(() => this.navigate("results"), 700);
  }

  private teardownPlay(): void {
    this.playMounted = false;
    cancelAnimationFrame(this.raf);
    this.mode?.destroy();
    this.mode = null;
    this.canvas = null;
    this.canvasP1 = null;
    this.canvasP2 = null;
  }
}
