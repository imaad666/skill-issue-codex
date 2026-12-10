import type { PlayerFeatures } from "../pose/Features";
import type { PlayerId, Vec2 } from "../pose/types";
import { DanceGuide, type DanceRoutine } from "./DanceGuide";

type Directions = ReadonlyArray<Vec2 | null>;
type Comparison = { score: number; lost: boolean };
type Judgment = "Perfect" | "Good" | "OK" | "Miss" | "Tracking lost";
type Live = { time: number; dirs: Directions };

export class DanceScorer {
  private static readonly WEIGHTS = [1, 1, 1, 1, .7, .7, .7, .7, .6, .4];
  private static readonly SHIFTS = [0, -50, 50, -100, 100, -150, 150];
  private static readonly INTERVAL = 100;
  private static readonly MOTION = 300;
  private static readonly DELAY = 300;
  private static readonly MAX_SCORE = 1_000_000;
  private readonly refs = new Map<number, Directions | null>();
  private readonly times: Array<{ time: number; scorable: boolean }> = [];
  private readonly players;
  private readonly value: number;
  private next = 0;

  constructor(private readonly routine: DanceRoutine, solo: boolean) {
    const count = Math.floor((routine.end - routine.start) / DanceScorer.INTERVAL);
    for (let i = 0; i < count; i++) {
      const time = routine.start + (i + .5) * DanceScorer.INTERVAL;
      const base = this.reference(time);
      const weight = DanceScorer.WEIGHTS.reduce((sum, w, n) => sum + (base?.[n] ? w : 0), 0);
      this.times.push({ time, scorable: weight >= 3.9 });
    }
    this.value = DanceScorer.MAX_SCORE / Math.max(1, this.times.filter((t) => t.scorable).length);
    this.players = { p1: DanceScorer.player(), p2: DanceScorer.player() };
    this.active = solo ? ["p1"] : ["p1", "p2"];
  }

  private readonly active: PlayerId[];

  private static player() {
    return { samples: [] as Live[], window: [] as Comparison[], quality: 0, earned: 0,
      judgment: undefined as Judgment | undefined, combo: 0 };
  }

  private reference(time: number): Directions | null {
    if (this.refs.has(time)) return this.refs.get(time)!;
    const track = this.routine.tracks[0]!;
    const sample = time >= this.routine.start && time < this.routine.end ? DanceGuide.sample(track, time) : null;
    const dirs = sample ? DanceGuide.directions(sample, track.calibration.inputWidth / track.calibration.inputHeight) : null;
    this.refs.set(time, dirs);
    return dirs;
  }

  observe(time: number, features: PlayerFeatures[]): void {
    for (const id of this.active) {
      const dirs = features.find((f) => f.player === id)?.limbDirections;
      if (!dirs) continue;
      const samples = this.players[id].samples;
      const last = samples.at(-1);
      if (!last || time > last.time) samples.push({ time, dirs });
    }
  }

  private static at(samples: Live[], time: number): Directions | null {
    const next = samples.findIndex((s) => s.time >= time);
    const after = samples[next];
    const before = next < 0 ? samples.at(-1) : samples[next - 1];
    if (after?.time === time) return after.dirs;
    if (before && after && after.time - before.time <= 350) {
      const t = (time - before.time) / (after.time - before.time);
      return before.dirs.map((a, i) => {
        const b = after.dirs[i];
        if (!a || !b) return null;
        const x = a.x * (1 - t) + b.x * t;
        const y = a.y * (1 - t) + b.y * t;
        const len = Math.hypot(x, y);
        return len > .001 ? { x: x / len, y: y / len } : null;
      });
    }
    const near = !after || (before && time - before.time <= after.time - time) ? before : after;
    return near && Math.abs(near.time - time) <= 120 ? near.dirs : null;
  }

  private static compare(live: Directions | null, before: Directions | null,
    ref: Directions, refBefore: Directions | null): Comparison {
    let weight = 0, pose = 0, tracked = 0, moving = 0, motion = 0;
    this.WEIGHTS.forEach((w, i) => {
      const r = ref[i], l = live?.[i], rb = refBefore?.[i];
      if (!r) return;
      weight += w;
      if (l) {
        tracked += w;
        const angle = Math.acos(Math.max(-1, Math.min(1, l.x * r.x + l.y * r.y)));
        pose += w * Math.exp(-((angle / .8) ** 2));
      }
      if (!rb) return;
      const dx = r.x - rb.x, dy = r.y - rb.y;
      const movement = Math.hypot(dx, dy);
      if (movement < .2) return;
      moving += w;
      const lb = before?.[i];
      if (l && lb) motion += w * Math.max(0, 1 - Math.hypot(l.x - lb.x - dx, l.y - lb.y - dy) / movement);
    });
    if (!weight || tracked / weight < .3) return { score: 0, lost: true };
    const shape = pose / weight;
    return { score: moving >= 1 ? .6 * shape + .4 * motion / moving : shape, lost: false };
  }

  advance(now: number, finished = false): void {
    while (this.next < this.times.length && (finished || this.times[this.next]!.time + DanceScorer.DELAY <= now)) {
      const { time, scorable } = this.times[this.next++]!;
      for (const id of this.active) {
        const player = this.players[id];
        if (scorable) {
          const live = DanceScorer.at(player.samples, time);
          const before = DanceScorer.at(player.samples, time - DanceScorer.MOTION);
          let best: Comparison = { score: 0, lost: true };
          for (const shift of DanceScorer.SHIFTS) {
            const shifted = time + shift;
            const ref = this.reference(shifted);
            if (!ref) continue;
            const hit = DanceScorer.compare(live, before, ref, this.reference(shifted - DanceScorer.MOTION));
            const score = hit.score * (1 - .15 * Math.max(0, Math.abs(shift) - 50) / 100);
            if (score > best.score || (score === best.score && !hit.lost)) best = { score, lost: hit.lost };
          }
          player.quality = best.score;
          player.earned += Math.max(0, Math.min(1, (best.score - .3) / .55));
          player.window.push(best);
        } else player.quality = 0;
        if (this.next % 10 === 0 || this.next === this.times.length) {
          const window = player.window.splice(0);
          if (!window.length) { player.judgment = undefined; continue; }
          const mean = window.reduce((sum, hit) => sum + hit.score, 0) / window.length;
          player.judgment = window.filter((hit) => hit.lost).length / window.length >= .6 ? "Tracking lost" :
            mean >= .8 ? "Perfect" : mean >= .65 ? "Good" : mean >= .45 ? "OK" : "Miss";
          player.combo = player.judgment === "Miss" || player.judgment === "Tracking lost" ? 0 : player.combo + 1;
        }
      }
    }
    const keep = (this.times[this.next]?.time ?? now) - 750;
    for (const id of this.active) {
      const samples = this.players[id].samples;
      while (samples.length > 1 && samples[1]!.time < keep) samples.shift();
    }
  }

  result(id: PlayerId) {
    const { earned, combo, judgment, quality } = this.players[id];
    return { score: Math.round(earned * this.value), combo, judgment, quality };
  }
}
