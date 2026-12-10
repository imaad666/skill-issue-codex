import { FistFight } from "./FistFight";
import { Freeze } from "./Freeze";
import { Keys } from "./Keys";
import { MirrorMatch } from "./MirrorMatch";
import { Mode, ModeId } from "./Mode";
import { Platformer } from "./Platformer";
import { Pose } from "./Pose";
import { RepRival } from "./RepRival";
import { Rhythm } from "./Rhythm";
import { Runner } from "./Runner";
import { Saber } from "./Saber";
import { Spells } from "./Spells";

export class ModeRegistry {
  static list(): Mode[] {
    return [
      new FistFight(),
      new RepRival(),
      new MirrorMatch(),
      new Rhythm(),
      new Saber(),
      new Platformer(),
      new Runner(),
      new Spells(),
      new Freeze(),
      new Pose(),
      new Keys(),
    ];
  }

  static create(id: ModeId): Mode {
    switch (id) {
      case "boxing":
        return new FistFight();
      case "reps":
        return new RepRival();
      case "mirror":
        return new MirrorMatch();
      case "rhythm":
        return new Rhythm();
      case "saber":
        return new Saber();
      case "platformer":
        return new Platformer();
      case "runner":
        return new Runner();
      case "spells":
        return new Spells();
      case "freeze":
        return new Freeze();
      case "pose":
        return new Pose();
      case "keys":
        return new Keys();
      default:
        return new FistFight();
    }
  }

  static meta(): Array<{ id: ModeId; name: string; blurb: string; onlineCapable: boolean }> {
    return ModeRegistry.list().map((m) => ({
      id: m.id,
      name: m.name,
      blurb: m.blurb,
      onlineCapable: m.onlineCapable,
    }));
  }
}