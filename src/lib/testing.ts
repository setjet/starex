import { createSignal } from "solid-js";
import type { VersionBlock } from "./types";

const [testRequired, setTestRequired] = createSignal<VersionBlock | null>(null);
const [splashReplay, setSplashReplay] = createSignal(0);

export { setSplashReplay, setTestRequired, splashReplay, testRequired };
