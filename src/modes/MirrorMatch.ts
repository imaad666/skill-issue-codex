import { PoseEvent } from "../pose/EventLayer";
import { FeatureExtractor, PlayerFeatures } from "../pose/Features";
import { FramePoses, Landmark, PlayerId, PoseIndex } from "../pose/types";
import { RuleCard } from "../patch/RuleCard";
import { Mode, ModeContext, ModeResult } from "./Mode";
import { CanvasFonts } from "../shell/CanvasFonts";

type Dir2 = [number, number];

interface LimbDef {
  id: string;
  a: number | number[];
  b: number | number[];
  weight: number;
}

/** Aspect-corrected limb direction features for pose comparison. */
export class LimbFeatures {
  static readonly LIMBS: LimbDef[] = [
    { id: "left-upper-arm", a: 11, b: 13, weight: 1 },
    { id: "left-forearm", a: 13, b: 15, weight: 1 },
    { id: "right-upper-arm", a: 12, b: 14, weight: 1 },
    { id: "right-forearm", a: 14, b: 16, weight: 1 },
    { id: "left-thigh", a: 23, b: 25, weight: 0.7 },
    { id: "left-shin", a: 25, b: 27, weight: 0.7 },
    { id: "right-thigh", a: 24, b: 26, weight: 0.7 },
    { id: "right-shin", a: 26, b: 28, weight: 0.7 },
    { id: "torso", a: [11, 12], b: [23, 24], weight: 0.6 },
    { id: "shoulders", a: 11, b: 12, weight: 0.4 },
  ];

  static readonly TOTAL_WEIGHT = LimbFeatures.LIMBS.reduce((n, l) => n + l.weight, 0);
  static readonly MIN_CONFIDENCE = 0.5;

  private static joints(end: number | number[]): number[] {
    return Array.isArray(end) ? end : [end];
  }

  private static point(landmarks: Landmark[], end: number | number[]): { x: number; y: number } {
    const ids = LimbFeatures.joints(end);
    let x = 0;
    let y = 0;
    for (const i of ids) {
      const l = landmarks[i] ?? { x: 0.5, y: 0.5, z: 0 };
      x += l.x;
      y += l.y;
    }
    return { x: x / ids.length, y: y / ids.length };
  }

  static liveUsable(landmarks: Landmark[]): boolean[] {
    return landmarks.map((j) => {
      const vis = j.visibility;
      const c = vis === undefined || vis === null ? null : vis;
      return c === null || c >= LimbFeatures.MIN_CONFIDENCE;
    });
  }

  static limbDirections(landmarks: Landmark[], aspect: number, usable: boolean[]): Array<Dir2 | null> {
    return LimbFeatures.LIMBS.map((limb) => {
      if (![...LimbFeatures.joints(limb.a), ...LimbFeatures.joints(limb.b)].every((i) => usable[i])) {
        return null;
      }
      const a = LimbFeatures.point(landmarks, limb.a);
      const b = LimbFeatures.point(landmarks, limb.b);
      const dx = (b.x - a.x) * aspect;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      return len > 1e-4 ? ([dx / len, dy / len] as Dir2) : null;
    });
  }

  static angleBetween(a: Dir2, b: Dir2): number {
    return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
  }

  static lerpDirections(a: Array<Dir2 | null>, b: Array<Dir2 | null>, alpha: number): Array<Dir2 | null> {
    return a.map((da, i) => {
      const db = b[i];
      if (!da || !db) return null;
      const x = da[0] + (db[0] - da[0]) * alpha;
      const y = da[1] + (db[1] - da[1]) * alpha;
      const len = Math.hypot(x, y);
      return len > 1e-6 ? ([x / len, y / len] as Dir2) : null;
    });
  }

  /** Linear limb score from angular error (degrees); 100 within perfectDeg. */
  static limbScoreDeg(errorDeg: number, perfectDeg = 15, zeroDeg = 60): number {
    if (!(errorDeg > perfectDeg)) return Number.isNaN(errorDeg) ? 0 : 100;
    if (errorDeg >= zeroDeg) return 0;
    return (100 * (zeroDeg - errorDeg)) / (zeroDeg - perfectDeg);
  }
}

/** Gaussian direction compare with optional motion term. */
export class PoseCompare {
  static readonly SIGMA = 0.8;
  static readonly MOTION_SHARE = 0.4;
  static readonly MOVING = 0.2;

  static compare(
    live: Array<Dir2 | null> | null | undefined,
    liveBefore: Array<Dir2 | null> | null | undefined,
    ref: Array<Dir2 | null>,
    refBefore: Array<Dir2 | null> | null | undefined,
  ): { score: number; live: number } {
    let weight = 0;
    let pose = 0;
    let tracked = 0;
    let moving = 0;
    let motion = 0;
    LimbFeatures.LIMBS.forEach((limb, i) => {
      const r = ref[i];
      if (!r) return;
      weight += limb.weight;
      const l = live?.[i];
      if (l) {
        tracked += limb.weight;
        const theta = LimbFeatures.angleBetween(l, r);
        pose += limb.weight * Math.exp(-((theta / PoseCompare.SIGMA) ** 2));
      }
      const rb = refBefore?.[i];
      if (!rb) return;
      const drx = r[0] - rb[0];
      const dry = r[1] - rb[1];
      const dr = Math.hypot(drx, dry);
      if (dr < PoseCompare.MOVING) return;
      moving += limb.weight;
      const lb = liveBefore?.[i];
      if (!l || !lb) return;
      const miss = Math.hypot(l[0] - lb[0] - drx, l[1] - lb[1] - dry);
      motion += limb.weight * Math.max(0, 1 - miss / dr);
    });
    if (!weight) return { score: 0, live: 0 };
    const poseScore = pose / weight;
    const score =
      moving >= 1 ? (1 - PoseCompare.MOTION_SHARE) * poseScore + PoseCompare.MOTION_SHARE * (motion / moving) : poseScore;
    return { score, live: tracked / weight };
  }
}

interface TargetPose {
  id: string;
  label: string;
}

export class PoseLibrary {
  static readonly MOVES: TargetPose[] = [
    { id: "T", label: "T-POSE" },
    { id: "Y", label: "Y-RAISE" },
    { id: "GUARD", label: "GUARD" },
    { id: "SQUAT", label: "SQUAT REACH" },
    { id: "LEAN_L", label: "LEAN LEFT" },
    { id: "LEAN_R", label: "LEAN RIGHT" },
    { id: "WAVE", label: "ARMS WAVE" },
    { id: "CHEER", label: "CHEER" },
  ];

  static fillLandmarks(out: Landmark[], idx: number, x: number, y: number): void {
    out[idx] = { x, y, z: 0, visibility: 1 };
  }

  /** Canonical stick landmarks for demo move targets (T, Y, guard, etc.). */
  static landmarksForMove(id: string): Landmark[] {
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
    const set = (i: number, x: number, y: number) => PoseLibrary.fillLandmarks(lm, i, x, y);
    set(PoseIndex.LEFT_SHOULDER, 0.4, 0.35);
    set(PoseIndex.RIGHT_SHOULDER, 0.6, 0.35);
    set(PoseIndex.LEFT_HIP, 0.42, 0.55);
    set(PoseIndex.RIGHT_HIP, 0.58, 0.55);
    set(PoseIndex.LEFT_KNEE, 0.42, 0.72);
    set(PoseIndex.RIGHT_KNEE, 0.58, 0.72);
    set(PoseIndex.LEFT_ANKLE, 0.42, 0.88);
    set(PoseIndex.RIGHT_ANKLE, 0.58, 0.88);

    switch (id) {
      case "T":
        set(PoseIndex.LEFT_ELBOW, 0.32, 0.35);
        set(PoseIndex.RIGHT_ELBOW, 0.68, 0.35);
        set(PoseIndex.LEFT_WRIST, 0.22, 0.35);
        set(PoseIndex.RIGHT_WRIST, 0.78, 0.35);
        break;
      case "Y":
        set(PoseIndex.LEFT_ELBOW, 0.36, 0.28);
        set(PoseIndex.RIGHT_ELBOW, 0.64, 0.28);
        set(PoseIndex.LEFT_WRIST, 0.3, 0.18);
        set(PoseIndex.RIGHT_WRIST, 0.7, 0.18);
        break;
      case "GUARD":
        set(PoseIndex.LEFT_ELBOW, 0.44, 0.42);
        set(PoseIndex.RIGHT_ELBOW, 0.56, 0.42);
        set(PoseIndex.LEFT_WRIST, 0.46, 0.48);
        set(PoseIndex.RIGHT_WRIST, 0.54, 0.48);
        break;
      case "SQUAT":
        set(PoseIndex.LEFT_KNEE, 0.38, 0.68);
        set(PoseIndex.RIGHT_KNEE, 0.62, 0.68);
        set(PoseIndex.LEFT_ELBOW, 0.38, 0.48);
        set(PoseIndex.RIGHT_ELBOW, 0.62, 0.48);
        set(PoseIndex.LEFT_WRIST, 0.36, 0.58);
        set(PoseIndex.RIGHT_WRIST, 0.64, 0.58);
        break;
      case "LEAN_L":
        set(PoseIndex.LEFT_SHOULDER, 0.38, 0.36);
        set(PoseIndex.RIGHT_SHOULDER, 0.58, 0.34);
        set(PoseIndex.LEFT_ELBOW, 0.3, 0.38);
        set(PoseIndex.RIGHT_ELBOW, 0.64, 0.36);
        set(PoseIndex.LEFT_WRIST, 0.26, 0.4);
        set(PoseIndex.RIGHT_WRIST, 0.72, 0.38);
        break;
      case "LEAN_R":
        set(PoseIndex.LEFT_SHOULDER, 0.42, 0.34);
        set(PoseIndex.RIGHT_SHOULDER, 0.62, 0.36);
        set(PoseIndex.LEFT_ELBOW, 0.36, 0.36);
        set(PoseIndex.RIGHT_ELBOW, 0.7, 0.38);
        set(PoseIndex.LEFT_WRIST, 0.28, 0.38);
        set(PoseIndex.RIGHT_WRIST, 0.74, 0.4);
        break;
      case "WAVE":
        set(PoseIndex.LEFT_ELBOW, 0.38, 0.38);
        set(PoseIndex.RIGHT_ELBOW, 0.62, 0.32);
        set(PoseIndex.LEFT_WRIST, 0.36, 0.48);
        set(PoseIndex.RIGHT_WRIST, 0.66, 0.22);
        break;
      case "CHEER":
        set(PoseIndex.LEFT_ELBOW, 0.44, 0.28);
        set(PoseIndex.RIGHT_ELBOW, 0.56, 0.28);
        set(PoseIndex.LEFT_WRIST, 0.43, 0.12);
        set(PoseIndex.RIGHT_WRIST, 0.57, 0.12);
        break;
      default:
        set(PoseIndex.LEFT_ELBOW, 0.32, 0.35);
        set(PoseIndex.RIGHT_ELBOW, 0.68, 0.35);
        set(PoseIndex.LEFT_WRIST, 0.22, 0.35);
        set(PoseIndex.RIGHT_WRIST, 0.78, 0.35);
    }
    return lm;
  }

  static referenceDirections(moveId: string, aspect: number): Array<Dir2 | null> {
    const lm = PoseLibrary.landmarksForMove(moveId);
    const usable = LimbFeatures.liveUsable(lm);
    return LimbFeatures.limbDirections(lm, aspect, usable);
  }
}

export class MirrorMatch implements Mode {
  readonly id = "mirror" as const;
  readonly name = "Mirror";
  readonly blurb = "Hit the same pose together. Team score only moves when both land it.";
  readonly players = 2 as const;
  readonly onlineCapable = true;
  readonly split = { type: "soft" as const, marginPct: 0.08 };

  private rules!: RuleCard;
  private index = 0;
  private windowMs = 1800;
  private remaining = 1800;
  private score = 0;
  private combo = 0;
  private finished = false;
  private beats = 0;
  private maxBeats = 12;
  private hits: Record<PlayerId, boolean> = { p1: false, p2: false };
  private notable: string[] = [];
  private sweat = 0;
  private message = "MATCH THE POSE";
  private readonly aspect = 16 / 9;
  private prevDirs: Record<PlayerId, Array<Dir2 | null> | null> = { p1: null, p2: null };
  private refDirs: Array<Dir2 | null> = PoseLibrary.referenceDirections("T", 16 / 9);

  setup(ctx: ModeContext): void {
    this.rules = ctx.rules;
    this.windowMs = ctx.rules.poseWindowMs;
    this.remaining = this.windowMs;
    this.score = 0;
    this.combo = 0;
    this.finished = false;
    this.beats = 0;
    this.index = 0;
    this.hits = { p1: false, p2: false };
    this.notable = [];
    this.sweat = 0;
    this.prevDirs = { p1: null, p2: null };
    this.refDirs = PoseLibrary.referenceDirections(PoseLibrary.MOVES[0]!.id, this.aspect);
    this.message = PoseLibrary.MOVES[0]!.label;
  }

  applyRules(rules: RuleCard): void {
    this.rules = rules;
    this.windowMs = Math.max(800, rules.poseWindowMs);
  }

  private target(): TargetPose {
    return PoseLibrary.MOVES[this.index % PoseLibrary.MOVES.length]!;
  }

  private matchScore(live: Array<Dir2 | null>, liveBefore: Array<Dir2 | null> | null): number {
    const ref = this.refDirs;
    return PoseCompare.compare(live, liveBefore, ref, ref).score;
  }

  private landmarksFor(player: PlayerId, poses: FramePoses | null): Landmark[] | null {
    const pose = poses?.players.find((p) => p.player === player);
    return pose?.landmarks?.length ? pose.landmarks : null;
  }

  update(dtMs: number, features: PlayerFeatures[], events: PoseEvent[], poses: FramePoses | null): void {
    if (this.finished) return;
    this.sweat += features.reduce((s, f) => s + f.energy, 0);
    this.remaining -= dtMs * (this.rules.speedMultiplier || 1);

    for (const f of features) {
      const lm = this.landmarksFor(f.player, poses);
      if (!lm) continue;
      const usable = LimbFeatures.liveUsable(lm);
      const dirs = LimbFeatures.limbDirections(lm, this.aspect, usable);
      const sim = this.matchScore(dirs, this.prevDirs[f.player]);
      this.prevDirs[f.player] = dirs;
      const need = this.rules.target === f.player ? 0.65 : 0.6;
      if (sim >= need) this.hits[f.player] = true;
    }

    for (const e of events) {
      if (e.type === "pose_hit") this.hits[e.player] = true;
    }

    if (this.hits.p1 && this.hits.p2) {
      this.combo += 1;
      this.score += 100 + this.combo * 15;
      this.notable.push(`synced ${this.target().label}`);
      this.advance(true);
      return;
    }

    if (this.remaining <= 0) {
      this.combo = 0;
      this.notable.push(`missed ${this.target().label}`);
      this.advance(false);
    }
  }

  private advance(success: boolean): void {
    this.beats += 1;
    this.hits = { p1: false, p2: false };
    this.prevDirs = { p1: null, p2: null };
    this.index += 1;
    const move = this.target();
    this.refDirs = PoseLibrary.referenceDirections(move.id, this.aspect);
    this.windowMs = Math.max(900, this.windowMs - (success ? 40 : 0));
    this.remaining = this.windowMs;
    this.message = move.label;
    if (this.beats >= this.maxBeats) {
      this.finished = true;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, w, 80);
    ctx.fillStyle = "#f4f4f0";
    ctx.font = CanvasFonts.title(28);
    ctx.fillText(this.message, 16, 34);
    ctx.font = CanvasFonts.hud(14);
    ctx.fillStyle = "#8a8a82";
    ctx.fillText(
      `SCORE ${this.score}  COMBO x${this.combo}  BEAT ${this.beats + 1}/${this.maxBeats}`,
      16,
      58,
    );

    const pct = Math.max(0, this.remaining / this.windowMs);
    ctx.fillStyle = "#00e5ff";
    ctx.fillRect(16, 68, (w - 32) * pct, 6);

    ctx.font = CanvasFonts.hud(16);
    ctx.fillStyle = this.hits.p1 ? "#ff5a00" : "#555";
    ctx.fillText(this.hits.p1 ? "P1 LOCKED" : "P1 …", 16, h - 24);
    ctx.fillStyle = this.hits.p2 ? "#c8ff00" : "#555";
    ctx.fillText(this.hits.p2 ? "P2 LOCKED" : "P2 …", w - 120, h - 24);

    MirrorMatch.drawGhost(ctx, w / 2, h * 0.55, this.target());
    ctx.restore();
  }

  private static drawGhost(ctx: CanvasRenderingContext2D, cx: number, cy: number, pose: TargetPose): void {
    const lm = PoseLibrary.landmarksForMove(pose.id);
    const toScreen = (i: number) => {
      const l = lm[i] ?? { x: 0.5, y: 0.5 };
      return { x: cx + (l.x - 0.5) * 220, y: cy + (l.y - 0.45) * 280 };
    };
    const ls = toScreen(PoseIndex.LEFT_SHOULDER);
    const rs = toScreen(PoseIndex.RIGHT_SHOULDER);
    const lw = toScreen(PoseIndex.LEFT_WRIST);
    const rw = toScreen(PoseIndex.RIGHT_WRIST);
    const lh = toScreen(PoseIndex.LEFT_HIP);
    const rh = toScreen(PoseIndex.RIGHT_HIP);
    const lk = toScreen(PoseIndex.LEFT_KNEE);
    const rk = toScreen(PoseIndex.RIGHT_KNEE);
    const la = toScreen(PoseIndex.LEFT_ANKLE);
    const ra = toScreen(PoseIndex.RIGHT_ANKLE);
    ctx.strokeStyle = "rgba(0,229,255,0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lw.x, lw.y);
    ctx.lineTo(ls.x, ls.y);
    ctx.lineTo(rw.x, rw.y);
    ctx.moveTo(ls.x, ls.y);
    ctx.lineTo(lh.x, lh.y);
    ctx.lineTo(lk.x, lk.y);
    ctx.lineTo(la.x, la.y);
    ctx.moveTo(rs.x, rs.y);
    ctx.lineTo(rh.x, rh.y);
    ctx.lineTo(rk.x, rk.y);
    ctx.lineTo(ra.x, ra.y);
    ctx.stroke();
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ModeResult {
    return {
      winner: "coop",
      scores: { p1: this.score, p2: this.score },
      notable: this.notable.slice(-6),
      sweat: Math.round(this.sweat),
    };
  }

  getHud(): Record<string, string | number> {
    return {
      score: this.score,
      combo: this.combo,
      pose: this.message,
      beat: `${this.beats + 1}/${this.maxBeats}`,
    };
  }

  destroy(): void {}

  static anglesFromLandmarks(landmarks: Landmark[]): [number, number, number, number] {
    const pt = (i: number) => {
      const l = landmarks[i] ?? { x: 0.5, y: 0.5, z: 0 };
      return { x: l.x, y: l.y };
    };
    return [
      FeatureExtractor.angle(pt(PoseIndex.LEFT_SHOULDER), pt(PoseIndex.LEFT_ELBOW), pt(PoseIndex.LEFT_WRIST)),
      FeatureExtractor.angle(pt(PoseIndex.RIGHT_SHOULDER), pt(PoseIndex.RIGHT_ELBOW), pt(PoseIndex.RIGHT_WRIST)),
      FeatureExtractor.angle(pt(PoseIndex.LEFT_HIP), pt(PoseIndex.LEFT_KNEE), pt(PoseIndex.LEFT_ANKLE)),
      FeatureExtractor.angle(pt(PoseIndex.RIGHT_HIP), pt(PoseIndex.RIGHT_KNEE), pt(PoseIndex.RIGHT_ANKLE)),
    ];
  }
}