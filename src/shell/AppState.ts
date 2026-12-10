import { Persona } from "../commentator/lines";
import { ModeId } from "../modes/Mode";
import { RuleCard, RuleCardFactory } from "../patch/RuleCard";
import { DebugGate } from "../pose/DebugGate";

export type ScreenId =
  | "title"
  | "lobby"
  | "modes"
  | "calibration"
  | "play"
  | "results"
  | "settings";

export type PlayPath = "local" | "online";

export interface SettingsState {
  debugOverlay: boolean;
  voice: boolean;
  persona: Persona;
  relayUrl: string;
  patchEndpoint: string;
  livePatch: boolean;
  /** Only honored when `?debug=1`. */
  preferSynthetic: boolean;
}

export interface AppState {
  screen: ScreenId;
  path: PlayPath;
  modeId: ModeId | null;
  roomCode: string;
  playerName: string;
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
  static initial(): AppState {
    return {
      screen: "title",
      path: "local",
      modeId: null,
      roomCode: "",
      playerName: "P1",
      settings: {
        debugOverlay: DebugGate.enabled(),
        voice: true,
        persona: "english",
        relayUrl: "ws://localhost:8787",
        patchEndpoint: "http://localhost:8787/patch",
        livePatch: false,
        preferSynthetic: false,
      },
      rules: RuleCardFactory.defaults(),
      lastResult: null,
      patchBadge: "CACHED",
      patchDiff: ["baseline rules loaded"],
    };
  }
}
