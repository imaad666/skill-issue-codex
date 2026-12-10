import "./styles/app.css";
import { App } from "./shell/App";

const root = document.querySelector<HTMLElement>("#app");
if (!root) {
  throw new Error("#app root missing");
}

const app = new App(root);
void app.start();
