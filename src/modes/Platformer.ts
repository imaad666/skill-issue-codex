import { PoseEvent } from "../pose/EventLayer";
import { FeatureExtractor, PlayerFeatures } from "../pose/Features";
import { FramePoses, Landmark, PlayerId, PoseIndex } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

export type ActionLabel = "crouch" | "mountain_climber" | "run" | "jump" | "unknown";

export interface AngleFrame {
  left_knee_angle?: number | null;
  right_knee_angle?: number | null;
  left_hip_angle?: number | null;
  right_hip_angle?: number | null;
  left_elbow_angle?: number | null;
  right_elbow_angle?: number | null;
  left_shoulder_angle?: number | null;
  right_shoulder_angle?: number | null;
  left_hip_y?: number | null;
  right_hip_y?: number | null;
  left_shoulder_y?: number | null;
  right_shoulder_y?: number | null;
}

/** Joint-angle sampling for action classification. */
export class JointAngles {
  private static coord(lm: Landmark[] | null, index: number): { x: number; y: number } | null {
    const l = lm?.[index];
    if (!l) return null;
    return { x: l.x, y: l.y };
  }

  static angle(a: { x: number; y: number } | null, b: { x: number; y: number } | null, c: { x: number; y: number } | null): number | null {
    if (!a || !b || !c) return null;
    return FeatureExtractor.angle(a, b, c);
  }

  static fromLandmarks(lm: Landmark[] | null, features: PlayerFeatures): AngleFrame {
    if (!lm) {
      return {
        left_knee_angle: features.leftKneeAngle,
        right_knee_angle: features.rightKneeAngle,
        left_elbow_angle: features.leftElbowAngle,
        right_elbow_angle: features.rightElbowAngle,
      };
    }
    const ls = JointAngles.coord(lm, PoseIndex.LEFT_SHOULDER);
    const rs = JointAngles.coord(lm, PoseIndex.RIGHT_SHOULDER);
    const lh = JointAngles.coord(lm, PoseIndex.LEFT_HIP);
    const rh = JointAngles.coord(lm, PoseIndex.RIGHT_HIP);
    const lk = JointAngles.coord(lm, PoseIndex.LEFT_KNEE);
    const rk = JointAngles.coord(lm, PoseIndex.RIGHT_KNEE);
    const la = JointAngles.coord(lm, PoseIndex.LEFT_ANKLE);
    const ra = JointAngles.coord(lm, PoseIndex.RIGHT_ANKLE);
    const le = JointAngles.coord(lm, PoseIndex.LEFT_ELBOW);
    const re = JointAngles.coord(lm, PoseIndex.RIGHT_ELBOW);
    const lw = JointAngles.coord(lm, PoseIndex.LEFT_WRIST);
    const rw = JointAngles.coord(lm, PoseIndex.RIGHT_WRIST);
    return {
      left_knee_angle: JointAngles.angle(lh, lk, la) ?? features.leftKneeAngle,
      right_knee_angle: JointAngles.angle(rh, rk, ra) ?? features.rightKneeAngle,
      left_hip_angle: JointAngles.angle(ls, lh, lk),
      right_hip_angle: JointAngles.angle(rs, rh, rk),
      left_elbow_angle: JointAngles.angle(ls, le, lw) ?? features.leftElbowAngle,
      right_elbow_angle: JointAngles.angle(rs, re, rw) ?? features.rightElbowAngle,
      left_shoulder_angle: JointAngles.angle(le, ls, lh),
      right_shoulder_angle: JointAngles.angle(re, rs, rh),
      left_hip_y: lh?.y ?? null,
      right_hip_y: rh?.y ?? null,
      left_shoulder_y: ls?.y ?? null,
      right_shoulder_y: rs?.y ?? null,
    };
  }
}

export class ActionClassifier {
  private angleHistory: AngleFrame[] = [];
  private prevAction: ActionLabel | null = null;
  private readonly maxHistory = 32;

  reset(): void {
    this.angleHistory = [];
    this.prevAction = null;
  }

  pushFrame(lm: Landmark[] | null, features: PlayerFeatures): void {
    const frame = JointAngles.fromLandmarks(lm, features);
    this.angleHistory.push(frame);
    if (this.angleHistory.length > this.maxHistory) {
      this.angleHistory.shift();
    }
  }

  classify(): ActionLabel {
    return ActionClassifier.classifyActionSimple(this.angleHistory, this.prevAction);
  }

  classifyAndRemember(): ActionLabel {
    const action = this.classify();
    this.prevAction = action;
    return action;
  }

  static classifyActionSimple(angleHistory: AngleFrame[], prevAction: ActionLabel | null = null): ActionLabel {
    if (!angleHistory.length) return "unknown";

    const currentFrame = angleHistory[angleHistory.length - 1]!;
    const left_knee = currentFrame.left_knee_angle;
    const right_knee = currentFrame.right_knee_angle;
    const left_hip = currentFrame.left_hip_angle;
    const right_hip = currentFrame.right_hip_angle;
    const left_elbow = currentFrame.left_elbow_angle;
    const right_elbow = currentFrame.right_elbow_angle;
    const left_shoulder = currentFrame.left_shoulder_angle;
    const right_shoulder = currentFrame.right_shoulder_angle;

    const knees_bent =
      left_knee != null && right_knee != null && left_knee < 120 && right_knee < 120;

    let in_mountain_climber_position = false;
    if (left_elbow != null && right_elbow != null && left_shoulder != null && right_shoulder != null) {
      const arms_straight = left_elbow > 150 && right_elbow > 150;
      const hunched_forward = left_shoulder < 120 && right_shoulder < 120;
      in_mountain_climber_position = arms_straight && hunched_forward;
    }

    const is_crouching = knees_bent && !in_mountain_climber_position;
    if (is_crouching) return "crouch";

    let action_buffer_active = false;
    if (prevAction != null && (prevAction === "crouch" || prevAction === "mountain_climber") && angleHistory.length >= 2) {
      for (let i = 0; i < Math.min(3, angleHistory.length); i++) {
        const frame = angleHistory[angleHistory.length - (i + 1)]!;
        const frame_left_knee = frame.left_knee_angle;
        const frame_right_knee = frame.right_knee_angle;
        const frame_left_elbow = frame.left_elbow_angle;
        const frame_right_elbow = frame.right_elbow_angle;
        const frame_left_shoulder = frame.left_shoulder_angle;
        const frame_right_shoulder = frame.right_shoulder_angle;

        const recent_crouch =
          frame_left_knee != null &&
          frame_right_knee != null &&
          frame_left_knee < 140 &&
          frame_right_knee < 140;

        let recent_mountain_climber = false;
        if (
          frame_left_elbow != null &&
          frame_right_elbow != null &&
          frame_left_shoulder != null &&
          frame_right_shoulder != null
        ) {
          const arms_extended = frame_left_elbow > 150 && frame_right_elbow > 150;
          const hunched_position = frame_left_shoulder < 125 && frame_right_shoulder < 125;
          recent_mountain_climber = arms_extended && hunched_position;
        }

        if (recent_crouch || recent_mountain_climber) {
          action_buffer_active = true;
          break;
        }
      }
    }

    let post_crouch_cooldown = false;
    if (prevAction === "crouch" && angleHistory.length >= 2) {
      for (let i = 0; i < Math.min(3, angleHistory.length); i++) {
        const frame = angleHistory[angleHistory.length - (i + 1)]!;
        const frame_left_knee = frame.left_knee_angle;
        const frame_right_knee = frame.right_knee_angle;
        if (
          frame_left_knee != null &&
          frame_right_knee != null &&
          frame_left_knee < 135 &&
          frame_right_knee < 135
        ) {
          post_crouch_cooldown = true;
          break;
        }
      }
    }

    let straight_arms = false;
    if (left_elbow != null && right_elbow != null) {
      straight_arms = left_elbow > 160 && right_elbow > 160;
    }

    let hunched_back = false;
    if (left_shoulder != null && right_shoulder != null) {
      hunched_back = left_shoulder < 115 && right_shoulder < 115;
    }

    let alternating_hips = false;
    if (angleHistory.length >= 3 && left_hip != null && right_hip != null) {
      const recent_left_hips = angleHistory.slice(-3).map((f) => f.left_hip_angle);
      const recent_right_hips = angleHistory.slice(-3).map((f) => f.right_hip_angle);
      const valid_left_hips = recent_left_hips.filter((h): h is number => h != null);
      const valid_right_hips = recent_right_hips.filter((h): h is number => h != null);
      if (valid_left_hips.length >= 3 && valid_right_hips.length >= 3) {
        const current_hip_diff = Math.abs(left_hip - right_hip);
        const alternating_position = current_hip_diff > 15;
        const left_hip_range = Math.abs(Math.max(...valid_left_hips) - Math.min(...valid_left_hips));
        const right_hip_range = Math.abs(Math.max(...valid_right_hips) - Math.min(...valid_right_hips));
        const significant_movement = left_hip_range > 12 || right_hip_range > 12;
        const left_hip_trend = valid_left_hips[valid_left_hips.length - 1]! - valid_left_hips[0]!;
        const right_hip_trend = valid_right_hips[valid_right_hips.length - 1]! - valid_right_hips[0]!;
        const opposite_movement =
          left_hip_trend * right_hip_trend < 0 && (Math.abs(left_hip_trend) > 8 || Math.abs(right_hip_trend) > 8);
        alternating_hips = alternating_position && (significant_movement || opposite_movement);
      }
    }

    if (straight_arms && hunched_back && (alternating_hips || angleHistory.length < 3)) {
      return "mountain_climber";
    }

    let alternating_knees = false;
    if (left_knee != null && right_knee != null) {
      alternating_knees = Math.abs(left_knee - right_knee) > 15;
    }

    let arm_movement = false;
    if (angleHistory.length >= 2) {
      const prev_frame = angleHistory.length > 1 ? angleHistory[angleHistory.length - 2]! : currentFrame;
      const prev_left_elbow = prev_frame.left_elbow_angle;
      const prev_right_elbow = prev_frame.right_elbow_angle;
      if (left_elbow != null && prev_left_elbow != null && Math.abs(left_elbow - prev_left_elbow) > 10) {
        arm_movement = true;
      }
      if (right_elbow != null && prev_right_elbow != null && Math.abs(right_elbow - prev_right_elbow) > 10) {
        arm_movement = true;
      }
      if (left_elbow == null && right_elbow == null) arm_movement = true;
    }

    let proper_running_position = true;
    if (left_knee != null && right_knee != null) {
      if (left_knee < 90 && right_knee < 90) proper_running_position = false;
      const max_knee = Math.max(left_knee, right_knee);
      if (max_knee < 130) proper_running_position = false;
    }

    if (alternating_knees && arm_movement && proper_running_position && !action_buffer_active && !post_crouch_cooldown) {
      return "run";
    }

    let jump_detected = false;
    const cooldown_active = prevAction === "crouch" || prevAction === "mountain_climber" || action_buffer_active;

    if (!cooldown_active && angleHistory.length >= 3) {
      const prev_frames = angleHistory.slice(-3);
      const hip_y_positions: number[] = [];
      const body_sizes: number[] = [];
      for (const frame of prev_frames) {
        const left_hip_y = frame.left_hip_y;
        const right_hip_y = frame.right_hip_y;
        const left_shoulder_y = frame.left_shoulder_y;
        const right_shoulder_y = frame.right_shoulder_y;
        if (left_hip_y != null && right_hip_y != null && left_shoulder_y != null && right_shoulder_y != null) {
          hip_y_positions.push((left_hip_y + right_hip_y) / 2);
          body_sizes.push(Math.abs((left_hip_y + right_hip_y) / 2 - (left_shoulder_y + right_shoulder_y) / 2));
        }
      }
      if (hip_y_positions.length >= 2 && body_sizes.length >= 2) {
        const earliest_hip_y = hip_y_positions[0]!;
        const latest_hip_y = hip_y_positions[hip_y_positions.length - 1]!;
        const upward_movement = earliest_hip_y - latest_hip_y;
        const avg_body_size = body_sizes.reduce((a, b) => a + b, 0) / body_sizes.length;
        let is_moving_up = false;
        if (avg_body_size > 0) {
          is_moving_up = upward_movement > avg_body_size * 0.12;
        }
        const max_body_size = Math.max(...body_sizes);
        const min_body_size = Math.min(...body_sizes);
        let proper_jump_pose = true;
        if (left_knee != null && right_knee != null) {
          if (left_knee < 110 && right_knee < 110) proper_jump_pose = false;
          if (left_shoulder != null && right_shoulder != null && left_elbow != null && right_elbow != null) {
            const hunched_forward = left_shoulder < 115 && right_shoulder < 115;
            const arms_extended = left_elbow > 165 && right_elbow > 165;
            if (hunched_forward && arms_extended) proper_jump_pose = false;
          }
        }
        if (avg_body_size > 0) {
          const size_variation = Math.abs(max_body_size - min_body_size) / avg_body_size;
          const stable_size = size_variation < 0.15;
          if (is_moving_up && stable_size && proper_jump_pose && !post_crouch_cooldown) {
            jump_detected = true;
          }
        }
      }
    }

    if (jump_detected) return "jump";
    return "unknown";
  }
}

interface Avatar {
  x: number;
  y: number;
  vy: number;
  crouching: boolean;
  alive: boolean;
  distance: number;
}

/** Co-op side-scroller: survive ~45s or race distance. */
export class Platformer implements Mode {
  readonly id = "platformer" as const;
  readonly name = "Platformer";
  readonly blurb = "Crouch, run, jump. Both players clear obstacles together.";
  readonly players = 2 as const;
  readonly onlineCapable = false;
  readonly split = { type: "hard" as const, marginPct: 0.05 };

  private rules!: RuleCard;
  private avatars: Record<PlayerId, Avatar> = {
    p1: { x: 120, y: 0, vy: 0, crouching: false, alive: true, distance: 0 },
    p2: { x: 120, y: 0, vy: 0, crouching: false, alive: true, distance: 0 },
  };
  private classifiers: Record<PlayerId, ActionClassifier> = {
    p1: new ActionClassifier(),
    p2: new ActionClassifier(),
  };
  private obstacleX = 800;
  private obstacleLow = false;
  private elapsed = 0;
  private finished = false;
  private result: ModeResult | null = null;
  private notable: string[] = [];
  private sweat = 0;
  private readonly durationMs = 45000;
  private readonly groundY = 0;

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.elapsed = 0;
    this.finished = false;
    this.result = null;
    this.notable = [];
    this.sweat = 0;
    this.obstacleX = 800;
    this.obstacleLow = Math.random() > 0.5;
    this.avatars = {
      p1: { x: 120, y: 0, vy: 0, crouching: false, alive: true, distance: 0 },
      p2: { x: 120, y: 0, vy: 0, crouching: false, alive: true, distance: 0 },
    };
    this.classifiers = { p1: new ActionClassifier(), p2: new ActionClassifier() };
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
  }

  private scrollSpeed = 140;

  private landmarksFor(player: PlayerId, poses: FramePoses | null): Landmark[] | null {
    const pose = poses?.players.find((p) => p.player === player);
    return pose?.landmarks?.length ? pose.landmarks : null;
  }

  private gameAction(label: ActionLabel): "crouch" | "run" | "jump" | "idle" {
    if (label === "crouch") return "crouch";
    if (label === "run" || label === "mountain_climber") return "run";
    if (label === "jump") return "jump";
    return "idle";
  }

  update(dtMs: number, features: PlayerFeatures[], _events: PoseEvent[], poses: FramePoses | null): void {
    if (this.finished) return;
    this.elapsed += dtMs;
    this.sweat += features.reduce((s, f) => s + f.energy, 0) * (this.rules.speedMultiplier || 1);
    this.obstacleX -= (this.scrollSpeed * dtMs) / 1000;
    if (this.obstacleX < -100) {
      this.obstacleX = 700 + Math.random() * 200;
      this.obstacleLow = Math.random() > 0.45;
      this.notable.push("obstacle spawned");
    }

    for (const f of features) {
      const a = this.avatars[f.player];
      if (!a.alive) continue;
      const lm = this.landmarksFor(f.player, poses);
      const clf = this.classifiers[f.player];
      clf.pushFrame(lm, f);
      const action = this.gameAction(clf.classifyAndRemember());
      a.crouching = action === "crouch";
      if (action === "run") {
        a.distance += (dtMs / 1000) * 2.2;
        a.x = Math.min(280, a.x + (dtMs / 1000) * 40);
      } else if (action === "crouch") {
        a.distance += (dtMs / 1000) * 0.9;
      }
      if (action === "jump" && a.y <= this.groundY + 1) {
        a.vy = -0.55;
      }
      a.vy += (dtMs / 1000) * 1.4;
      a.y += a.vy * (dtMs / 16);
      if (a.y > this.groundY) {
        a.y = this.groundY;
        a.vy = 0;
      }

      const near = Math.abs(a.x - this.obstacleX) < 50;
      if (near) {
        if (this.obstacleLow && !a.crouching && a.y >= this.groundY) {
          a.alive = false;
          this.notable.push(`${f.player} hit low`);
        }
        if (!this.obstacleLow && a.y < this.groundY + 5) {
          a.alive = false;
          this.notable.push(`${f.player} hit high`);
        }
      }
    }

    const bothDead = !this.avatars.p1.alive && !this.avatars.p2.alive;
    const timeUp = this.elapsed >= this.durationMs;
    if (bothDead || timeUp) {
      this.finished = true;
      const survived = this.avatars.p1.alive && this.avatars.p2.alive;
      this.result = {
        winner: survived ? "coop" : "draw",
        scores: { p1: Math.round(this.avatars.p1.distance), p2: Math.round(this.avatars.p2.distance) },
        notable: this.notable.slice(-6),
        sweat: Math.round(this.sweat),
      };
      if (timeUp && survived) this.result.winner = "coop";
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const floor = h * 0.72;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(0, 0, w, 48);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.hud(14);
    ctx.fillText(
      `DIST P1 ${Math.round(this.avatars.p1.distance)} P2 ${Math.round(this.avatars.p2.distance)}`,
      16,
      22,
    );
    ctx.fillText(`${Math.max(0, (this.durationMs - this.elapsed) / 1000).toFixed(0)}s`, w - 60, 22);

    ctx.fillStyle = "#444";
    ctx.fillRect(0, floor, w, 8);
    const drawChar = (av: Avatar, color: string) => {
      const x = av.x;
      const y = floor - 40 - av.y * 80;
      const hChar = av.crouching ? 24 : 40;
      ctx.fillStyle = av.alive ? color : "#333";
      ctx.fillRect(x, y + (40 - hChar), 28, hChar);
    };
    drawChar(this.avatars.p1, "#ff5a00");
    drawChar(this.avatars.p2, "#c8ff00");

    const ox = this.obstacleX;
    ctx.fillStyle = "#888";
    if (this.obstacleLow) {
      ctx.fillRect(ox, floor - 55, 40, 55);
    } else {
      ctx.fillRect(ox, floor - 120, 40, 30);
    }
    ctx.restore();
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return (
      this.result ?? {
        winner: "coop",
        scores: { p1: 0, p2: 0 },
        notable: [],
        sweat: Math.round(this.sweat),
      }
    );
  }

  getHud(): Record<string, string | number> {
    return {
      p1dist: Math.round(this.avatars.p1.distance),
      p2dist: Math.round(this.avatars.p2.distance),
      time: Math.max(0, this.durationMs - this.elapsed),
    };
  }

  destroy(): void {}
}