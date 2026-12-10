import {
  AmbientLight, Box3, DirectionalLight, Matrix4, Mesh, MeshStandardMaterial,
  Object3D, OrthographicCamera, Scene, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { PlayerFeatures } from "../pose/Features";

type Joint = { x: number; y: number; z: number; quality: number };
type Calibration = { inputWidth: number; inputHeight: number; torsoLength: number;
  baseHip: Joint; floorY: number; cameraScaleMode?: string };
type TrackInfo = { file: string; calibration: Calibration };
type RoutineInfo = { start: number; end: number; tracks: TrackInfo[] };
export type DanceTrack = { frames: Float32Array; calibration: Calibration };
export type DanceRoutine = { start: number; end: number; tracks: DanceTrack[]; model: Object3D | null };

export class DanceGuide {
  static readonly LENGTHS = [30_000, 53_944, 133_494];
  private static readonly STRIDE = 133;
  private static readonly BASE = `${import.meta.env?.BASE_URL ?? "/"}guides/mirror/`;
  private static manifest?: Promise<RoutineInfo[]>;
  private static model?: Promise<Object3D | null>;
  private static readonly routines = new Map<string, Promise<DanceRoutine>>();
  static readonly PARTS = [[11, 13], [13, 15], [12, 14], [14, 16],
    [23, 25], [25, 27], [24, 26], [26, 28], [11, 12], [23, 24]] as const;

  static load(index: number, solo: boolean): Promise<DanceRoutine> {
    const key = `${index}:${solo}`;
    const cached = this.routines.get(key);
    if (cached) return cached;
    this.manifest ??= this.fetch("routines.json").then((response) => response.json());
    this.model ??= new GLTFLoader().loadAsync(this.BASE + "dancer.glb").then(({ scene }) => scene, () => null);
    const request = this.manifest.then(async (manifest) => {
      const routine = manifest[index]!;
      const [tracks, model] = await Promise.all([
        Promise.all(routine.tracks.slice(0, solo ? 1 : 2).map(async (track) => ({
          frames: new Float32Array(await (await this.fetch(track.file)).arrayBuffer()),
          calibration: track.calibration,
        }))),
        this.model!,
      ]);
      return { start: routine.start, end: routine.end, tracks, model };
    }).catch((error) => {
      this.manifest = undefined;
      this.routines.delete(key);
      throw error;
    });
    this.routines.set(key, request);
    return request;
  }

  private static async fetch(file: string): Promise<Response> {
    const response = await fetch(this.BASE + file);
    if (!response.ok) throw new Error(`Dance guide unavailable (${response.status})`);
    return response;
  }

  static sample(track: DanceTrack, time: number): Joint[] | null {
    const data = track.frames, stride = this.STRIDE;
    const count = data.length / stride;
    if (!count || time < data[0]!) return null;
    let lo = 0, hi = count - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (data[mid * stride]! <= time) lo = mid;
      else hi = mid - 1;
    }
    const a = lo * stride, b = Math.min(lo + 1, count - 1) * stride;
    const span = data[b]! - data[a]!;
    if (time - data[a]! > 200 || (span > 200 && time !== data[a])) return null;
    const t = span > 0 && span <= 200 ? (time - data[a]!) / span : 0;
    return Array.from({ length: 33 }, (_, i) => {
      const k = 1 + i * 4;
      const mix = (o: number) => data[a + k + o]! * (1 - t) + data[b + k + o]! * t;
      return { x: mix(0), y: mix(1), z: mix(2), quality: Math.min(mix(3), t === 0 ? 1 : Math.min(data[a + k + 3]!, data[b + k + 3]!)) };
    });
  }

  static match(pose: Joint[], aspect: number, features: PlayerFeatures): number {
    const parts = [...this.PARTS.slice(0, 8).map(([a, b]) => [pose[a]!, pose[b]!] as const),
      [this.mid(pose, 11, 12), this.mid(pose, 23, 24)] as const, [pose[11]!, pose[12]!] as const];
    let score = 0, total = 0;
    parts.forEach(([a, b], i) => {
      const live = features.limbDirections[i];
      const dx = (b.x - a.x) * aspect, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (!live || len < 0.005 || a.quality < .5 || b.quality < .5) return;
      const angle = Math.acos(Math.max(-1, Math.min(1, (live.x * dx + live.y * dy) / len)));
      const weight = i < 4 ? 1.5 : 1;
      score += Math.exp(-((angle / .68) ** 2)) * weight;
      total += weight;
    });
    return total >= 7 ? score / total : 0;
  }

  static mid(p: Joint[], a: number, b: number): Joint {
    const l = p[a]!, r = p[b]!;
    return { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2, z: (l.z + r.z) / 2, quality: Math.min(l.quality, r.quality) };
  }
}

export class DanceStage {
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-2, 2, 2.4, -.2, .1, 30);
  private readonly dancer: Object3D;
  private readonly bones = new Map<string, Object3D>();
  private readonly materials: MeshStandardMaterial[];
  private readonly target = new Vector3();
  private readonly offset = new Vector3();
  private readonly inverse = new Matrix4();

  constructor(model: Object3D) {
    this.gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.gl.setSize(512, 320, false);
    this.dancer = clone(model);
    const body = new MeshStandardMaterial({ color: "#63dfea", roughness: .35, metalness: .22 });
    const ink = new MeshStandardMaterial({ color: "#07151f", roughness: .6 });
    this.materials = [body, ink];
    this.dancer.traverse((object) => {
      if (object.type === "Bone") this.bones.set(object.name, object);
      if (object.name.startsWith("acc_")) object.visible = false;
      if (object instanceof Mesh && !Array.isArray(object.material)) object.material = object.material.name === "Ink" ? ink : body;
    });
    this.dancer.scale.x = -1;
    this.scene.add(this.dancer, new AmbientLight("#eafaff", 1.8));
    const key = new DirectionalLight("#ecfcff", 3);
    key.position.set(3, 5, 6);
    const rim = new DirectionalLight("#b098ff", 2);
    rim.position.set(-3, 3, -3);
    this.scene.add(key, rim);
    const center = new Box3().setFromObject(this.dancer).getCenter(new Vector3());
    this.camera.position.set(0, center.y, 7);
    this.camera.lookAt(0, center.y, 0);
    this.camera.top = 1.65;
    this.camera.bottom = -1.65;
    this.camera.updateProjectionMatrix();
  }

  private bone(name: string): Object3D {
    const bone = this.bones.get(name);
    if (!bone) throw new Error(`Missing dancer bone: ${name}`);
    return bone;
  }

  private place(bone: Object3D, x: number, y: number, z: number, ox: number, oy: number, oz: number): void {
    this.target.set(x, y, z).applyMatrix4(this.dancer.matrixWorld)
      .applyMatrix4(this.inverse.copy(bone.parent!.matrixWorld).invert());
    this.offset.set(ox, oy, oz).applyQuaternion(bone.quaternion);
    bone.position.copy(this.target.sub(this.offset));
    bone.updateMatrixWorld(true);
  }

  paint(ctx: CanvasRenderingContext2D, p: Joint[], c: Calibration, x: number, y: number, w: number, h: number): void {
    const hip = DanceGuide.mid(p, 23, 24), shoulder = DanceGuide.mid(p, 11, 12);
    const aspect = c.inputWidth / c.inputHeight;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const torso = Math.hypot((hip.x - shoulder.x) * aspect, hip.y - shoulder.y);
    const ratio = c.cameraScaleMode === "body-relative" && torso > .001 && hip.quality >= .5 && shoulder.quality >= .5 ? torso / c.torsoLength : 1;
    const scale = 1.05 / c.torsoLength / ratio;
    const floor = .5 + (c.floorY - .5) * ratio;
    const rootX = (hip.x - (.5 + (c.baseHip.x - .5) * ratio)) * aspect * scale;
    const rootY = clamp((.5 + (c.baseHip.y - .5) * ratio - hip.y) * scale * .65, -.35, .65);
    this.bone("Root").position.set(rootX, rootY, 0);
    const roll = clamp(-Math.atan2((shoulder.x - hip.x) * aspect, hip.y - shoulder.y), -.65, .65);
    const yaw = clamp(Math.atan2((p[11]!.z - p[12]!.z) * aspect, Math.abs(p[11]!.x - p[12]!.x) * aspect), -.8, .8);
    this.bone("Body").rotation.set(0, yaw * .45, roll);
    const ears = DanceGuide.mid(p, 7, 8);
    const headYaw = clamp((p[0]!.x - ears.x) * aspect * scale * 2, -.65, .65);
    const headRoll = clamp(-Math.atan2(p[7]!.y - p[8]!.y, Math.abs(p[7]!.x - p[8]!.x) * aspect), -.45, .45);
    this.bone("Head").rotation.set(0, headYaw - yaw * .45, headRoll - roll);
    this.dancer.updateWorldMatrix(true, true);
    for (const [side, wrist, ankle, sign] of [["L", 16, 28, -1], ["R", 15, 27, 1]] as const) {
      const hand = p[wrist]!, foot = p[ankle]!;
      this.place(this.bone(`Arm${side}`), rootX + (hand.x - hip.x) * aspect * scale,
        rootY + 1.1 + (hip.y - hand.y) * scale, clamp(-(hand.z - hip.z) * aspect * scale * .35, -.7, .9), sign * .26, -.86, 0);
      this.place(this.bone(`Foot${side}`), rootX + (foot.x - hip.x) * aspect * scale,
        Math.max(.3, .3 + (floor - foot.y) * scale), clamp(-(foot.z - hip.z) * aspect * scale * .25, -.45, .45), 0, 0, .13);
    }
    this.gl.render(this.scene, this.camera);
    ctx.drawImage(this.gl.domElement, x, y, w, h);
  }

  dispose(): void {
    this.materials.forEach((material) => material.dispose());
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
}
