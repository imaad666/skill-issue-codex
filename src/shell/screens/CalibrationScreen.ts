import { PLAYER_COLORS } from "../../brand";
import { ModeId } from "../../modes/Mode";
import { ModeRegistry } from "../../modes/registry";
import { DebugGate } from "../../pose/DebugGate";
import { PoseEngine } from "../../pose/PoseEngine";
import { ThumbLock } from "../../pose/ThumbLock";
import { AppState } from "../AppState";
import { PlayPanels } from "../PlayPanels";

const HOW_TO: Record<ModeId, string> = {
  boxing: "Punch from guard, cross your arms to block, and lean to dodge. Take the most rounds.",
  reps: "Follow the exercise demo and finish each full rep. The player with fewer reps picks the next exercise.",
  mirror: "Copy the ghost together. Hold the matching pose at the same time to earn team points.",
  rhythm: "Do the move shown on your lane as it crosses the hit line. Aim for Perfect to build your combo.",
  saber: "Swing your hands to attack and cross your arms to guard. Watch the blade and guard indicators.",
  platformer: "Run in place to advance. Jump blocks and crouch under bars. Both players need to survive.",
  runner: "P1: lean to switch lanes, jump obstacles. P2: lean to aim, then punch to place an obstacle.",
  spells: "Trace a V, circle, line, or zigzag with one hand, then pause to cast. A circle shields.",
  freeze: "Move naturally while the meters calibrate. When Freeze appears, hold still.",
  pose: "Copy each ghost and hold it steady. The match meters show how close you are.",
  keys: "Lean to steer, jump over obstacles, squat to duck, and punch to act. Watch the live key indicators.",
};

export class CalibrationScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { ready: (video: HTMLVideoElement) => void; back: () => void },
    pose: PoseEngine,
  ): { dispose: () => void } {
    const mode = ModeRegistry.create(state.modeId ?? "boxing");
    pose.setSplit(mode.split);
    pose.setGesturesEnabled(true);

    root.innerHTML = `
      <section class="screen screen--scene screen--calibration">
        <h2 class="panel__title">${mode.name}</h2>
        <div class="panel cal-setup">
          <section class="cal-guide" aria-label="How to play">
            <strong>HOW TO PLAY</strong>
            <p>${HOW_TO[mode.id]}</p>
          </section>
          <p>Stand back until your whole body fits. P1 takes the left screen, P2 the right. Hold a thumbs-up to lock in.</p>
          <p id="cal-message" role="status">Enable your webcam and choose Allow in the browser prompt. Video stays on this device.</p>
          <div class="cta-row cal-actions">
            <button class="btn" data-act="camera" type="button">Enable camera</button>
            <button class="btn btn--ghost" data-act="back" type="button">Back</button>
            ${DebugGate.enabled() ? '<button class="btn" data-act="debug" type="button">Start debug feed</button>' : ""}
          </div>
          <video id="cal-cam" class="play-cam" playsinline muted aria-hidden="true"></video>
          <div class="cal-locks">
            <div><label for="lock-p1">P1 READY</label><progress id="lock-p1" max="1" value="0"></progress><span id="status-p1" role="status" class="sr-only"></span></div>
            <div><label for="lock-p2">P2 READY</label><progress id="lock-p2" max="1" value="0"></progress><span id="status-p2" role="status" class="sr-only"></span></div>
          </div>
          <div class="cal-stage">
            <div class="play-panel play-panel--p1"><canvas id="cal-p1" aria-label="Player 1 camera"></canvas></div>
            <div class="play-panel play-panel--p2"><canvas id="cal-p2" aria-label="Player 2 camera"></canvas></div>
            <div id="countdown" class="cal-countdown" role="status" aria-live="assertive" hidden></div>
          </div>
        </div>
      </section>
    `;

    const video = root.querySelector("#cal-cam") as HTMLVideoElement;
    const message = root.querySelector("#cal-message") as HTMLElement;
    const camera = root.querySelector('[data-act="camera"]') as HTMLButtonElement;
    const countdownEl = root.querySelector("#countdown") as HTMLElement;
    const players = (["p1", "p2"] as const).map((id) => ({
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
      message.textContent = error ?? "Camera on. Both players: hold a thumbs-up until your ready meter fills.";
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
      const bothVisible = live && snap.visible.p1 && snap.visible.p2;
      if (!bothVisible && deadline) {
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
        PlayPanels.paint(canvas, video, id, snap.poses, framing === "detected", name, "", null, PLAYER_COLORS[id], null, text);
      }
      if (bothVisible && locks.bothLocked && !deadline) deadline = t + 3000;
      countdownEl.hidden = !deadline;
      if (deadline) {
        if (t >= deadline && bothVisible) return proceed();
        const digit = String(Math.ceil((deadline - t) / 1000));
        if (countdownEl.textContent !== digit) countdownEl.textContent = digit;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
    root.querySelector('[data-act="debug"]')?.addEventListener("click", () => {
      if (!DebugGate.enabled()) return;
      pose.useSynthetic();
      proceed();
    });

    return {
      dispose: () => {
        disposed = true;
        cancelAnimationFrame(raf);
        pose.setGesturesEnabled(false);
        if (!handedOff) pose.stopCamera();
      },
    };
  }
}
