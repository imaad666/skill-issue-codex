import { PLAYER_COLORS } from "../../brand";
import { ModeId } from "../../modes/Mode";
import { Freeze } from "../../modes/Freeze";
import { Runner } from "../../modes/Runner";
import { MirrorMatch } from "../../modes/MirrorMatch";
import { ModeRegistry } from "../../modes/registry";
import { DebugGate } from "../../pose/DebugGate";
import { PoseEngine } from "../../pose/PoseEngine";
import { ThumbLock } from "../../pose/ThumbLock";
import { RuleCardFactory } from "../../patch/RuleCard";
import { AppState } from "../AppState";
import { PlayPanels } from "../PlayPanels";

const HOW_TO: Record<ModeId, string> = {
  boxing: "Punch · Cross guard · Dodge",
  reps: "Follow the demo through a full rep",
  mirror: "Follow the dancer in real time",
  rhythm: "Match the move at the hit line",
  saber: "Swing · Cross guard",
  platformer: "Run · Jump · Crouch",
  runner: "Lean to steer · Jump hazards",
  spells: "Trace a shape, then pause",
  freeze: "Move to calibrate, then hold still",
  pose: "Copy and hold the ghost pose",
  keys: "Match each gesture to its key",
};

export class CalibrationScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { ready: (video: HTMLVideoElement) => void; back: () => void },
    pose: PoseEngine,
  ): { dispose: () => void } {
    const mode = ModeRegistry.create(state.modeId ?? "boxing");
    const solo = state.solo;
    const previewRules = solo ? RuleCardFactory.defaults() : state.rules;
    mode.setup({ width: 800, height: 360, rules: previewRules, localSplit: !solo, solo, danceRoutine: state.danceRoutine });
    mode.applyRules(previewRules);
    pose.setSplit(mode.split);
    pose.setSolo(solo);
    pose.setGesturesEnabled(true);

    root.innerHTML = `
      <section class="screen screen--scene screen--calibration${solo ? " screen--solo" : ""}">
        <h2 class="panel__title">${mode.name}</h2>
        <div class="panel cal-setup">
          <p>${solo ? "Solo test · Stand in the centre with your whole body in frame." : "Stand back until your whole body fits. P1 takes the left screen, P2 the right."} Hold a thumbs-up to lock in.</p>
          <p id="cal-message" role="status">Enable your webcam and choose Allow in the browser prompt. Video stays on this device.</p>
          <div class="cta-row cal-actions">
            <button class="btn" data-act="camera" type="button">Enable camera</button>
            <button class="btn btn--ghost" data-act="back" type="button">Back</button>
            ${DebugGate.enabled() && !solo ? '<button class="btn" data-act="debug" type="button">Start debug feed</button>' : ""}
          </div>
          <video id="cal-cam" class="play-cam" playsinline muted aria-hidden="true"></video>
          <div class="cal-locks">
            <div><label for="lock-p1">P1 READY</label><progress id="lock-p1" max="1" value="0"></progress><span id="status-p1" role="status" class="sr-only"></span></div>
            ${solo ? "" : '<div><label for="lock-p2">P2 READY</label><progress id="lock-p2" max="1" value="0"></progress><span id="status-p2" role="status" class="sr-only"></span></div>'}
          </div>
          <div class="cal-stage">
            <div class="play-panel play-panel--p1"><canvas id="cal-p1" aria-label="Player 1 camera"></canvas></div>
            ${solo ? "" : '<div class="play-panel play-panel--p2"><canvas id="cal-p2" aria-label="Player 2 camera"></canvas></div>'}
            <div id="countdown" class="cal-countdown" role="status" aria-live="assertive" hidden></div>
          </div>
          <section class="cal-guide" aria-label="How to play">
            ${mode instanceof MirrorMatch ? `<div class="cal-actions">
              <label for="dance-routine">Routine</label>
              <select id="dance-routine">
                ${["Routine 1 · 30s", "Routine 2 · 54s", "Routine 3 · 2m 14s"].map((name, i) =>
                  `<option value="${i}"${i === state.danceRoutine ? " selected" : ""}>${name}</option>`).join("")}
              </select>
              <button class="btn" type="button" id="dance-retry" hidden>Retry guide</button>
            </div>` : ""}
            ${mode instanceof Runner ? Runner.guideMarkup() : mode instanceof Freeze ? Freeze.guideMarkup() :
            `<figure><canvas id="cal-guide-canvas" width="800" height="360" aria-label="${mode.name} move guide"></canvas><figcaption>${HOW_TO[mode.id]}</figcaption></figure>`}
          </section>
        </div>
      </section>
    `;

    const video = root.querySelector("#cal-cam") as HTMLVideoElement;
    const message = root.querySelector("#cal-message") as HTMLElement;
    const camera = root.querySelector('[data-act="camera"]') as HTMLButtonElement;
    const countdownEl = root.querySelector("#countdown") as HTMLElement;
    const preview = root.querySelector<HTMLCanvasElement>("#cal-guide-canvas")?.getContext("2d");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let previewStarted = performance.now();
    const paintPreview = () => {
      if (!preview) return;
      if (mode instanceof MirrorMatch) mode.previewAt(reducedMotion.matches ? 1200 : performance.now() - previewStarted);
      preview.save();
      preview.clearRect(0, 0, preview.canvas.width, preview.canvas.height);
      mode.draw(preview);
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

    const thumb = new ThumbLock();
    let raf = 0;
    let lastSample = -1;
    let deadline = 0;
    let disposed = false;
    let handedOff = false;
    let requesting = false;
    let cameraOn = false;
    const routineSelect = root.querySelector<HTMLSelectElement>("#dance-routine");
    const guideRetry = root.querySelector<HTMLButtonElement>("#dance-retry");
    const resetRoutine = () => {
      if (!(mode instanceof MirrorMatch) || !routineSelect) return;
      state.danceRoutine = Number(routineSelect.value);
      previewStarted = performance.now();
      deadline = 0;
      thumb.reset();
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
      message.textContent = error ?? (solo ? "Camera on. Hold a thumbs-up until your ready meter fills." : "Camera on. Both players: hold a thumbs-up until your ready meters fill.");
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
      const live = cameraOn && sample >= 0 && Math.abs(t - sample) < 300;
      const guideReady = !(mode instanceof MirrorMatch) || mode.guideState === "ready";
      if (mode instanceof MirrorMatch && guideRetry) guideRetry.hidden = mode.guideState !== "error";
      const allVisible = live && guideReady && players.every(({ id }) => snap.visible[id]);
      if (!allVisible && deadline) {
        deadline = 0;
        thumb.reset();
      }
      for (const { id } of players) if (!live || !snap.visible[id]) thumb.reset(id);
      const dt = sample === lastSample || lastSample < 0 ? 0 : Math.min(100, Math.max(0, sample - lastSample));
      lastSample = sample;
      const locks = thumb.update(live ? snap.thumbsUp : {}, dt);
      for (const { id, canvas, name, lock, status } of players) {
        const framing = live ? snap.framing[id] : "missing";
        const text = PlayPanels.status(framing);
        lock.value = locks[id];
        const announcement = locks[id] === 1 ? `${text} · LOCKED` : text;
        if (status.textContent !== announcement) status.textContent = announcement;
        PlayPanels.fit(canvas);
        PlayPanels.paint(canvas, video, id, snap.poses, framing === "detected", name, "", null, PLAYER_COLORS[id], null, text, solo);
      }
      if (allVisible && (solo ? locks.p1 === 1 : locks.bothLocked) && !deadline) deadline = t + 3000;
      countdownEl.hidden = !deadline;
      if (deadline) {
        if (t >= deadline && allVisible) return proceed();
        const digit = String(Math.ceil((deadline - t) / 1000));
        if (countdownEl.textContent !== digit) countdownEl.textContent = digit;
      }
      if (preview && !deadline && t - previewAt >= 1000 / 30) {
        previewAt = t;
        paintPreview();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
    root.querySelector('[data-act="debug"]')?.addEventListener("click", () => {
      if (solo || !DebugGate.enabled()) return;
      if (mode instanceof MirrorMatch && mode.guideState !== "ready") return;
      pose.useSynthetic();
      proceed();
    });

    return {
      dispose: () => {
        disposed = true;
        cancelAnimationFrame(raf);
        mode.destroy();
        pose.setGesturesEnabled(false);
        if (!handedOff) pose.stopCamera();
      },
    };
  }
}
