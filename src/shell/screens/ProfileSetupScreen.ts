import { PlayerId } from "../../pose/types";
import { AppState, PlayerProfile } from "../AppState";

export class ProfileSetupScreen {
  static render(
    root: HTMLElement,
    state: AppState,
    handlers: { continue: () => void; skip: () => void; back: () => void },
  ): { dispose: () => void } {
    root.innerHTML = `
      <section class="screen screen--profiles">
        <header class="profile-setup__header">
          <div>
            <p class="profile-setup__eyebrow">LOCAL ARCADE / TWO PLAYERS</p>
            <h2 class="panel__title">PLAYER SETUP</h2>
            <p class="profile-setup__intro">Set up Player 1 to continue. Player 2 is optional while testing.</p>
          </div>
          <span class="profile-setup__required">P1 REQUIRED / P2 OPTIONAL</span>
        </header>

        <div class="profile-setup__grid">
          <section class="profile-camera panel" aria-label="Selfie camera">
            <div class="profile-camera__top">
              <h3 class="profile-camera__title">LIVE CAMERA</h3>
              <span class="profile-camera__privacy">LOCAL ONLY</span>
            </div>
            <div class="profile-camera__frame">
              <video class="profile-camera__video" playsinline muted autoplay aria-label="Mirrored webcam preview"></video>
              <span class="profile-camera__crosshair" aria-hidden="true"></span>
            </div>
            <p class="profile-camera__status" role="status">Turn on the camera to take Player 1’s selfie. Player 2 is optional.</p>
            <button class="btn btn--ghost profile-camera__start" data-act="camera" type="button">ENABLE CAMERA</button>
          </section>

          <div class="profile-players" aria-label="Player profiles">
            ${ProfileSetupScreen.playerCard("p1", "PLAYER 1 / LEFT · REQUIRED", state.profiles.p1)}
            ${ProfileSetupScreen.playerCard("p2", "PLAYER 2 / RIGHT · OPTIONAL", state.profiles.p2)}
          </div>
        </div>

        <footer class="profile-setup__footer">
          <button class="btn btn--ghost" data-act="back" type="button">← BACK</button>
          <p class="privacy-note">Video and your selfie stay on this device for the local game.</p>
          <button class="btn btn--ghost" data-act="skip" type="button">SKIP PLAYER SETUP</button>
          <button class="btn" data-act="continue" type="button" disabled>CHOOSE A MODE →</button>
        </footer>
      </section>
    `;

    const video = root.querySelector<HTMLVideoElement>(".profile-camera__video");
    const cameraButton = root.querySelector<HTMLButtonElement>('[data-act="camera"]');
    const status = root.querySelector<HTMLElement>(".profile-camera__status");
    const continueButton = root.querySelector<HTMLButtonElement>('[data-act="continue"]');
    const streamState: { stream: MediaStream | null; disposed: boolean; cameraReady: boolean } = {
      stream: null,
      disposed: false,
      cameraReady: false,
    };

    const updateContinue = (): void => {
      if (continueButton) {
        continueButton.disabled = !ProfileSetupScreen.isComplete(state.profiles);
      }
      root.querySelectorAll<HTMLButtonElement>("[data-capture]").forEach((button) => {
        button.disabled = !streamState.cameraReady;
      });
    };

    root.querySelectorAll<HTMLInputElement>("[data-name]").forEach((input) => {
      input.addEventListener("input", () => {
        const player = input.dataset.name as PlayerId;
        state.profiles[player].name = input.value.trim();
        updateContinue();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-capture]").forEach((button) => {
      button.addEventListener("click", () => {
        const player = button.dataset.capture as PlayerId;
        ProfileSetupScreen.capture(video, player, state.profiles[player], root);
        updateContinue();
      });
    });

    const startCamera = async (): Promise<void> => {
      if (!video || !cameraButton || !status || cameraButton.disabled) return;
      cameraButton.disabled = true;
      cameraButton.textContent = "OPENING CAMERA…";
      status.textContent = "Waiting for camera permission…";
      streamState.stream?.getTracks().forEach((track) => track.stop());
      streamState.stream = null;

      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is unavailable in this browser.");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } },
          audio: false,
        });
        if (streamState.disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamState.stream = stream;
        video.srcObject = stream;
        await video.play();
        streamState.cameraReady = true;
        cameraButton.textContent = "CAMERA READY";
        status.textContent = "Stand in front of the camera, then take Player 1’s selfie. Player 2 is optional.";
      } catch (err) {
        const message = err instanceof Error ? err.message : "Camera could not be started.";
        streamState.stream?.getTracks().forEach((track) => track.stop());
        streamState.stream = null;
        streamState.cameraReady = false;
        video.srcObject = null;
        cameraButton.disabled = false;
        cameraButton.textContent = "TRY CAMERA AGAIN";
        status.textContent = `${message} Allow camera access and try again.`;
      }
      updateContinue();
    };

    cameraButton?.addEventListener("click", () => void startCamera());
    root.querySelector('[data-act="back"]')?.addEventListener("click", handlers.back);
    root.querySelector('[data-act="skip"]')?.addEventListener("click", handlers.skip);
    continueButton?.addEventListener("click", () => {
      if (ProfileSetupScreen.isComplete(state.profiles)) handlers.continue();
    });
    updateContinue();

    return {
      dispose: () => {
        streamState.disposed = true;
        streamState.stream?.getTracks().forEach((track) => track.stop());
        streamState.stream = null;
        streamState.cameraReady = false;
        if (video) video.srcObject = null;
      },
    };
  }

  private static playerCard(player: PlayerId, role: string, profile: PlayerProfile): string {
    const label = player.toUpperCase();
    const selfie = profile.selfie;
    return `
      <section class="player-profile player-profile--${player}">
        <header class="player-profile__header">
          <span class="player-profile__number">${label}</span>
          <span class="player-profile__role">${role}</span>
        </header>
        <div class="player-profile__body">
          <div class="profile-selfie">
            <img data-selfie="${player}" src="${selfie ?? ""}" alt="${label} selfie preview" ${selfie ? "" : "hidden"} />
            <span data-selfie-empty="${player}" ${selfie ? "hidden" : ""}>SELFIE<br />${player === "p1" ? "REQUIRED" : "OPTIONAL"}</span>
          </div>
          <div class="player-profile__fields">
            <label class="field">
              <span>Player name *</span>
              <input data-name="${player}" maxlength="18" placeholder="${player === "p1" ? "Enter name" : "Optional name"}" value="${ProfileSetupScreen.escapeHtml(profile.name)}" ${player === "p1" ? "required" : ""} autocomplete="off" />
            </label>
            <button class="btn btn--ghost player-profile__capture" data-capture="${player}" type="button" ${selfie ? "" : "disabled"}>
              ${selfie ? "RETAKE SELFIE" : "TAKE SELFIE"}
            </button>
          </div>
        </div>
      </section>
    `;
  }

  private static capture(
    video: HTMLVideoElement | null,
    player: PlayerId,
    profile: PlayerProfile,
    root: HTMLElement,
  ): void {
    if (!video || video.readyState < 2 || video.videoWidth === 0) return;
    const size = 256;
    const side = Math.min(video.videoWidth, video.videoHeight);
    const sx = (video.videoWidth - side) / 2;
    const sy = (video.videoHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);

    profile.selfie = canvas.toDataURL("image/jpeg", 0.82);
    const image = root.querySelector<HTMLImageElement>(`[data-selfie="${player}"]`);
    const empty = root.querySelector<HTMLElement>(`[data-selfie-empty="${player}"]`);
    const button = root.querySelector<HTMLButtonElement>(`[data-capture="${player}"]`);
    if (image) {
      image.src = profile.selfie;
      image.hidden = false;
    }
    if (empty) empty.hidden = true;
    if (button) button.textContent = "RETAKE SELFIE";
  }

  private static isComplete(profiles: Record<PlayerId, PlayerProfile>): boolean {
    const playerOne = profiles.p1;
    return playerOne.name.trim().length > 0 && playerOne.selfie !== null;
  }

  private static escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => {
      const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return entities[char] ?? char;
    });
  }
}
