import { createStore, reconcile } from "solid-js/store";
import { api, errorText } from "./api";
import { count } from "./format";
import { store } from "./store";
import { toast } from "./toast";
import type { ModEntry, ModKind } from "./types";

interface ModsState {
  /** Each game's mods in load order, once loaded. */
  lists: Record<string, ModEntry[] | undefined>;
  /** A mod being added, by game: its name, shown while it unpacks and is scanned. */
  adding: Record<string, string | undefined>;
  /** The mod being turned on, off, moved or removed, by game. */
  changing: Record<string, string | undefined>;
  /** Games whose mods are being tested right now. */
  testing: Record<string, boolean | undefined>;
}

const [mods, setMods] = createStore<ModsState>({ lists: {}, adding: {}, changing: {}, testing: {} });
export { mods };

/** Archives Starex can open; a folder works too. */
export const MOD_ARCHIVES = ["zip", "7z"];

export const kindLabel: Record<ModKind, string> = {
  bepinex: "BepInEx plugin",
  pak: "Unreal pak",
  asi: "ASI script",
  loader: "Mod loader",
  files: "Game files",
};

/** True for a path to a file that could be a mod archive (including ones Starex refuses). */
export function isModArchive(path: string): boolean {
  return /\.(zip|7z|rar)$/i.test(path);
}

/** "SkyUI_5_2-12604-5-2.zip" -> "SkyUI 5 2", like the backend, for the loader while adding. */
function nameFromPath(path: string): string {
  const base = path.split(/[\\/]/).filter(Boolean).pop() ?? "Mod";
  const stem = /\.(zip|7z|rar)$/i.test(base) ? base.replace(/\.[^.]+$/, "") : base;
  const parts: string[] = [];
  for (const part of stem.split("-")) {
    if (parts.length > 0 && /^\d{3,}$/.test(part)) break;
    parts.push(part);
  }
  return parts.join("-").replace(/_/g, " ").replace(/\s+/g, " ").trim() || "Mod";
}

/** Updates a game's list in place, by mod, so rows that did not change stay as they are. */
function setList(gameId: string, list: ModEntry[]) {
  if (mods.lists[gameId]) setMods("lists", gameId, reconcile(list, { key: "id" }));
  else setMods("lists", gameId, list);
}

export async function loadMods(gameId: string) {
  try {
    setList(gameId, await api.listMods(gameId));
  } catch (e) {
    console.warn("mods not loaded", e);
    setMods("lists", gameId, []);
  }
}

/** Brings a mod in from an archive or a folder and turns it on. */
export async function addMod(gameId: string, path: string) {
  if (mods.adding[gameId] || mods.changing[gameId] || mods.testing[gameId]) {
    toast("Starex is still working on this game's mods", { detail: "Try again in a moment." });
    return;
  }
  if (store.running[gameId]) {
    toast("Close the game first", { detail: "Its files are in use while it runs." });
    return;
  }
  const name = nameFromPath(path);
  setMods("adding", gameId, name);
  try {
    const list = await api.addMod(gameId, path);
    setList(gameId, list);
    const added = list[list.length - 1];
    toast(`${added?.name ?? name} is on`, {
      tone: "success",
      detail: added?.scan?.status === "unavailable" ? "No antivirus could check it, so only use mods you trust." : `${count(added?.files ?? 0, "file")} in place. Turn it off anytime to undo.`,
    });
  } catch (e) {
    const message = errorText(e);
    if (!/cancelled/i.test(message)) toast(`Could not add ${name}`, { tone: "warning", detail: message, duration: 8000 });
    // A mod can be added but fail to turn on: show the list as it is.
    void loadMods(gameId);
  } finally {
    setMods("adding", gameId, undefined);
  }
}

export async function cancelAddMod(gameId: string) {
  await api.cancelTask(`mods:${gameId}`).catch(() => undefined);
}

async function change(gameId: string, modId: string, work: () => Promise<ModEntry[]>, failure: string) {
  if (mods.adding[gameId] || mods.changing[gameId] || mods.testing[gameId]) return false;
  if (store.running[gameId]) {
    toast("Close the game first", { detail: "Its files are in use while it runs." });
    return false;
  }
  setMods("changing", gameId, modId);
  try {
    setList(gameId, await work());
    return true;
  } catch (e) {
    toast(failure, { tone: "warning", detail: errorText(e) });
    void loadMods(gameId);
    return false;
  } finally {
    setMods("changing", gameId, undefined);
  }
}

export function setModEnabled(gameId: string, mod: ModEntry, enabled: boolean) {
  return change(gameId, mod.id, () => api.setModEnabled(gameId, mod.id, enabled), enabled ? `Could not turn ${mod.name} on` : `Could not turn ${mod.name} off`);
}

export function moveMod(gameId: string, mod: ModEntry, step: -1 | 1) {
  return change(gameId, mod.id, () => api.moveMod(gameId, mod.id, step), `Could not move ${mod.name}`);
}

/** Starts the game with its mods for a few seconds to see that it stays open. */
export async function testMods(gameId: string, gameName: string) {
  if (mods.adding[gameId] || mods.changing[gameId] || mods.testing[gameId]) return;
  if (store.running[gameId]) {
    toast("The game is already running", { detail: "Close it first, then test its mods." });
    return;
  }
  setMods("testing", gameId, true);
  try {
    const result = await api.testMods(gameId);
    setList(gameId, result.mods);
    const crashed = result.mods.filter((m) => m.lastLaunch?.outcome === "crashed").map((m) => m.name);
    const failed = result.mods.filter((m) => m.lastLaunch?.outcome === "failedToLoad").map((m) => m.name);
    if (!result.worked) {
      toast(`${gameName} closed during the test`, {
        tone: "warning",
        detail: crashed.length ? `It crashed after you turned on ${listNames(crashed)}.` : "It closed by itself within a few seconds.",
        duration: 9000,
      });
    } else if (failed.length) {
      toast(`${listNames(failed)} did not load`, { tone: "warning", detail: "The game ran, but its mod loader could not load it.", duration: 9000 });
    } else {
      toast(`${gameName} runs with your mods`, { tone: "success", detail: `It stayed open for ${result.seconds} seconds with them on.` });
    }
  } catch (e) {
    toast("Could not test the mods", { tone: "warning", detail: errorText(e) });
  } finally {
    setMods("testing", gameId, undefined);
  }
}

/** "A", "A and B", "A, B and 2 more". */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** Turns off the mods suspected of crashing the game. */
export async function turnOffSuspects(gameId: string, ids: string[]) {
  for (const id of ids) {
    const mod = mods.lists[gameId]?.find((m) => m.id === id) ?? (await api.listMods(gameId).catch(() => [])).find((m) => m.id === id);
    if (mod?.enabled) await setModEnabled(gameId, mod, false);
  }
}

/** The mod still works after a game update: stop warning about it. */
export function confirmMod(gameId: string, mod: ModEntry) {
  return change(gameId, mod.id, () => api.confirmMod(gameId, mod.id), `Could not update ${mod.name}`);
}

export async function removeMod(gameId: string, mod: ModEntry) {
  const done = await change(gameId, mod.id, () => api.removeMod(gameId, mod.id), `Could not remove ${mod.name}`);
  if (done) toast(`${mod.name} removed`, { detail: "The game's own files are back as they were." });
}
