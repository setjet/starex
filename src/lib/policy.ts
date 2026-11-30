import { createSignal } from "solid-js";
import { api, events } from "./api";
import type { VersionBlock } from "./types";

const [requiredUpdate, setRequiredUpdate] = createSignal<VersionBlock | null>(null);
export { requiredUpdate };

export async function initPolicy() {
  await events.versionPolicy(setRequiredUpdate);
  setRequiredUpdate(await api.versionPolicy().catch(() => null));
}

export async function recheckPolicy() {
  setRequiredUpdate(await api.checkVersionPolicy().catch(() => requiredUpdate()));
}
