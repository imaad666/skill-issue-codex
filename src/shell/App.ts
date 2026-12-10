import { BRAND, PLAYER_COLORS } from "../brand";
import codexMark from "../assets/openai-blossom.svg?raw";
import { Commentator } from "../commentator/Commentator";
import { Mode } from "../modes/Mode";
import { ModeRegistry } from "../modes/registry";
import { ExerciseId, RepRival } from "../modes/RepRival";
import { Saber } from "../modes/Saber";
import { SaberMarker } from "./SaberMarker";
import { DebugGate } from "../pose/DebugGate";
import { DebugOverlay } from "../pose/DebugOverlay";
import { PoseEngine } from "../pose/PoseEngine";
import { PatchNotes } from "../patch/PatchNotes";
import { RuleCardFactory } from "../patch/RuleCard";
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
  private static readonly GUIDE_WIDTH = 800;
  private static readonly GUIDE_HEIGHT = 360;
  private state: AppState = AppStateFactory.initial(window.location.search);
  private readonly pose = new PoseEngine();
  private readonly commentator = new Commentator();
  private patch!: PatchNotes;
  private mode: Mode | null = null;
  private raf = 0;
  private lastFrame = 0;
  private lastPoseSample = -1;
  private saberMarker: SaberMarker | null = null;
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

  start(): void {
    // Unlock on the original gesture, before the dither effect replays the click.
    window.addEventListener("click", (event) => {
      if (event.isTrusted && event.target instanceof Node && this.root.contains(event.target) && !this.state.solo) {
        this.commentator.prepare();
      }
    }, { capture: true });
    this.renderChrome();
    this.pose.start();
    if (this.bootstrapProof()) return;
    this.navigate("title");
  }

  /** Debug-only link to a selected game's setup. */
  private bootstrapProof(): boolean {
    try {
      const q = new URLSearchParams(window.location.search);
      if (!DebugGate.enabled() || q.get("proof") !== "1") return false;
      const mode = q.get("mode");
      const ids = ModeRegistry.meta().map((m) => m.id);
      if (!mode || !ids.includes(mode as (typeof ids)[number])) return false;
      this.state.modeId = mode as AppState["modeId"];
      this.state.settings.debugOverlay = true;
      this.navigate("calibration");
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
          <div class="scoreboard__meta" id="sb-meta">HOME</div>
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

  private navigate(screen: AppState["screen"], video?: HTMLVideoElement): void {
    if (this.state.screen === "results" && screen !== "results") this.commentator.leavePlay();
    this.teardownPlay(screen === "results");
    this.screenDispose?.();
    this.screenDispose = null;
    this.state.screen = screen;
    this.root.querySelector(".cabinet")?.classList.toggle("cabinet--title", screen === "title");
    const el = this.screenEl();
    switch (screen) {
      case "title":
        this.screenDispose = TitleScreen.render(
          el,
          () => this.navigate(this.state.solo ? "modes" : "profiles"),
          () => this.navigate("settings"),
        );
        this.setMeta("HOME");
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
          setSolo: (on) => this.setSolo(on),
        }, this.state.solo);
        this.setMeta("MODE SELECT");
        break;
      case "calibration": {
        const cal = CalibrationScreen.render(
          el,
          this.state,
          {
            ready: (video) => this.navigate("play", video),
            back: () => this.navigate("modes"),
            solo: () => {
              this.setSolo(true);
              this.navigate("calibration");
            },
          },
          this.pose,
        );
        this.screenDispose = cal.dispose;
        this.setMeta("CALIBRATION");
        break;
      }
      case "play":
        if (video) this.mountPlay(video);
        else this.navigate("calibration");
        break;
      case "results":
        ResultsScreen.render(el, this.state, {
          again: () => this.navigate("calibration"),
          profiles: () => this.navigate("profiles"),
          games: () => this.navigate("modes"),
        });
        this.setMeta(this.state.solo ? "SOLO TEST · RESULTS" : "RESULTS · PATCH NOTES");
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

  private setSolo(on: boolean): void {
    this.state.solo = on;
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("solo", "1");
    else url.searchParams.delete("solo");
    window.history.replaceState(window.history.state, "", url);
  }

  private saveSettings(s: SettingsState): void {
    this.state.settings = s;
    this.commentator.setPersona(s.persona);
    this.commentator.setVoice(s.voice);
    this.patch = new PatchNotes(s.patchEndpoint, s.livePatch);
    this.navigate("title");
  }

  private mountPlay(video: HTMLVideoElement): void {
    const id = this.state.modeId ?? "boxing";
    const el = this.screenEl();
    const ui = PlayScreen.render(el, this.state);
    this.screenDispose = ui.dispose;
    video.id = ui.video.id;
    ui.video.replaceWith(video);
    ui.video = video;
    if (video.srcObject && video.paused) void video.play().catch(() => this.pose.stopCamera("Camera playback paused. Return to setup to reconnect."));
    this.canvas = ui.canvas;
    this.playMounted = true;
    this.ending = false;
    this.lastPoseSample = -1;
    this.commentator.setPersona(this.state.settings.persona);
    this.commentator.setVoice(this.state.settings.voice);
    this.commentator.beginMatch();

    this.mode = ModeRegistry.create(id);
    this.pose.setSplit(this.mode.split, this.mode.id);
    this.canvasP1 = ui.canvasP1;
    this.canvasP2 = ui.canvasP2;
    const solo = this.state.solo;
    const rules = solo ? RuleCardFactory.defaults() : this.state.rules;
    this.mode.setup({
      width: App.GUIDE_WIDTH,
      height: App.GUIDE_HEIGHT,
      rules,
      localSplit: !solo,
      solo,
      danceRoutine: this.state.danceRoutine,
      cameraAspect: video.videoHeight ? video.videoWidth / video.videoHeight : undefined,
      reportFeedback: !solo && Commentator.usesGameFeedback(id) ? (event) => this.commentator.feedback(event) : undefined,
    });
    this.mode.applyRules(rules);

    if (id === "boxing" || id === "saber") this.pose.setSyntheticStyle("fighter");
    else if (id === "reps" || id === "platformer" || id === "runner") this.pose.setSyntheticStyle("squatter");
    else this.pose.setSyntheticStyle("mirroring");

    this.pose.resetSession();

    ui.quitBtn.addEventListener("click", () => void this.finishMatch(true));
    ui.backBtn.addEventListener("click", () => this.navigate("modes"));
    ui.phoneBtn?.addEventListener("click", () => {
      if (!(this.mode instanceof Saber)) return;
      this.saberMarker = this.saberMarker ? null : new SaberMarker();
      this.mode.setMarkers(this.saberMarker !== null);
      ui.phoneBtn!.setAttribute("aria-pressed", String(this.saberMarker !== null));
    });
    ui.retry.addEventListener("click", () => this.navigate("calibration"));
    this.setMeta(`${solo ? "SOLO TEST" : "PLAY"} · ${this.mode.name}`);
    this.lastFrame = performance.now();
    const loop = (t: number) => {
      if (!this.playMounted) return;
      const dt = Math.min(id === "just-dance" ? Infinity : 50, Math.max(0, t - this.lastFrame));
      this.lastFrame = t;
      this.tickPlay(dt, ui);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private fitCanvas(canvas: HTMLCanvasElement): void {
    PlayPanels.fit(canvas);
  }

  private tickPlay(
    dt: number,
    ui: ReturnType<typeof PlayScreen.render>,
  ): void {
    if (!this.mode || !this.canvas || !this.canvasP1) return;
    const solo = this.state.solo;
    const snap = this.pose.getSnapshot();
    const sample = snap.poses?.timestampMs ?? -1;
    const live = sample >= 0 && Math.abs(this.lastFrame - sample) < 300;
    const freshSample = live && sample !== this.lastPoseSample;
    const events = freshSample ? snap.events : [];
    this.lastPoseSample = sample;
    if (!this.ending && !snap.error) {
      if (this.mode instanceof Saber && this.saberMarker && (freshSample || !live)) {
        const markers = freshSample && snap.source === "camera"
          ? this.saberMarker.sample(ui.video, snap.features.filter((f) => f.player === "p1"), sample)
          : {};
        this.mode.setMarkers(true, markers);
      }
      this.mode.update(dt, live ? snap.features : [], events, null,
        freshSample ? Math.max(0, this.lastFrame - sample) : undefined);
      if (!solo && !Commentator.usesGameFeedback(this.mode.id)) this.commentator.observe(events);
    }
    ui.error.hidden = !snap.error;
    ui.retry.hidden = !snap.error || this.ending;
    if (ui.error.textContent !== snap.error) ui.error.textContent = snap.error ?? "";

    PlayPanels.fit(this.canvasP1);
    if (this.canvasP2) PlayPanels.fit(this.canvasP2);
    this.fitCanvas(this.canvas);

    const hud = this.mode.getHud();
    PlayPanels.paint(
      this.canvasP1,
      ui.video,
      "p1",
      snap.poses,
      live && snap.visible.p1,
      this.state.profiles.p1.name || "P1",
      "",
      null,
      PLAYER_COLORS.p1,
      this.mode.id,
      PlayPanels.status(live ? snap.framing.p1 : "missing"),
      solo,
    );
    if (this.canvasP2) PlayPanels.paint(
        this.canvasP2,
        ui.video,
        "p2",
        snap.poses,
        live && snap.visible.p2,
        this.state.profiles.p2.name || "P2",
        "",
        null,
        PLAYER_COLORS.p2,
        this.mode.id,
        PlayPanels.status(live ? snap.framing.p2 : "missing"),
      );

    PlayScreen.updateCards(ui.cards, PlayScore.cards(this.mode, hud, solo), this.state.profiles);
    const meta = PlayScore.metaLine(hud, solo);
    if (ui.scoreMeta.textContent !== meta) ui.scoreMeta.textContent = meta;

    const ctx = this.canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.save();
      ctx.scale(this.canvas.width / App.GUIDE_WIDTH, this.canvas.height / App.GUIDE_HEIGHT);
      this.mode.draw(ctx);
      ctx.restore();
    }
    if (DebugGate.enabled() && this.state.settings.debugOverlay) {
      ui.debug.hidden = false;
      const detail = DebugOverlay.format(snap.source, snap.features, this.pose.getRecentEvents());
      if (detail !== ui.debug.textContent) ui.debug.textContent = detail;
    }

    for (const [i, row] of ui.sets.entries()) {
      const current = row.dataset.exercise === hud.exercise;
      row.classList.toggle("circuit__done", typeof hud.set === "number" && i + 1 < hud.set);
      if (current && !row.hasAttribute("aria-current")) row.setAttribute("aria-current", "step");
      else if (!current && row.hasAttribute("aria-current")) row.removeAttribute("aria-current");
    }
    if (!solo && ui.commentator.textContent !== this.commentator.getLine()) {
      ui.commentator.textContent = this.commentator.getLine();
    }

    if (this.mode instanceof RepRival && this.mode.getAwaitingPick()) {
      ui.pick.hidden = false;
      this.ensurePickUi(ui.pick, this.mode);
    } else if (!ui.pick.hidden) {
      ui.pick.hidden = true;
      ui.pick.replaceChildren();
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
    const finishedMode = this.mode;
    const showResults = () => {
      if (this.mode === finishedMode) this.navigate("results");
    };
    this.ending = true;
    if (!this.state.solo) PlayScreen.showStamp(this.screenEl());

    const result = this.mode.getResult();
    void forced;
    if (!this.state.solo) this.commentator.matchEnd(result.winner);

    this.state.lastResult = {
      winner: String(result.winner),
      scores: result.scores,
      notable: result.notable,
      sweat: result.sweat,
      modeName: this.mode.name,
    };
    if (this.state.solo) {
      this.navigate("results");
      return;
    }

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
      setTimeout(showResults, 700);
      return;
    }

    const patch = await this.patch.afterMatch(loser, result.notable, finishedMode.name);
    if (this.mode !== finishedMode) return;
    this.state.rules = patch.card;
    this.state.patchDiff = patch.diffLines;
    this.state.patchBadge =
      patch.source === "live" ? "LIVE" : patch.source === "local" ? "LOCAL" : "CACHED";

    setTimeout(showResults, 700);
  }

  private teardownPlay(keepResult: boolean): void {
    if (this.playMounted) {
      this.pose.stopCamera();
      this.commentator.leavePlay(keepResult);
    }
    this.playMounted = false;
    cancelAnimationFrame(this.raf);
    this.mode?.destroy();
    this.saberMarker = null;
    this.mode = null;
    this.canvas = null;
    this.canvasP1 = null;
    this.canvasP2 = null;
  }
}
