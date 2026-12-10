import {
  FilesetResolver,
  GestureRecognizer,
  PoseLandmarker,
  type GestureRecognizerResult,
  type PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { DebugGate } from "./DebugGate";
import { EventLayer, PoseEvent } from "./EventLayer";
import { FeatureExtractor, PlayerFeatures } from "./Features";
import { SplitConfig, SplitLayout } from "./SplitConfig";
import { SyntheticFeed } from "./SyntheticFeed";
import { FramePoses, Landmark, PlayerId, PoseIndex } from "./types";

export type PoseSourceMode = "camera" | "synthetic";

export interface PoseEngineSnapshot {
  poses: FramePoses | null;
  features: PlayerFeatures[];
  events: PoseEvent[];
  ready: boolean;
  error: string | null;
  source: PoseSourceMode;
  thumbsUp: Record<PlayerId, boolean>;
  visible: Record<PlayerId, boolean>;
}

const DEFAULT_SPLIT: SplitConfig = { type: "hard", marginPct: 0.05 };

export class PoseEngine {
  private poseP1: PoseLandmarker | null = null;
  private poseP2: PoseLandmarker | null = null;
  private gestureP1: GestureRecognizer | null = null;
  private gestureP2: GestureRecognizer | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private cropP1: HTMLCanvasElement | null = null;
  private cropP2: HTMLCanvasElement | null = null;
  private raf = 0;
  private lastTs = -1;
  private readonly features = new FeatureExtractor();
  private readonly events = new EventLayer();
  private readonly synthetic = new SyntheticFeed();
  private source: PoseSourceMode = "camera";
  private split: SplitConfig = DEFAULT_SPLIT;
  private snapshot: PoseEngineSnapshot = {
    poses: null,
    features: [],
    events: [],
    ready: false,
    error: null,
    source: "camera",
    thumbsUp: { p1: false, p2: false },
    visible: { p1: false, p2: false },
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

  setSplit(split: SplitConfig): void {
    this.split = split;
  }

  setSyntheticStyle(style: "fighter" | "squatter" | "mirroring"): void {
    this.syntheticStyle = style;
  }

  async init(): Promise<void> {
    try {
      const vision = await FilesetResolver.forVisionTasks("/models/wasm");
      const poseOpts = {
        baseOptions: {
          modelAssetPath: "/models/pose_landmarker_lite.task",
          delegate: "GPU" as const,
        },
        runningMode: "VIDEO" as const,
        numPoses: 1,
      };
      this.poseP1 = await PoseLandmarker.createFromOptions(vision, poseOpts);
      this.poseP2 = await PoseLandmarker.createFromOptions(vision, poseOpts);

      const gestureOpts = {
        baseOptions: {
          modelAssetPath: "/models/gesture_recognizer.task",
          delegate: "GPU" as const,
        },
        runningMode: "VIDEO" as const,
        numHands: 2,
      };
      this.gestureP1 = await GestureRecognizer.createFromOptions(vision, gestureOpts);
      this.gestureP2 = await GestureRecognizer.createFromOptions(vision, gestureOpts);

      this.cropP1 = document.createElement("canvas");
      this.cropP2 = document.createElement("canvas");
      this.snapshot = { ...this.snapshot, ready: true, error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.snapshot = {
        ...this.snapshot,
        ready: true,
        error: `Pose model unavailable (${message}).`,
      };
      if (DebugGate.enabled()) {
        this.source = "synthetic";
        this.synthetic.setEnabled(true);
        this.snapshot = { ...this.snapshot, source: "synthetic", error: `${message} Using synthetic (?debug=1).` };
      }
    }
  }

  async startCamera(video: HTMLVideoElement): Promise<void> {
    this.video = video;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("getUserMedia not available");
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      video.srcObject = this.stream;
      await video.play();
      this.source = "camera";
      this.synthetic.setEnabled(false);
      this.snapshot = { ...this.snapshot, source: "camera", error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.stopCameraTracks();
      if (DebugGate.enabled()) {
        this.source = "synthetic";
        this.synthetic.setEnabled(true);
        this.snapshot = {
          ...this.snapshot,
          source: "synthetic",
          error: `Camera denied (${message}). Synthetic poses active (?debug=1).`,
        };
        return;
      }
      this.source = "camera";
      this.snapshot = {
        ...this.snapshot,
        source: "camera",
        error: `Camera permission denied or unavailable: ${message}. Allow the webcam to play.`,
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
    this.stopCameraTracks();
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
    this.stopCameraTracks();
    this.poseP1?.close();
    this.poseP2?.close();
    this.gestureP1?.close();
    this.gestureP2?.close();
    this.poseP1 = this.poseP2 = null;
    this.gestureP1 = this.gestureP2 = null;
  }

  private stopCameraTracks(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }

  private tick(): void {
    const now = performance.now();
    let poses: FramePoses;
    let thumbsUp: Record<PlayerId, boolean> = { p1: false, p2: false };
    let visible: Record<PlayerId, boolean> = { p1: false, p2: false };

    const canCamera =
      this.source === "camera" &&
      this.poseP1 &&
      this.poseP2 &&
      this.video &&
      this.video.readyState >= 2;

    if (canCamera) {
      if (now === this.lastTs) return;
      this.lastTs = now;
      const framed = this.detectSplit(now);
      poses = framed.poses;
      thumbsUp = framed.thumbsUp;
      visible = framed.visible;
    } else if (this.source === "synthetic" && DebugGate.enabled()) {
      poses = this.synthetic.frame(this.syntheticStyle);
      visible = { p1: true, p2: true };
      thumbsUp = { p1: false, p2: false };
    } else {
      poses = { timestampMs: now, players: [], source: "camera" };
    }

    const featureList: PlayerFeatures[] = [];
    const eventList: PoseEvent[] = [];
    for (const player of poses.players) {
      const f = this.features.extract(player.player, player.landmarks, poses.timestampMs);
      featureList.push(f);
      eventList.push(...this.events.ingest(f, poses.timestampMs));
    }

    this.recentEvents = [...this.recentEvents, ...eventList].slice(-40);
    this.snapshot = {
      poses,
      features: featureList,
      events: eventList,
      ready: true,
      error: this.snapshot.error,
      source: this.source,
      thumbsUp,
      visible,
    };
  }

  private detectSplit(timestampMs: number): {
    poses: FramePoses;
    thumbsUp: Record<PlayerId, boolean>;
    visible: Record<PlayerId, boolean>;
  } {
    const video = this.video!;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const thumbsUp: Record<PlayerId, boolean> = { p1: false, p2: false };
    const visible: Record<PlayerId, boolean> = { p1: false, p2: false };
    const players: FramePoses["players"] = [];

    for (const player of ["p1", "p2"] as PlayerId[]) {
      const win = SplitLayout.windowFor(player, this.split);
      const canvas = player === "p1" ? this.cropP1! : this.cropP2!;
      const landmarker = player === "p1" ? this.poseP1! : this.poseP2!;
      const gesturer = player === "p1" ? this.gestureP1 : this.gestureP2;

      const sx = Math.floor(win.x0 * vw);
      const sw = Math.max(1, Math.floor((win.x1 - win.x0) * vw));
      canvas.width = sw;
      canvas.height = vh;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(video, sx, 0, sw, vh, 0, 0, sw, vh);

      const result = landmarker.detectForVideo(canvas, timestampMs);
      const lm = PoseEngine.firstPose(result);
      if (lm) {
        visible[player] = true;
        const remapped = lm.map(
          (p): Landmark => ({
            x: SplitLayout.remapX(p.x, win),
            y: p.y,
            z: p.z,
            visibility: p.visibility,
          }),
        );
        const lh = remapped[PoseIndex.LEFT_HIP] ?? { x: 0.5, y: 0.5, z: 0 };
        const rh = remapped[PoseIndex.RIGHT_HIP] ?? { x: 0.5, y: 0.5, z: 0 };
        players.push({
          player,
          landmarks: remapped,
          hipX: (lh.x + rh.x) / 2,
        });
      }

      if (gesturer) {
        try {
          const g = gesturer.recognizeForVideo(canvas, timestampMs);
          thumbsUp[player] = PoseEngine.hasThumbUp(g);
        } catch {
          // Gesture model can throw on empty frames; ignore.
        }
      }
    }

    return {
      poses: { timestampMs, players, source: "camera" },
      thumbsUp,
      visible,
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

  private static hasThumbUp(result: GestureRecognizerResult): boolean {
    const gestures = result.gestures ?? [];
    for (const hand of gestures) {
      for (const g of hand) {
        if (g.categoryName === "Thumb_Up" && (g.score ?? 0) > 0.5) return true;
      }
    }
    return false;
  }

  resetSession(): void {
    this.features.reset();
    this.events.reset();
    this.recentEvents = [];
  }
}
