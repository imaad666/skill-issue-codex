import "./styles/app.css";
import { App } from "./shell/App";
import { DitherWave } from "./shell/DitherWave";
import { SaberMarker } from "./shell/SaberMarker";

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("#app root missing");
}

if (new URLSearchParams(location.search).get("saber-marker") === "1") {
  SaberMarker.show(root);
} else {
  const app = new App(root);
  DitherWave.attach(root);
  void app.start();
}
