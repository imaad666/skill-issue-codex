import { BRAND } from "../../brand";
import { ModeRegistry } from "../../modes/registry";
import { PoseEngine } from "../../pose/PoseEngine";
import { ThumbLock } from "../../pose/ThumbLock";
import { AppState } from "../AppState";

export class CalibrationScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { ready: () => void; back: () => void },
    pose: PoseEngine,
  ): { dispose: () => void } {
    const mode = state.modeId ? ModeRegistry.create(state.modeId) : null;
    const p2Required = state.profiles.p2.name.trim().length > 0 && state.profiles.p2.selfie !== null;
    if (mode) pose.setSplit(mode.split);

    root.innerHTML = `
      <section class="screen screen--scene screen--calibration">
        <h2 class="panel__title">CALIBRATION</h2>
        <div class="panel">
          <p>Stand 2–3m back. Full body in frame. P1 left half, P2 right half.</p>
          <div class="cal-stage" style="position:relative;aspect-ratio:16/9;background:#111;border:2px solid #333;margin:12px 0">
            <video id="cal-cam" playsinline muted style="width:100%;height:100%;object-fit:cover;transform:scaleX(-1)"></video>
            <canvas id="cal-overlay" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>
            <div id="cal-error" style="display:none;position:absolute;inset:0;background:rgba(0,0,0,.85);color:#f66;padding:24px;font:14px monospace"></div>
          </div>
          <div class="split-hint profile-locks">
            <span class="profile-lock"><img class="profile-avatar profile-avatar--small" data-avatar="p1" alt="" /><span id="lock-p1"></span></span>
            <span class="profile-lock"><img class="profile-avatar profile-avatar--small" data-avatar="p2" alt="" /><span id="lock-p2"></span></span>
          </div>
          <p style="color:var(--brand-muted)">${p2Required ? 'Both players: hold a <strong>thumbs up</strong> until the lock fills. Then a countdown starts.' : 'Player 1: hold a <strong>thumbs up</strong> to start. Player 2 is optional while testing.'}</p>
          <p class="privacy-note">${BRAND}: video stays on this device.</p>
          <div class="cta-row" style="justify-content:flex-start;margin-top:16px">
            <button class="btn btn--ghost" data-act="back" type="button">Back</button>
            <button class="btn" data-act="skip" type="button" style="display:none">Skip (debug)</button>
          </div>
          <div id="countdown" style="display:none;font:700 48px monospace;text-align:center;margin-top:12px"></div>
        </div>
      </section>
    `;

    const video = root.querySelector("#cal-cam") as HTMLVideoElement;
    const overlay = root.querySelector("#cal-overlay") as HTMLCanvasElement;
    const errEl = root.querySelector("#cal-error") as HTMLElement;
    const lockP1 = root.querySelector("#lock-p1") as HTMLElement;
    const lockP2 = root.querySelector("#lock-p2") as HTMLElement;
    const avatarP1 = root.querySelector<HTMLImageElement>('[data-avatar="p1"]');
    const avatarP2 = root.querySelector<HTMLImageElement>('[data-avatar="p2"]');
    const countdownEl = root.querySelector("#countdown") as HTMLElement;
    const skipBtn = root.querySelector('[data-act="skip"]') as HTMLButtonElement;

    const thumb = new ThumbLock();
    let raf = 0;
    let last = performance.now();
    let starting = false;
    let disposed = false;
    const p1Name = state.profiles.p1.name || "P1";
    const p2Name = state.profiles.p2.name || "P2";
    if (avatarP1 && state.profiles.p1.selfie) avatarP1.src = state.profiles.p1.selfie;
    if (avatarP2 && state.profiles.p2.selfie) avatarP2.src = state.profiles.p2.selfie;

    const params = new URLSearchParams(window.location.search);
    if (params.get("debug") === "1") skipBtn.style.display = "";

    void (async () => {
      await pose.startCamera(video);
      const snap = pose.getSnapshot();
      if (snap.error && snap.source === "camera" && !snap.poses?.players.length) {
        errEl.style.display = "block";
        errEl.textContent = snap.error;
      }
    })();

    const paintLocks = (p1: number, p2: number) => {
      lockP1.textContent = p1 >= 1 ? `${p1Name} LOCK ■` : `${p1Name} LOCK ${"▓".repeat(Math.round(p1 * 4)).padEnd(4, "░")}`;
      lockP2.textContent = p2Required
        ? p2 >= 1 ? `${p2Name} LOCK ■` : `${p2Name} LOCK ${"▓".repeat(Math.round(p2 * 4)).padEnd(4, "░")}`
        : "P2 OPTIONAL";
    };

    const drawOverlay = () => {
      const rect = overlay.getBoundingClientRect();
      overlay.width = Math.floor(rect.width * devicePixelRatio);
      overlay.height = Math.floor(rect.height * devicePixelRatio);
      const ctx = overlay.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      const snap = pose.getSnapshot();
      // Divider
      ctx.strokeStyle = "#888";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(overlay.width / 2, 0);
      ctx.lineTo(overlay.width / 2, overlay.height);
      ctx.stroke();
      // Visibility warnings
      ctx.font = `${14 * devicePixelRatio}px monospace`;
      if (!snap.visible.p1) {
        ctx.fillStyle = "#f66";
        ctx.fillText("Can't see you — step into LEFT half", 12 * devicePixelRatio, 28 * devicePixelRatio);
      }
      if (p2Required && !snap.visible.p2) {
        ctx.fillStyle = "#f66";
        ctx.fillText("Can't see you — step into RIGHT half", overlay.width / 2 + 12 * devicePixelRatio, 28 * devicePixelRatio);
      }
    };

    const startCountdown = () => {
      if (starting || disposed) return;
      starting = true;
      countdownEl.style.display = "block";
      let n = 3;
      countdownEl.textContent = String(n);
      const tick = () => {
        if (disposed) return;
        n -= 1;
        if (n <= 0) {
          handlers.ready();
          return;
        }
        countdownEl.textContent = String(n);
        window.setTimeout(tick, 700);
      };
      window.setTimeout(tick, 700);
    };

    const loop = (t: number) => {
      if (disposed) return;
      const dt = Math.min(50, t - last);
      last = t;
      const snap = pose.getSnapshot();
      const stateLock = thumb.update(snap.thumbsUp, dt);
      paintLocks(stateLock.p1, stateLock.p2);
      drawOverlay();
      if (stateLock.p1 >= 1 && (!p2Required || stateLock.p2 >= 1)) startCountdown();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
    skipBtn.addEventListener("click", () => handlers.ready());

    return {
      dispose: () => {
        disposed = true;
        cancelAnimationFrame(raf);
      },
    };
  }
}
