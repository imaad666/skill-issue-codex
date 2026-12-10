import { FistFight } from "./FistFight";
import { Freeze } from "./Freeze";
import { JustDance } from "./JustDance";
import { Mode, ModeId } from "./Mode";
import { Platformer } from "./Platformer";
import { Pose } from "./Pose";
import { RepRival } from "./RepRival";
import { Rhythm } from "./Rhythm";
import { Runner } from "./Runner";
import { Saber } from "./Saber";

export class ModeRegistry {
  static list(): Mode[] {
    return [
      new FistFight(),
      new RepRival(),
      new JustDance(),
      new Rhythm(),
      new Saber(),
      new Platformer(),
      new Runner(),
      new Freeze(),
      new Pose(),
    ];
  }

  static create(id: ModeId): Mode {
    switch (id) {
      case "boxing":
        return new FistFight();
      case "reps":
        return new RepRival();
      case "just-dance":
        return new JustDance();
      case "rhythm":
        return new Rhythm();
      case "saber":
        return new Saber();
      case "platformer":
        return new Platformer();
      case "runner":
        return new Runner();
      case "freeze":
        return new Freeze();
      case "pose":
        return new Pose();
      default:
        return new FistFight();
    }
  }

  static meta(): Array<{ id: ModeId; name: string; blurb: string }> {
    return ModeRegistry.list().map((m) => ({
      id: m.id,
      name: m.name,
      blurb: m.blurb,
    }));
  }
}
