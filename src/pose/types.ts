export type PlayerId = "p1" | "p2";

export interface Vec2 {
  x: number;
  y: number;
}

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

/** MediaPipe pose landmark indices we care about. */
export class PoseIndex {
  static readonly NOSE = 0;
  static readonly LEFT_SHOULDER = 11;
  static readonly RIGHT_SHOULDER = 12;
  static readonly LEFT_ELBOW = 13;
  static readonly RIGHT_ELBOW = 14;
  static readonly LEFT_WRIST = 15;
  static readonly RIGHT_WRIST = 16;
  static readonly LEFT_HIP = 23;
  static readonly RIGHT_HIP = 24;
  static readonly LEFT_KNEE = 25;
  static readonly RIGHT_KNEE = 26;
  static readonly LEFT_ANKLE = 27;
  static readonly RIGHT_ANKLE = 28;
}

export interface PlayerPose {
  player: PlayerId;
  landmarks: Landmark[];
  hipX: number;
}

export interface FramePoses {
  timestampMs: number;
  players: PlayerPose[];
  source: "camera" | "synthetic" | "replay";
  cameraCenters?: Partial<Record<PlayerId, number>>;
}
