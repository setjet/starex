import { createSignal } from "solid-js";
import { api, events } from "./api";
import type { VersionBlock } from "./types";

/** Set while this version must update (the version policy): the app is blocked until it does. */
const [requiredUpdate, setRequiredUpdate] = createSignal<VersionBlock | null>(null);
export { requiredUpdate };

/** Follows the version policy: the backend checks it at start and every few hours. */
export async function initPolicy() {
  await events.versionPolicy(setRequiredUpdate);
  setRequiredUpdate(await api.versionPolicy().catch(() => null));
}

/** Checks again now, for the popup's Try again. */
export async function recheckPolicy() {
  setRequiredUpdate(await api.checkVersionPolicy().catch(() => requiredUpdate()));
}
