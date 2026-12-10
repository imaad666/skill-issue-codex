import { ModeId } from "../modes/Mode";
import { Landmark, PoseIndex } from "./types";
import type { CropWindow } from "./SplitConfig";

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
  private static readonly TORSO = [
    PoseIndex.LEFT_SHOULDER, PoseIndex.RIGHT_SHOULDER, PoseIndex.LEFT_HIP, PoseIndex.RIGHT_HIP,
  ];
  private static readonly PROFILES: Record<ModeId, ModeTrackingProfile> = {
    boxing: { label: "UPPER BODY", joints: UPPER_BODY },
    reps: { label: "FULL BODY", joints: FULL_BODY },
    "just-dance": { label: "FULL BODY", joints: FULL_BODY },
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

  static needsFeet(modeId: ModeId): boolean {
    return this.forMode(modeId).joints.has(PoseIndex.LEFT_ANKLE);
  }

  static fitsFrame(modeId: ModeId, landmarks: Landmark[], crop: CropWindow, setup: boolean): boolean {
    const inFrame = (id: number) => {
      const point = landmarks[id];
      return !!point && (point.visibility ?? 0) >= .55 &&
        point.x >= crop.x0 && point.x <= crop.x1 && point.y >= 0 && point.y <= 1;
    };
    return this.TORSO.every(inFrame) &&
      (!setup || !this.needsFeet(modeId) ||
        (inFrame(PoseIndex.LEFT_ANKLE) && inFrame(PoseIndex.RIGHT_ANKLE)));
  }
}
