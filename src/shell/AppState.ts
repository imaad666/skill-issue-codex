import { Persona } from "../commentator/lines";
import { ModeId } from "../modes/Mode";
import { RuleCard, RuleCardFactory } from "../patch/RuleCard";
import { DebugGate } from "../pose/DebugGate";
import { PlayerId } from "../pose/types";

export type ScreenId =
  | "title"
  | "profiles"
  | "modes"
  | "calibration"
  | "play"
  | "results"
  | "settings";

export interface PlayerProfile {
  name: string;
  selfie: string | null;
}

export interface SettingsState {
  debugOverlay: boolean;
  voice: boolean;
  persona: Persona;
  patchEndpoint: string;
  livePatch: boolean;
}

export interface AppState {
  screen: ScreenId;
  modeId: ModeId | null;
  solo: boolean;
  danceRoutine: number;
  profiles: Record<PlayerId, PlayerProfile>;
  settings: SettingsState;
  rules: RuleCard;
  lastResult: {
    winner: string;
    scores: Record<string, number>;
    notable: string[];
    sweat: number;
    modeName: string;
  } | null;
  patchBadge: "LIVE" | "LOCAL" | "CACHED";
  patchDiff: string[];
}

export class AppStateFactory {
  static initial(search = ""): AppState {
    return {
      screen: "title",
      modeId: null,
      solo: new URLSearchParams(search).get("solo") === "1",
      danceRoutine: 1,
      profiles: {
        p1: { name: "", selfie: null },
        p2: { name: "", selfie: null },
      },
      settings: {
        debugOverlay: DebugGate.enabled(),
        voice: true,
        persona: "english",
        patchEndpoint: "http://localhost:8787/patch",
        livePatch: false,
      },
      rules: RuleCardFactory.defaults(),
      lastResult: null,
      patchBadge: "CACHED",
      patchDiff: ["baseline rules loaded"],
    };
  }
}
