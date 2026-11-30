import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/controls.css";
import "./styles/shell.css";
import "./styles/game.css";
import "./styles/dialogs.css";
import "./styles/splash.css";
import "./styles/home.css";
import "./styles/bigpicture.css";
import "./styles/light.css";

import { render } from "solid-js/web";
import { App } from "./App";
import { errorText } from "./lib/api";
import { toast } from "./lib/toast";

window.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  console.error(event.reason);
  toast("Something went wrong", { tone: "danger", detail: errorText(event.reason) });
});
window.addEventListener("error", (event) => {
  console.error(event.error ?? event.message);
  toast("Something went wrong", { tone: "danger", detail: errorText(event.error ?? event.message) });
});

async function start() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
    const { installDemo } = await import("./dev/demo");
    installDemo();
  }
  const root = document.getElementById("root");
  if (root) render(() => <App />, root);
}

void start();
