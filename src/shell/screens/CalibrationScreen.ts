import { PLAYER_COLORS } from "../../brand";
import { ModeId } from "../../modes/Mode";
import { Freeze } from "../../modes/Freeze";
import { Rhythm } from "../../modes/Rhythm";
import { Runner } from "../../modes/Runner";
import { JustDance } from "../../modes/JustDance";
import { ModeRegistry } from "../../modes/registry";
import { DebugGate } from "../../pose/DebugGate";
import { PoseEngine } from "../../pose/PoseEngine";
import { TrackingLock } from "../../pose/TrackingLock";
import { TrackingProfile } from "../../pose/TrackingProfile";
import { RuleCardFactory } from "../../patch/RuleCard";
import { AppState } from "../AppState";
import { PlayPanels } from "../PlayPanels";
import { MoveGallery } from "../MoveGallery";

const HOW_TO: Record<ModeId, string> = {
  boxing: "Punch · Cross guard · Dodge",
  reps: "Follow the demo through a full rep",
  "just-dance": "Follow the dancer in real time",
  rhythm: "Cross forearms to block · Drive a fist up for uppercut · Sweep across for hook",
  saber: "Sweep your hand or use a phone marker in-game · Cross arms to guard",
  platformer: "Run · Jump · Crouch",
  runner: "P1: lean to steer and jump hazards · P2: lean to aim, punch to grab pickups or place hazards",
  freeze: "Move to calibrate, then hold still",
  pose: "Copy and hold the ghost pose",
};

export class CalibrationScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { ready: (video: HTMLVideoElement) => void; back: () => void; solo: () => void },
    pose: PoseEngine,
  ): { dispose: () => void } {
    const mode = ModeRegistry.create(state.modeId ?? "boxing");
    const solo = state.solo;
    const needsFeet = TrackingProfile.needsFeet(mode.id);
    const previewRules = solo ? RuleCardFactory.defaults() : state.rules;
    mode.setup({ width: 800, height: 360, rules: previewRules, localSplit: !solo, solo, danceRoutine: state.danceRoutine });
    mode.applyRules(previewRules);
    pose.setSplit(mode.split, mode.id);
    pose.setSolo(solo);
    pose.setCalibration(true);

    root.innerHTML = `
      <section class="screen screen--scene screen--calibration${solo ? " screen--solo" : ""}">
        <h2 class="panel__title">${mode.name}</h2>
        <div class="panel cal-setup">
          <div class="cal-header">
            <p>${solo ? "Stand in the centre." : "P1 stands on the left of the camera view, P2 on the right."}
              ${needsFeet ? "Keep your whole body and feet in view." : "Frame yourself from the waist up, with your shoulders and hips visible."}
              ${solo ? "Stay in frame for 5 seconds to start." : "Both players must stay in frame together for 5 seconds to start."}</p>
            <section class="cal-instructions" aria-label="How to play">
              <p class="cal-guide__instruction">${HOW_TO[mode.id]}</p>
              ${mode instanceof JustDance ? `<div class="cal-routine">
                <label for="dance-routine">Routine</label>
                <select id="dance-routine">
                  ${["Routine 1 · 30s", "Routine 2 · 54s", "Routine 3 · 2m 14s"].map((name, i) =>
                    `<option value="${i}"${i === state.danceRoutine ? " selected" : ""}>${name}</option>`).join("")}
                </select>
                <button class="btn" type="button" id="dance-retry" hidden>Retry guide</button>
              </div>` : ""}
            </section>
            <div class="cal-controls">
              <p id="cal-message" role="status">Enable your webcam and choose Allow in the browser prompt. Video stays on this device.</p>
              <div class="cta-row cal-actions">
                <button class="btn" data-act="camera" type="button">Enable camera</button>
                ${solo ? "" : '<button class="btn btn--ghost" data-act="solo" type="button">Playing alone? Solo test</button>'}
                <button class="btn btn--ghost" data-act="back" type="button">Back</button>
                ${DebugGate.enabled() && !solo ? '<button class="btn" data-act="debug" type="button">Start debug feed</button>' : ""}
              </div>
            </div>
          </div>
          <div class="cal-content">
            <div class="cal-guide">
              ${MoveGallery.supports(mode.id) ? MoveGallery.markup(mode.id) :
              mode instanceof Runner ? Runner.guideMarkup() : mode instanceof Freeze ? Freeze.guideMarkup() :
              `<canvas id="cal-guide-canvas" width="800" height="360" aria-label="${mode.name} move guide"></canvas>`}
            </div>
            <div class="cal-cameras">
              <video id="cal-cam" class="play-cam" playsinline muted aria-hidden="true"></video>
              <div class="cal-stage">
                ${(solo ? ["p1"] : ["p1", "p2"]).map((id) => `
                  <div class="cal-feed cal-feed--${id}">
                    <label for="lock-${id}">${id.toUpperCase()} READY</label>
                    <progress id="lock-${id}" max="1" value="0"></progress>
                    <span id="status-${id}" role="status" class="sr-only"></span>
                    <div class="play-panel play-panel--${id}"><canvas id="cal-${id}" aria-label="${id.toUpperCase()} camera"></canvas></div>
                  </div>`).join("")}
                <div id="countdown" class="cal-countdown" role="status" aria-live="assertive" hidden></div>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    const disposeGallery = MoveGallery.mount(root);
    const video = root.querySelector("#cal-cam") as HTMLVideoElement;
    const message = root.querySelector("#cal-message") as HTMLElement;
    const camera = root.querySelector('[data-act="camera"]') as HTMLButtonElement;
    const countdownEl = root.querySelector("#countdown") as HTMLElement;
    const preview = root.querySelector<HTMLCanvasElement>("#cal-guide-canvas")?.getContext("2d");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let previewStarted = performance.now();
    const paintPreview = () => {
      if (!preview) return;
      const elapsed = performance.now() - previewStarted;
      if (mode instanceof JustDance) mode.previewAt(reducedMotion.matches ? 1200 : elapsed);
      preview.save();
      preview.clearRect(0, 0, preview.canvas.width, preview.canvas.height);
      if (mode instanceof Rhythm) mode.drawPreview(preview, reducedMotion.matches ? 900 : elapsed);
      else mode.draw(preview);
      preview.restore();
    };
    paintPreview();
    let previewAt = performance.now();
    const players = (solo ? ["p1"] as const : ["p1", "p2"] as const).map((id) => ({
      id,
      canvas: root.querySelector<HTMLCanvasElement>(`#cal-${id}`)!,
      name: state.profiles[id].name || id.toUpperCase(),
      lock: root.querySelector<HTMLProgressElement>(`#lock-${id}`)!,
      status: root.querySelector<HTMLElement>(`#status-${id}`)!,
    }));

    const tracking = new TrackingLock();
    let raf = 0;
    let disposed = false;
    let handedOff = false;
    let requesting = false;
    let cameraOn = false;
    const routineSelect = root.querySelector<HTMLSelectElement>("#dance-routine");
    const guideRetry = root.querySelector<HTMLButtonElement>("#dance-retry");
    const resetRoutine = () => {
      if (!(mode instanceof JustDance) || !routineSelect) return;
      state.danceRoutine = Number(routineSelect.value);
      previewStarted = performance.now();
      tracking.reset();
      mode.selectRoutine(state.danceRoutine);
    };
    routineSelect?.addEventListener("change", resetRoutine);
    guideRetry?.addEventListener("click", resetRoutine);
    const proceed = () => {
      handedOff = true;
      handlers.ready(video);
    };
    camera.addEventListener("click", async () => {
      if (requesting) return;
      requesting = true;
      camera.disabled = true;
      message.textContent = "Choose Allow in your browser’s camera prompt.";
      await pose.startCamera(video);
      if (disposed) return;
      requesting = false;
      const error = pose.getSnapshot().error;
      cameraOn = !error;
      camera.hidden = cameraOn;
      camera.disabled = false;
      camera.textContent = "Retry camera";
      message.textContent = error ?? "Camera on. The countdown starts automatically when tracking is ready.";
    });

    const loop = (t: number) => {
      if (disposed) return;
      const snap = pose.getSnapshot();
      if (cameraOn && snap.error) {
        cameraOn = false;
        camera.hidden = false;
        message.textContent = snap.error;
      }
      const sample = snap.poses?.timestampMs ?? -1;
      const now = performance.now();
      const live = cameraOn && snap.source === "camera" &&
        sample >= 0 && now - sample < TrackingLock.MAX_SAMPLE_GAP_MS;
      const guideReady = !(mode instanceof JustDance) || mode.guideState === "ready";
      if (mode instanceof JustDance && guideRetry) guideRetry.hidden = mode.guideState !== "error";
      const allVisible = live && guideReady && players.every(({ id }) => snap.visible[id]);
      const remaining = tracking.update(allVisible ? sample : null, now);
      if (remaining === 0) return proceed();
      const progress = remaining === null ? 0 : 1 - remaining / TrackingLock.HOLD_MS;
      for (const { id, canvas, name, lock, status } of players) {
        const framing = live ? snap.framing[id] : "missing";
        const text = framing === "step-back" && !needsFeet ? "SHOW SHOULDERS AND HIPS" : PlayPanels.status(framing);
        lock.value = progress;
        const announcement = framing !== "detected" ? text
          : !guideReady ? "WAITING FOR GUIDE"
          : remaining !== null ? "TRACKED · STAY IN FRAME" : "WAITING FOR OTHER PLAYER";
        if (status.textContent !== announcement) status.textContent = announcement;
        PlayPanels.fit(canvas);
        PlayPanels.paint(canvas, video, id, snap.poses, framing === "detected", name, "", null, PLAYER_COLORS[id], mode.id, announcement, solo);
      }
      countdownEl.hidden = remaining === null;
      if (remaining !== null) {
        const digit = String(Math.ceil(remaining / 1000));
        if (countdownEl.textContent !== digit) countdownEl.textContent = digit;
      }
      if (preview && remaining === null && t - previewAt >= 1000 / 30) {
        previewAt = t;
        paintPreview();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
    root.querySelector('[data-act="solo"]')?.addEventListener("click", handlers.solo);
    root.querySelector('[data-act="debug"]')?.addEventListener("click", () => {
      if (solo || !DebugGate.enabled()) return;
      if (mode instanceof JustDance && mode.guideState !== "ready") return;
      pose.useSynthetic();
      proceed();
    });

    return {
      dispose: () => {
        disposed = true;
        cancelAnimationFrame(raf);
        disposeGallery();
        mode.destroy();
        pose.setCalibration(false);
        if (!handedOff) pose.stopCamera();
      },
    };
  }
}
