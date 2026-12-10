import { PoseEvent } from "../pose/EventLayer";
import { PlayerFeatures } from "../pose/Features";
import { FramePoses, Landmark, PlayerId } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

export type ExerciseId = "squat" | "jumping_jack" | "high_knees" | "air_punch" | "lunge";

export class ExerciseMenu {
  static readonly ALL: Array<{ id: ExerciseId; label: string }> = [
    { id: "squat", label: "Squats" },
    { id: "jumping_jack", label: "Jumping Jacks" },
    { id: "high_knees", label: "High Knees" },
    { id: "air_punch", label: "Air Punches" },
    { id: "lunge", label: "Lunges" },
  ];
}

/** Squat rep-detection constants and landmark helpers. */
export class SquatParams {
  static readonly LANDMARKS = {
    LEFT_HIP: 23,
    RIGHT_HIP: 24,
    LEFT_KNEE: 25,
    RIGHT_KNEE: 26,
    LEFT_ANKLE: 27,
    RIGHT_ANKLE: 28,
    LEFT_TOE: 31,
    LEFT_HEEL: 29,
    RIGHT_TOE: 32,
    RIGHT_HEEL: 30,
    LEFT_SHOULDER: 11,
    RIGHT_SHOULDER: 12,
  } as const;

  static readonly REP_PARAMS = {
    HIP_TO_KNEE_CLOSE_THRESHOLD: 0.2,
    HIP_UP_THRESHOLD: 0.08,
    HIP_RETURN_THRESHOLD: 0.12,
    KNEE_ALIGNMENT_THRESHOLD: 0.05,
    STANDING_THRESHOLD: 0.7,
    KNEE_ANGLE_MIN: 60,
    KNEE_ANGLE_MAX: 180,
    HIP_DEPTH_REQUIRED: true,
  } as const;

  static areAllLandmarksVisible(landmarks: Landmark[]): { isValid: boolean; missingLandmarks?: string[] } {
    const requiredIndices = [
      SquatParams.LANDMARKS.LEFT_HIP,
      SquatParams.LANDMARKS.RIGHT_HIP,
      SquatParams.LANDMARKS.LEFT_KNEE,
      SquatParams.LANDMARKS.RIGHT_KNEE,
      SquatParams.LANDMARKS.LEFT_SHOULDER,
      SquatParams.LANDMARKS.RIGHT_SHOULDER,
    ];
    const landmarkNames: Record<number, string> = {
      [SquatParams.LANDMARKS.LEFT_HIP]: "Left Hip",
      [SquatParams.LANDMARKS.RIGHT_HIP]: "Right Hip",
      [SquatParams.LANDMARKS.LEFT_KNEE]: "Left Knee",
      [SquatParams.LANDMARKS.RIGHT_KNEE]: "Right Knee",
      [SquatParams.LANDMARKS.LEFT_SHOULDER]: "Left Shoulder",
      [SquatParams.LANDMARKS.RIGHT_SHOULDER]: "Right Shoulder",
    };
    const missing: string[] = [];
    for (const index of requiredIndices) {
      const landmark = landmarks[index];
      if (
        !landmark ||
        landmark.x < 0 ||
        landmark.x > 1 ||
        landmark.y < 0 ||
        landmark.y > 1 ||
        Number.isNaN(landmark.x) ||
        Number.isNaN(landmark.y)
      ) {
        missing.push(landmarkNames[index]!);
      }
    }
    if (missing.length > 0) return { isValid: false, missingLandmarks: missing };
    return { isValid: true };
  }

  static checkFrontView(landmarks: Landmark[]): { isValid: boolean; error?: string } {
    const visibility = SquatParams.areAllLandmarksVisible(landmarks);
    if (!visibility.isValid) {
      return { isValid: false, error: `Missing landmarks: ${visibility.missingLandmarks?.join(", ")}` };
    }
    const shoulderXDiff = Math.abs(
      landmarks[SquatParams.LANDMARKS.LEFT_SHOULDER]!.x - landmarks[SquatParams.LANDMARKS.RIGHT_SHOULDER]!.x,
    );
    const hipXDiff = Math.abs(
      landmarks[SquatParams.LANDMARKS.LEFT_HIP]!.x - landmarks[SquatParams.LANDMARKS.RIGHT_HIP]!.x,
    );
    const kneeXDiff = Math.abs(
      landmarks[SquatParams.LANDMARKS.LEFT_KNEE]!.x - landmarks[SquatParams.LANDMARKS.RIGHT_KNEE]!.x,
    );
    const shoulderXThreshold = 0.25;
    const hipXThreshold = 0.25;
    const kneeXThreshold = 0.25;
    let symmetryCount = 0;
    if (shoulderXDiff < shoulderXThreshold) symmetryCount++;
    if (hipXDiff < hipXThreshold) symmetryCount++;
    if (kneeXDiff < kneeXThreshold) symmetryCount++;
    if (symmetryCount >= 2) return { isValid: true };
    const errors: string[] = [];
    if (shoulderXDiff >= shoulderXThreshold) errors.push("shoulders not aligned");
    if (hipXDiff >= hipXThreshold) errors.push("hips not aligned");
    if (kneeXDiff >= kneeXThreshold) errors.push("knees not aligned");
    return { isValid: false, error: `Face the camera - body not symmetric (${errors.join(", ")})` };
  }

  static calculateKneeAngle(landmarks: Landmark[]): number | null {
    const visibility = SquatParams.areAllLandmarksVisible(landmarks);
    if (!visibility.isValid) return null;
    try {
      const leftAngle = SquatParams.angleAt(
        landmarks[SquatParams.LANDMARKS.LEFT_HIP]!,
        landmarks[SquatParams.LANDMARKS.LEFT_KNEE]!,
        landmarks[SquatParams.LANDMARKS.LEFT_ANKLE]!,
      );
      const rightAngle = SquatParams.angleAt(
        landmarks[SquatParams.LANDMARKS.RIGHT_HIP]!,
        landmarks[SquatParams.LANDMARKS.RIGHT_KNEE]!,
        landmarks[SquatParams.LANDMARKS.RIGHT_ANKLE]!,
      );
      return (leftAngle + rightAngle) / 2;
    } catch {
      return null;
    }
  }

  static getHipYPosition(landmarks: Landmark[]): number | null {
    const visibility = SquatParams.areAllLandmarksVisible(landmarks);
    if (!visibility.isValid) return null;
    const leftHipY = landmarks[SquatParams.LANDMARKS.LEFT_HIP]!.y;
    const rightHipY = landmarks[SquatParams.LANDMARKS.RIGHT_HIP]!.y;
    return (leftHipY + rightHipY) / 2;
  }

  static getKneeYPosition(landmarks: Landmark[]): number | null {
    const visibility = SquatParams.areAllLandmarksVisible(landmarks);
    if (!visibility.isValid) return null;
    const leftKneeY = landmarks[SquatParams.LANDMARKS.LEFT_KNEE]!.y;
    const rightKneeY = landmarks[SquatParams.LANDMARKS.RIGHT_KNEE]!.y;
    return (leftKneeY + rightKneeY) / 2;
  }

  static isHipCloseToKnees(landmarks: Landmark[]): { isClose: boolean; distance?: number } {
    const hipY = SquatParams.getHipYPosition(landmarks);
    const kneeY = SquatParams.getKneeYPosition(landmarks);
    if (hipY === null || kneeY === null) return { isClose: false };
    const distance = Math.abs(hipY - kneeY);
    const closeThreshold = SquatParams.REP_PARAMS.HIP_TO_KNEE_CLOSE_THRESHOLD;
    return { isClose: distance < closeThreshold, distance };
  }

  static checkStandingForm(landmarks: Landmark[]): { isValid: boolean; error?: string } {
    const visibility = SquatParams.areAllLandmarksVisible(landmarks);
    if (!visibility.isValid) {
      return { isValid: false, error: `Missing landmarks: ${visibility.missingLandmarks?.join(", ")}` };
    }
    const hipY = SquatParams.getHipYPosition(landmarks);
    if (hipY === null) return { isValid: false, error: "Cannot determine hip position" };
    const standingThreshold = SquatParams.REP_PARAMS.STANDING_THRESHOLD;
    const isValid = hipY < standingThreshold;
    if (!isValid) return { isValid: false, error: "Stand up straight to start" };
    return { isValid: true };
  }

  static checkKneeAlignment(landmarks: Landmark[]): { isValid: boolean; error?: string } {
    const leftKneeAnkleDiff = Math.abs(
      landmarks[SquatParams.LANDMARKS.LEFT_KNEE]!.x - landmarks[SquatParams.LANDMARKS.LEFT_ANKLE]!.x,
    );
    const rightKneeAnkleDiff = Math.abs(
      landmarks[SquatParams.LANDMARKS.RIGHT_KNEE]!.x - landmarks[SquatParams.LANDMARKS.RIGHT_ANKLE]!.x,
    );
    const threshold = SquatParams.REP_PARAMS.KNEE_ALIGNMENT_THRESHOLD;
    const leftValid = leftKneeAnkleDiff < threshold;
    const rightValid = rightKneeAnkleDiff < threshold;
    if (!leftValid || !rightValid) {
      return { isValid: false, error: "Knees collapsing inward - keep knees aligned with toes" };
    }
    return { isValid: true };
  }

  static validateSquatForm(
    landmarks: Landmark[],
    kneeAngle?: number | null,
  ): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];
    const visibility = SquatParams.areAllLandmarksVisible(landmarks);
    if (!visibility.isValid) {
      return { isValid: false, errors: [`Missing landmarks: ${visibility.missingLandmarks?.join(", ")}`] };
    }
    const frontView = SquatParams.checkFrontView(landmarks);
    if (!frontView.isValid) errors.push(frontView.error || "Not facing camera");
    const standingForm = SquatParams.checkStandingForm(landmarks);
    if (!standingForm.isValid && kneeAngle !== null && kneeAngle !== undefined) {
      if (kneeAngle > 150) errors.push(standingForm.error || "Not in standing position");
    }
    const kneeAlignment = SquatParams.checkKneeAlignment(landmarks);
    if (!kneeAlignment.isValid) errors.push(kneeAlignment.error || "Knee alignment incorrect");
    return { isValid: errors.length === 0, errors };
  }

  static angleAt(point1: Landmark, point2: Landmark, point3: Landmark): number {
    const radians =
      Math.atan2(point3.y - point2.y, point3.x - point2.x) -
      Math.atan2(point1.y - point2.y, point1.x - point2.x);
    let angle = Math.abs((radians * 180.0) / Math.PI);
    if (angle > 180.0) angle = 360 - angle;
    return angle;
  }
}

interface SquatRepState {
  startingHipY?: number;
  lastHipY?: number;
  bottomHipY?: number;
  isDown: boolean;
  lastAngle?: number;
}

/** Hip-to-knee squat rep finite-state machine. */
export class SquatDetector {
  private static readonly STABILITY_HISTORY_SIZE = 5;
  private static readonly MAX_HIP_MOVEMENT_PER_FRAME = 0.05;
  private static readonly MIN_REP_INTERVAL_MS = 1000;
  private static readonly MIN_BOTTOM_TIME_MS = 200;

  private readonly repState: SquatRepState = { isDown: false };
  private hipPositionHistory: number[] = [];
  private lastRepTime = 0;
  private bottomReachedTime = 0;

  reset(): void {
    this.repState.startingHipY = undefined;
    this.repState.lastHipY = undefined;
    this.repState.bottomHipY = undefined;
    this.repState.isDown = false;
    this.hipPositionHistory = [];
    this.lastRepTime = 0;
    this.bottomReachedTime = 0;
  }

  consume(landmarks: Landmark[], nowMs: number): boolean {
    if (!SquatDetector.hasValidLandmarks(landmarks)) {
      this.reset();
      return false;
    }
    if (SquatDetector.isPersonTooClose(landmarks)) {
      this.reset();
      return false;
    }

    const currentHipY = SquatParams.getHipYPosition(landmarks);
    if (currentHipY === null) {
      this.reset();
      return false;
    }

    this.hipPositionHistory.push(currentHipY);
    if (this.hipPositionHistory.length > SquatDetector.STABILITY_HISTORY_SIZE) {
      this.hipPositionHistory.shift();
    }
    if (this.hipPositionHistory.length >= 3) {
      const recentPositions = this.hipPositionHistory.slice(-3);
      const maxMovement = Math.max(
        ...recentPositions.slice(1).map((pos, i) => Math.abs(pos - recentPositions[i]!)),
      );
      if (maxMovement > SquatDetector.MAX_HIP_MOVEMENT_PER_FRAME) {
        this.repState.lastHipY = currentHipY;
        return false;
      }
    }

    if (this.repState.startingHipY === undefined) {
      const standingForm = SquatParams.checkStandingForm(landmarks);
      if (standingForm.isValid) {
        this.repState.startingHipY = currentHipY;
        this.repState.lastHipY = currentHipY;
        this.repState.bottomHipY = undefined;
        this.hipPositionHistory = [currentHipY];
      } else {
        return false;
      }
    }

    const kneeAngle = SquatParams.calculateKneeAngle(landmarks);
    const formValidation = SquatParams.validateSquatForm(landmarks, kneeAngle);
    if (!formValidation.isValid) {
      this.repState.lastHipY = currentHipY;
      if (kneeAngle !== null) this.repState.lastAngle = kneeAngle;
      return false;
    }

    const hipKneeCheck = SquatParams.isHipCloseToKnees(landmarks);
    const hipUpThreshold = SquatParams.REP_PARAMS.HIP_UP_THRESHOLD;
    const hipReturnThreshold = SquatParams.REP_PARAMS.HIP_RETURN_THRESHOLD;
    const hipMovementFromStart = currentHipY - (this.repState.startingHipY ?? currentHipY);
    let repCompleted = false;

    if (!this.repState.isDown) {
      const isGoingDown = this.repState.lastHipY !== undefined && currentHipY > this.repState.lastHipY;
      if (hipKneeCheck.isClose && isGoingDown) {
        this.repState.isDown = true;
        this.repState.bottomHipY = currentHipY;
        this.bottomReachedTime = nowMs;
      }
    } else {
      if (!SquatDetector.isFaceCompletelyVisible(landmarks)) {
        this.repState.lastHipY = currentHipY;
        return false;
      }
      if (this.repState.bottomHipY === undefined || currentHipY > this.repState.bottomHipY) {
        this.repState.bottomHipY = currentHipY;
        this.bottomReachedTime = nowMs;
      }
      if (this.repState.bottomHipY !== undefined) {
        const timeAtBottom = nowMs - this.bottomReachedTime;
        const movementFromBottom = currentHipY - this.repState.bottomHipY;
        const isActuallyMovingUp = movementFromBottom < -hipUpThreshold;
        const isNotStillGoingDown =
          this.repState.lastHipY === undefined || currentHipY <= this.repState.lastHipY;
        if (
          timeAtBottom >= SquatDetector.MIN_BOTTOM_TIME_MS &&
          isActuallyMovingUp &&
          isNotStillGoingDown
        ) {
          if (Math.abs(hipMovementFromStart) < hipReturnThreshold) {
            const timeSinceLastRep = nowMs - this.lastRepTime;
            if (this.repState.isDown && timeSinceLastRep >= SquatDetector.MIN_REP_INTERVAL_MS) {
              this.repState.isDown = false;
              this.lastRepTime = nowMs;
              this.repState.startingHipY = currentHipY;
              this.repState.bottomHipY = undefined;
              this.bottomReachedTime = 0;
              this.hipPositionHistory = [currentHipY];
              repCompleted = true;
            }
          }
        }
      }
    }

    this.repState.lastHipY = currentHipY;
    if (kneeAngle !== null) this.repState.lastAngle = kneeAngle;
    return repCompleted;
  }

  private static hasValidLandmarks(landmarks: Landmark[]): boolean {
    if (!landmarks?.length) return false;
    const criticalLandmarks = [11, 12, 23, 24];
    let validCount = 0;
    for (const index of criticalLandmarks) {
      const landmark = landmarks[index];
      if (
        landmark &&
        landmark.x >= 0 &&
        landmark.x <= 1 &&
        landmark.y >= 0 &&
        landmark.y <= 1 &&
        !Number.isNaN(landmark.x) &&
        !Number.isNaN(landmark.y)
      ) {
        validCount++;
      }
    }
    return validCount >= 3;
  }

  private static isPersonTooClose(landmarks: Landmark[]): boolean {
    const leftShoulder = landmarks[11];
    const rightShoulder = landmarks[12];
    const leftHip = landmarks[23];
    const rightHip = landmarks[24];
    if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return false;
    const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);
    const bodyHeight = Math.abs((leftShoulder.y + rightShoulder.y) / 2 - (leftHip.y + rightHip.y) / 2);
    return shoulderWidth > 0.8 || bodyHeight > 0.6;
  }

  private static isFaceCompletelyVisible(landmarks: Landmark[]): boolean {
    const faceLandmarks = [0, 2, 5, 7, 8];
    let visibleCount = 0;
    for (const index of faceLandmarks) {
      const landmark = landmarks[index];
      if (
        landmark &&
        landmark.x >= 0 &&
        landmark.x <= 1 &&
        landmark.y >= 0 &&
        landmark.y <= 1 &&
        !Number.isNaN(landmark.x) &&
        !Number.isNaN(landmark.y)
      ) {
        visibleCount++;
      }
    }
    return visibleCount === faceLandmarks.length;
  }
}

/** Push-up style elbow-angle rep thresholds. */
export class PushUpParams {
  static readonly LANDMARKS = {
    LEFT_SHOULDER: 11,
    LEFT_ELBOW: 13,
    LEFT_WRIST: 15,
    RIGHT_SHOULDER: 12,
    RIGHT_ELBOW: 14,
    RIGHT_WRIST: 16,
  } as const;

  static readonly REP_PARAMS = {
    TOP_ANGLE_MIN: 160,
    TOP_ANGLE_MAX: 180,
    BOTTOM_ANGLE_MAX: 100,
    BOTTOM_ANGLE_MIN: 0,
  } as const;

  static calculateElbowAngle(landmarks: Landmark[]): number | null {
    const required = [
      PushUpParams.LANDMARKS.LEFT_SHOULDER,
      PushUpParams.LANDMARKS.RIGHT_SHOULDER,
      PushUpParams.LANDMARKS.LEFT_ELBOW,
      PushUpParams.LANDMARKS.RIGHT_ELBOW,
      PushUpParams.LANDMARKS.LEFT_WRIST,
      PushUpParams.LANDMARKS.RIGHT_WRIST,
    ];
    for (const i of required) {
      const l = landmarks[i];
      if (!l || l.x < 0 || l.x > 1 || l.y < 0 || l.y > 1) return null;
    }
    const left = SquatParams.angleAt(
      landmarks[PushUpParams.LANDMARKS.LEFT_SHOULDER]!,
      landmarks[PushUpParams.LANDMARKS.LEFT_ELBOW]!,
      landmarks[PushUpParams.LANDMARKS.LEFT_WRIST]!,
    );
    const right = SquatParams.angleAt(
      landmarks[PushUpParams.LANDMARKS.RIGHT_SHOULDER]!,
      landmarks[PushUpParams.LANDMARKS.RIGHT_ELBOW]!,
      landmarks[PushUpParams.LANDMARKS.RIGHT_WRIST]!,
    );
    return (left + right) / 2;
  }
}

/** Elbow-angle down/up rep cycle for punch-style reps. */
export class PushUpDetector {
  private isDown = false;

  reset(): void {
    this.isDown = false;
  }

  consume(landmarks: Landmark[]): boolean {
    const elbowAngle = PushUpParams.calculateElbowAngle(landmarks);
    if (elbowAngle === null) {
      this.reset();
      return false;
    }
    const bottomAngle = PushUpParams.REP_PARAMS.BOTTOM_ANGLE_MAX;
    const topAngle = PushUpParams.REP_PARAMS.TOP_ANGLE_MIN;
    let rep = false;
    if (!this.isDown && elbowAngle < bottomAngle) {
      this.isDown = true;
    } else if (this.isDown && elbowAngle > topAngle) {
      this.isDown = false;
      rep = true;
    }
    return rep;
  }
}

/**
 * Head-to-head rep race. Loser picks the next exercise — and that pick
 * becomes their own handicap (half range) next round.
 */
export class RepRival implements Mode {
  readonly id = "reps" as const;
  readonly name = "Reps";
  readonly blurb = "Rep race. Loser picks the next move — and wears it as a handicap.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private exercise: ExerciseId = "squat";
  private targetReps = 10;
  private reps: Record<PlayerId, number> = { p1: 0, p2: 0 };
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private awaitingPick: PlayerId | null = null;
  private pickOptions = ExerciseMenu.ALL;
  private message = "FIRST TO 10";
  private jackPhase: Record<PlayerId, "in" | "out"> = { p1: "in", p2: "in" };
  private squatDetectors: Record<PlayerId, SquatDetector> = { p1: new SquatDetector(), p2: new SquatDetector() };
  private pushDetectors: Record<PlayerId, PushUpDetector> = { p1: new PushUpDetector(), p2: new PushUpDetector() };

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.reps = { p1: 0, p2: 0 };
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
    this.awaitingPick = null;
    this.message = `GO — ${this.label()}`;
    this.jackPhase = { p1: "in", p2: "in" };
    this.squatDetectors = { p1: new SquatDetector(), p2: new SquatDetector() };
    this.pushDetectors = { p1: new PushUpDetector(), p2: new PushUpDetector() };
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  setExercise(id: ExerciseId): void {
    this.exercise = id;
    this.message = `NEXT UP: ${this.label()}`;
  }

  getAwaitingPick(): PlayerId | null {
    return this.awaitingPick;
  }

  getPickOptions(): typeof ExerciseMenu.ALL {
    return this.pickOptions;
  }

  chooseNext(exercise: ExerciseId): void {
    if (!this.awaitingPick) return;
    this.exercise = exercise;
    this.awaitingPick = null;
    this.reps = { p1: 0, p2: 0 };
    this.finished = false;
    this.result = null;
    this.message = `HANDICAP ROUND — ${this.label()}`;
    this.squatDetectors = { p1: new SquatDetector(), p2: new SquatDetector() };
    this.pushDetectors = { p1: new PushUpDetector(), p2: new PushUpDetector() };
  }

  private label(): string {
    return ExerciseMenu.ALL.find((e) => e.id === this.exercise)?.label ?? this.exercise;
  }

  private credit(player: PlayerId, why: string): void {
    if (this.finished) return;
    this.reps[player] += 1;
    this.notable.push(`${player} ${why}`);
    const need =
      this.rules.target === player
        ? Math.ceil(this.targetReps / Math.max(0.35, this.rules.repRangeScale))
        : this.targetReps;
    if (this.reps[player] >= need) {
      this.finish(player);
    }
  }

  private finish(winner: PlayerId): void {
    this.finished = true;
    const loser: PlayerId = winner === "p1" ? "p2" : "p1";
    this.awaitingPick = loser;
    this.message = `${loser.toUpperCase()} PICKS NEXT EXERCISE`;
    this.result = {
      winner,
      scores: { ...this.reps },
      notable: this.notable.slice(-6),
      sweat: Math.round(this.sweat),
    };
  }

  private landmarksFor(player: PlayerId, poses: FramePoses | null): Landmark[] | null {
    const pose = poses?.players.find((p) => p.player === player);
    return pose?.landmarks?.length ? pose.landmarks : null;
  }

  update(_dtMs: number, features: PlayerFeatures[], events: PoseEvent[], poses: FramePoses | null): void {
    if (this.finished) return;
    this.sweat += features.reduce((s, f) => s + f.energy, 0);
    const now = performance.now();

    if (this.exercise === "squat") {
      for (const f of features) {
        const lm = this.landmarksFor(f.player, poses);
        if (lm && this.squatDetectors[f.player].consume(lm, now)) {
          this.credit(f.player, "squat");
        }
      }
    }

    if (this.exercise === "air_punch") {
      for (const f of features) {
        const lm = this.landmarksFor(f.player, poses);
        if (lm && this.pushDetectors[f.player].consume(lm)) {
          this.credit(f.player, "air punch");
        }
      }
    }

    for (const e of events) {
      if (this.exercise === "air_punch" && e.type === "punch") {
        this.credit(e.player, "air punch");
      }
      if (this.exercise === "jumping_jack" && e.type === "jump") {
        this.credit(e.player, "jack");
      }
      if (this.exercise === "high_knees" && e.type === "jump") {
        this.credit(e.player, "high knee");
      }
      if (this.exercise === "lunge" && e.type === "squat_up") {
        this.credit(e.player, "lunge");
      }
    }

    for (const f of features) {
      if (this.exercise === "jumping_jack") {
        const open =
          Math.abs(f.leftWrist.x - f.rightWrist.x) > f.torsoLen * 1.2 &&
          f.leftWrist.y < 0.45 &&
          f.rightWrist.y < 0.45;
        if (open && this.jackPhase[f.player] === "in") {
          this.jackPhase[f.player] = "out";
        } else if (!open && this.jackPhase[f.player] === "out") {
          this.jackPhase[f.player] = "in";
          this.credit(f.player, "jack cycle");
        }
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 72);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(22);
    ctx.fillText(`REPS — ${this.label().toUpperCase()}`, 16, 30);
    ctx.font = CanvasFonts.hud(14);
    ctx.fillStyle = "#8a8a82";
    ctx.fillText(this.message, 16, 54);

    ctx.font = CanvasFonts.title(64);
    ctx.fillStyle = "#ff5a00";
    ctx.fillText(String(this.reps.p1), w * 0.2, h * 0.5);
    ctx.fillStyle = "#c8ff00";
    ctx.fillText(String(this.reps.p2), w * 0.7, h * 0.5);
    ctx.restore();
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return (
      this.result ?? {
        winner: "draw",
        scores: { ...this.reps },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return {
      exercise: this.label(),
      p1reps: this.reps.p1,
      p2reps: this.reps.p2,
      message: this.message,
    };
  }

  destroy(): void {}
}