import { createStore, reconcile } from "solid-js/store";
import { api, errorRaw, errorText } from "./api";
import { store } from "./store";
import { toast } from "./toast";
import type { ModEntry, ModKind } from "./types";
import { t, tn } from "./i18n";

interface ModsState {
  lists: Record<string, ModEntry[] | undefined>;
  adding: Record<string, string | undefined>;
  changing: Record<string, string | undefined>;
  testing: Record<string, boolean | undefined>;
}

const [mods, setMods] = createStore<ModsState>({ lists: {}, adding: {}, changing: {}, testing: {} });
export { mods };

export const MOD_ARCHIVES = ["zip", "7z"];

export const kindLabel = (kind: ModKind) => t(`mods.kind.${kind}` as const);

export function isModArchive(path: string): boolean {
  return /\.(zip|7z|rar)$/i.test(path);
}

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

export async function addMod(gameId: string, path: string) {
  if (mods.adding[gameId] || mods.changing[gameId] || mods.testing[gameId]) {
    toast(t("mods.stillWorking"), { detail: t("mods.tryAgainMoment") });
    return;
  }
  if (store.running[gameId]) {
    toast(t("mods.closeGameFirst"), { detail: t("mods.filesInUse") });
    return;
  }
  const name = nameFromPath(path);
  setMods("adding", gameId, name);
  try {
    const list = await api.addMod(gameId, path);
    setList(gameId, list);
    const added = list[list.length - 1];
    toast(t("mods.isOn", { name: added?.name ?? name }), {
      tone: "success",
      detail: added?.scan?.status === "unavailable" ? t("mods.noAntivirus") : t("mods.inPlace", { files: tn("count.file", added?.files ?? 0) }),
    });
  } catch (e) {
    if (!/cancelled/i.test(errorRaw(e))) toast(t("mods.couldNotAdd", { name }), { tone: "warning", detail: errorText(e), duration: 8000 });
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
    toast(t("mods.closeGameFirst"), { detail: t("mods.filesInUse") });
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
  return change(gameId, mod.id, () => api.setModEnabled(gameId, mod.id, enabled), enabled ? t("mods.couldNotTurnOn", { name: mod.name }) : t("mods.couldNotTurnOff", { name: mod.name }));
}

export function moveMod(gameId: string, mod: ModEntry, step: -1 | 1) {
  return change(gameId, mod.id, () => api.moveMod(gameId, mod.id, step), t("mods.couldNotMove", { name: mod.name }));
}

export async function testMods(gameId: string, gameName: string) {
  if (mods.adding[gameId] || mods.changing[gameId] || mods.testing[gameId]) return;
  if (store.running[gameId]) {
    toast(t("mods.alreadyRunning"), { detail: t("mods.closeThenTest") });
    return;
  }
  setMods("testing", gameId, true);
  try {
    const result = await api.testMods(gameId);
    setList(gameId, result.mods);
    const crashed = result.mods.filter((m) => m.lastLaunch?.outcome === "crashed").map((m) => m.name);
    const failed = result.mods.filter((m) => m.lastLaunch?.outcome === "failedToLoad").map((m) => m.name);
    if (!result.worked) {
      toast(t("mods.closedDuringTest", { name: gameName }), {
        tone: "warning",
        detail: crashed.length ? t("mods.crashedAfter", { names: listNames(crashed) }) : t("mods.closedByItself"),
        duration: 9000,
      });
    } else if (failed.length) {
      toast(t("mods.didNotLoad", { names: listNames(failed) }), { tone: "warning", detail: t("mods.loaderFailed"), duration: 9000 });
    } else {
      toast(t("mods.runsWithMods", { name: gameName }), { tone: "success", detail: t("mods.stayedOpen", { n: result.seconds }) });
    }
  } catch (e) {
    toast(t("mods.testFailed"), { tone: "warning", detail: errorText(e) });
  } finally {
    setMods("testing", gameId, undefined);
  }
}

export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return t("mods.namesTwo", { a: names[0] ?? "", b: names[1] ?? "" });
  return t("mods.namesMore", { a: names[0] ?? "", b: names[1] ?? "", n: names.length - 2 });
}

export async function turnOffSuspects(gameId: string, ids: string[]) {
  for (const id of ids) {
    const mod = mods.lists[gameId]?.find((m) => m.id === id) ?? (await api.listMods(gameId).catch(() => [])).find((m) => m.id === id);
    if (mod?.enabled) await setModEnabled(gameId, mod, false);
  }
}

export function confirmMod(gameId: string, mod: ModEntry) {
  return change(gameId, mod.id, () => api.confirmMod(gameId, mod.id), t("mods.couldNotUpdate", { name: mod.name }));
}

export async function removeMod(gameId: string, mod: ModEntry) {
  const done = await change(gameId, mod.id, () => api.removeMod(gameId, mod.id), t("mods.couldNotRemove", { name: mod.name }));
  if (done) toast(t("mods.removed", { name: mod.name }), { detail: t("mods.removedDetail") });
}
