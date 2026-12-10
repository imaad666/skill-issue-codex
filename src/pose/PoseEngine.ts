import {
  FilesetResolver,
  PoseLandmarker,
  type PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { DebugGate } from "./DebugGate";
import type { ModeId } from "../modes/Mode";
import { EventLayer, PoseEvent } from "./EventLayer";
import { FeatureExtractor, PlayerFeatures } from "./Features";
import { SplitConfig, SplitLayout } from "./SplitConfig";
import { SyntheticFeed } from "./SyntheticFeed";
import { TrackingProfile } from "./TrackingProfile";
import { FramePoses, Landmark, PlayerId, PoseIndex } from "./types";

export type PoseSourceMode = "camera" | "synthetic";

export interface PoseEngineSnapshot {
  poses: FramePoses | null;
  features: PlayerFeatures[];
  events: PoseEvent[];
  ready: boolean;
  error: string | null;
  source: PoseSourceMode;
  visible: Record<PlayerId, boolean>;
  framing: Record<PlayerId, "detected" | "missing" | "step-back">;
}

const DEFAULT_SPLIT: SplitConfig = { type: "hard", marginPct: 0.05 };

export class PoseEngine {
  private poseP1: PoseLandmarker | null = null;
  private poseP2: PoseLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private cropP1: HTMLCanvasElement | null = null;
  private cropP2: HTMLCanvasElement | null = null;
  private raf = 0;
  private lastVideoTime = -1;
  private portraitFocus: Partial<Record<PlayerId, { x: number; at: number }>> = {};
  private calibration = false;
  private cameraRequest = 0;
  private modelError: string | null = null;
  private modelSolo: boolean | null = null;
  private modelLoad = Promise.resolve();
  private solo = false;
  private readonly features = new FeatureExtractor();
  private readonly events = new EventLayer();
  private readonly synthetic = new SyntheticFeed();
  private source: PoseSourceMode = "camera";
  private split: SplitConfig = DEFAULT_SPLIT;
  private modeId: ModeId = "boxing";
  private snapshot: PoseEngineSnapshot = {
    poses: null,
    features: [],
    events: [],
    ready: false,
    error: null,
    source: "camera",
    visible: { p1: false, p2: false },
    framing: { p1: "missing", p2: "missing" },
  };
  private recentEvents: PoseEvent[] = [];
  private syntheticStyle: "fighter" | "squatter" | "mirroring" = "fighter";
  private running = false;

  getEventLayer(): EventLayer {
    return this.events;
  }

  getSnapshot(): PoseEngineSnapshot {
    return this.snapshot;
  }

  getRecentEvents(): PoseEvent[] {
    return this.recentEvents;
  }

  setSplit(split: SplitConfig, modeId: ModeId): void {
    this.split = split;
    this.modeId = modeId;
  }

  setSolo(solo: boolean): void {
    this.solo = solo;
  }

  setCalibration(enabled: boolean): void {
    this.calibration = enabled;
  }

  setSyntheticStyle(style: "fighter" | "squatter" | "mirroring"): void {
    this.syntheticStyle = style;
  }

  private async init(solo: boolean): Promise<void> {
    if (this.modelSolo === solo && this.poseP1) return;
    this.closeModels();
    this.modelError = null;
    try {
      const assets = `${import.meta.env.BASE_URL}models/`;
      const vision = await FilesetResolver.forVisionTasks(`${assets}wasm`);
      const createModels = async (delegate: "GPU" | "CPU") => {
        const poseOpts = {
          baseOptions: { modelAssetPath: `${assets}pose_landmarker_lite.task`, delegate },
          runningMode: "VIDEO" as const,
          numPoses: 1,
        };
        this.poseP1 = await PoseLandmarker.createFromOptions(vision, poseOpts);
        if (!solo) this.poseP2 = await PoseLandmarker.createFromOptions(vision, poseOpts);
      };
      try {
        await createModels("GPU");
      } catch {
        this.closeModels();
        await createModels("CPU");
      }

      this.cropP1 = document.createElement("canvas");
      this.cropP2 = solo ? null : document.createElement("canvas");
      this.modelSolo = solo;
      this.snapshot = { ...this.snapshot, ready: true, error: null };
    } catch (err) {
      this.closeModels();
      const message = err instanceof Error ? err.message : String(err);
      this.modelError = `Body tracking could not load. Reload the arcade to try again. (${message})`;
      this.snapshot = {
        ...this.snapshot,
        ready: false,
        error: this.modelError,
      };
    }
  }

  async startCamera(video: HTMLVideoElement): Promise<void> {
    this.stopCamera();
    const request = this.cameraRequest;
    const solo = this.solo;
    this.video = video;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires HTTPS or localhost in a supported browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (request !== this.cameraRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      video.srcObject = stream;
      await video.play();
      if (request !== this.cameraRequest) return;
      this.modelLoad = this.modelLoad.then(() => {
        if (request !== this.cameraRequest) return;
        return this.init(solo);
      });
      await this.modelLoad;
      if (request !== this.cameraRequest) return;
      if (this.modelError) {
        this.stopCamera(this.modelError);
        return;
      }
      this.source = "camera";
      this.synthetic.setEnabled(false);
      this.snapshot = { ...this.snapshot, source: "camera", error: this.modelError };
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (request !== this.cameraRequest) return;
        this.stopCamera();
        this.snapshot = { ...this.snapshot, error: "The camera disconnected. Reconnect it and try again." };
      });
    } catch (err) {
      if (request !== this.cameraRequest) return;
      this.stopCamera();
      const name = err instanceof Error ? err.name : "";
      const message = name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in your browser, then try again."
        : name === "NotFoundError" ? "No webcam found. Connect a webcam and try again."
        : name === "NotReadableError" ? "Camera unavailable. Close other apps using it, then try again."
        : err instanceof Error ? err.message : "Camera unavailable. Check your webcam and try again.";
      this.source = "camera";
      this.snapshot = {
        ...this.snapshot,
        source: "camera",
        error: message,
      };
    }
  }

  /** Only available when `?debug=1`. */
  useSynthetic(): void {
    if (!DebugGate.enabled()) {
      this.snapshot = {
        ...this.snapshot,
        error: "Synthetic feed requires ?debug=1",
      };
      return;
    }
    this.stopCamera();
    this.source = "synthetic";
    this.synthetic.setEnabled(true);
    this.snapshot = { ...this.snapshot, source: "synthetic", error: null };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      this.tick();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    this.stopCamera();
    this.closeModels();
  }

  private closeModels(): void {
    this.poseP1?.close();
    this.poseP2?.close();
    this.poseP1 = this.poseP2 = null;
    this.modelSolo = null;
  }

  stopCamera(error = this.modelError): void {
    this.cameraRequest++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.lastVideoTime = -1;
    this.source = "camera";
    this.synthetic.setEnabled(false);
    this.resetSession();
    this.snapshot = {
      ...this.snapshot, source: "camera", poses: null, events: [], features: [],
      error, visible: { p1: false, p2: false },
      framing: { p1: "missing", p2: "missing" },
    };
  }

  private tick(): void {
    const now = performance.now();
    let poses: FramePoses;
    let visible: Record<PlayerId, boolean> = { p1: false, p2: false };
    let framing: PoseEngineSnapshot["framing"] = { p1: "missing", p2: "missing" };

    const canCamera =
      this.source === "camera" &&
      this.poseP1 &&
      this.modelSolo === this.solo &&
      (this.solo || this.poseP2) &&
      this.video &&
      this.video.readyState >= 2;

    if (canCamera) {
      if (this.video!.currentTime === this.lastVideoTime) return;
      this.lastVideoTime = this.video!.currentTime;
      try {
        const framed = this.detectSplit(now);
        ({ poses, visible, framing } = framed);
      } catch {
        this.stopCamera();
        this.snapshot = { ...this.snapshot, error: "Tracking stopped. Reopen the camera to try again." };
        return;
      }
    } else if (this.source === "synthetic" && DebugGate.enabled()) {
      poses = this.synthetic.frame(this.syntheticStyle);
      if (this.solo) poses.players = poses.players.filter((p) => p.player === "p1");
      visible = { p1: true, p2: !this.solo };
      framing = { p1: "detected", p2: this.solo ? "missing" : "detected" };
    } else {
      poses = { timestampMs: now, players: [], source: "camera" };
    }

    const featureList: PlayerFeatures[] = [];
    const eventList: PoseEvent[] = [];
    const aspect = this.video?.videoHeight ? this.video.videoWidth / this.video.videoHeight : 16 / 9;
    for (const id of ["p1", "p2"] as const) {
      if (!visible[id]) {
        this.features.forget(id);
        this.events.forget(id);
      }
    }
    for (const player of poses.players) {
      if (!visible[player.player]) continue;
      const f = this.features.extract(player.player, player.landmarks, poses.timestampMs, aspect);
      featureList.push(f);
      eventList.push(...this.events.ingest(f, poses.timestampMs));
    }

    this.recentEvents = [...this.recentEvents, ...eventList].slice(-40);
    this.snapshot = {
      poses,
      features: featureList,
      events: eventList,
      ready: this.snapshot.ready,
      error: this.snapshot.error,
      source: this.source,
      visible,
      framing,
    };
  }

  private detectSplit(timestampMs: number): {
    poses: FramePoses;
    visible: Record<PlayerId, boolean>;
    framing: PoseEngineSnapshot["framing"];
  } {
    const video = this.video!;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const visible: Record<PlayerId, boolean> = { p1: false, p2: false };
    const framing: PoseEngineSnapshot["framing"] = { p1: "missing", p2: "missing" };
    const players: FramePoses["players"] = [];
    for (const player of this.solo ? ["p1"] as const : ["p1", "p2"] as const) {
      const win = this.solo ? SplitLayout.fullWindow() : SplitLayout.cameraWindow(player, this.split);
      const canvas = player === "p1" ? this.cropP1! : this.cropP2!;
      const landmarker = player === "p1" ? this.poseP1! : this.poseP2!;

      const sx = Math.round(win.x0 * vw);
      const sw = Math.max(1, Math.round(win.x1 * vw) - sx);
      const crop = { x0: sx / vw, x1: (sx + sw) / vw };
      if (canvas.width !== sw) canvas.width = sw;
      if (canvas.height !== vh) canvas.height = vh;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(video, sx, 0, sw, vh, 0, 0, sw, vh);

      const result = landmarker.detectForVideo(canvas, timestampMs);
      const lm = PoseEngine.firstPose(result);
      if (lm) {
        const remapped = lm.map(
          (p): Landmark => ({
            x: SplitLayout.remapX(p.x, crop),
            y: p.y,
            z: p.z * sw / vw,
            visibility: p.visibility,
          }),
        );
        const lh = remapped[PoseIndex.LEFT_HIP] ?? { x: 0.5, y: 0.5, z: 0 };
        const rh = remapped[PoseIndex.RIGHT_HIP] ?? { x: 0.5, y: 0.5, z: 0 };
        const hipX = (lh.x + rh.x) / 2;
        const half = SplitLayout.displayWindow(player, this.solo);
        const assigned = hipX > half.x0 && hipX < half.x1;
        if (assigned && TrackingProfile.fitsFrame(this.modeId, remapped, crop, false)) {
          const previous = this.portraitFocus[player];
          const elapsed = previous ? timestampMs - previous.at : Infinity;
          const x = previous && elapsed < 300
            ? previous.x + (hipX - previous.x) * (1 - Math.exp(-elapsed / 85))
            : hipX;
          this.portraitFocus[player] = { x, at: timestampMs };
        }
        const cameraCenterX = this.portraitFocus[player]?.x;
        const portrait = this.calibration ? SplitLayout.portraitWindow(player, vw, vh, this.solo, cameraCenterX) : crop;
        const framingWindow = { x0: Math.max(crop.x0, portrait.x0), x1: Math.min(crop.x1, portrait.x1) };
        visible[player] = assigned &&
          TrackingProfile.fitsFrame(this.modeId, remapped, framingWindow, this.calibration);
        framing[player] = visible[player] ? "detected" : "step-back";
        players.push({
          player,
          landmarks: remapped,
          hipX,
        });
      }

    }

    return {
      poses: {
        timestampMs, players, source: "camera",
        cameraCenters: { p1: this.portraitFocus.p1?.x, p2: this.portraitFocus.p2?.x },
      },
      visible,
      framing,
    };
  }

  private static firstPose(result: PoseLandmarkerResult): Array<{
    x: number;
    y: number;
    z: number;
    visibility?: number;
  }> | null {
    const raw = result.landmarks?.[0];
    return raw ?? null;
  }

  resetSession(): void {
    this.portraitFocus = {};
    this.features.reset();
    this.events.reset();
    this.recentEvents = [];
    this.snapshot = { ...this.snapshot, events: [], features: [] };
  }
}
