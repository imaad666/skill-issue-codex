import { ModeId } from "../modes/Mode";
import { PoseIndex } from "./types";

export interface ModeTrackingProfile {
  label: string;
  joints: ReadonlySet<number>;
}

const UPPER_BODY = new Set([
  PoseIndex.LEFT_SHOULDER,
  PoseIndex.RIGHT_SHOULDER,
  PoseIndex.LEFT_ELBOW,
  PoseIndex.RIGHT_ELBOW,
  PoseIndex.LEFT_WRIST,
  PoseIndex.RIGHT_WRIST,
  PoseIndex.LEFT_HIP,
  PoseIndex.RIGHT_HIP,
]);

const FULL_BODY = new Set([
  ...UPPER_BODY,
  PoseIndex.LEFT_KNEE,
  PoseIndex.RIGHT_KNEE,
  PoseIndex.LEFT_ANKLE,
  PoseIndex.RIGHT_ANKLE,
]);

const LOWER_BODY = new Set([
  PoseIndex.LEFT_SHOULDER,
  PoseIndex.RIGHT_SHOULDER,
  PoseIndex.LEFT_HIP,
  PoseIndex.RIGHT_HIP,
  PoseIndex.LEFT_KNEE,
  PoseIndex.RIGHT_KNEE,
  PoseIndex.LEFT_ANKLE,
  PoseIndex.RIGHT_ANKLE,
]);

export class TrackingProfile {
  private static readonly PROFILES: Record<ModeId, ModeTrackingProfile> = {
    boxing: { label: "UPPER BODY", joints: UPPER_BODY },
    reps: { label: "FULL BODY", joints: FULL_BODY },
    mirror: { label: "FULL BODY", joints: FULL_BODY },
    rhythm: { label: "UPPER BODY", joints: UPPER_BODY },
    saber: { label: "UPPER BODY", joints: UPPER_BODY },
    platformer: { label: "LEGS + TORSO", joints: LOWER_BODY },
    runner: { label: "FULL BODY", joints: FULL_BODY },
    spells: { label: "UPPER BODY", joints: UPPER_BODY },
    freeze: { label: "FULL BODY", joints: FULL_BODY },
    pose: { label: "FULL BODY", joints: FULL_BODY },
    keys: { label: "FULL BODY", joints: FULL_BODY },
  };

  static forMode(modeId: ModeId): ModeTrackingProfile {
    return TrackingProfile.PROFILES[modeId];
  }
}
