import "./styles/app.css";
import { App } from "./shell/App";
import { DitherWave } from "./shell/DitherWave";

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("#app root missing");
}

const app = new App(root);
DitherWave.attach(root);
void app.start();
