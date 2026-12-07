import { batch, createEffect, createMemo, createSignal, on } from "solid-js";
import { createStore, produce, reconcile } from "solid-js/store";
import { api, errorText, events, fileUrl } from "./api";
import { backendText } from "./backendText";
import { duration, playtime } from "./format";
import { toast } from "./toast";
import type { FoundGame, Game, ModSuspect, MoveProgress, Runtime, ScanReport, Settings, Store, StorageOverview, SyncStatus, TaskProgress, VerifyMode, VerifyReport } from "./types";
import { checkForUpdates, loadVersion } from "./updater";
import { setLanguage, t, tn } from "./i18n";

const defaultSettings: Settings = {
  launchBehavior: "minimize",
  restoreOnExit: true,
  verifyBeforeLaunch: false,
  autoDownloadUpdates: true,
  librarySort: "recent",
  autoArtwork: true,
  steamgriddbKey: "",
  reduceMotion: false,
  scanNewGames: true,
  winePath: "",
  saveDatabase: true,
  cloudBackupDir: "",
  discordPresence: true,
  discordAppId: "",
  closeToTray: false,
  startWithSystem: false,
  globalShortcut: "Alt+Shift+S",
  backdrop: "none",
  backdropImage: "",
  backdropStrength: 60,
  accent: "blue",
  theme: "dark",
  launchAnimation: true,
  updateAnimation: true,
  welcomeSeen: false,
  steamApiKey: "",
  steamId: "",
  autoImportStores: false,
  removedStoreGames: [],
  language: "en",
};

interface AppStore {
  ready: boolean;
  games: Game[];
  settings: Settings;
  running: Record<string, number>;
  launching: Record<string, boolean>;
  tasks: Record<string, TaskProgress | undefined>;
  reports: Record<string, VerifyReport | undefined>;
  dataDir: string;
  hostArch: string;
  hostOs: string;
  repository: string;
  discordBuiltin: boolean;
  userName: string;
  testBuild: string | null;
  notInstalled: Record<string, boolean>;
}

export const [store, setStore] = createStore<AppStore>({
  ready: false,
  games: [],
  settings: defaultSettings,
  running: {},
  launching: {},
  tasks: {},
  reports: {},
  dataDir: "",
  hostArch: "",
  hostOs: "",
  discordBuiltin: false,
  repository: "https://github.com/setjet/starex",
  userName: "",
  testBuild: null,
  notInstalled: {},
});

export const isStoreGame = (game: Game) => !!game.source;

export const playtimeOf = (game: Game) => game.storePlaytime?.totalSecs ?? game.playtimeSecs;

export const lastPlayedOf = (game: Game): number | null =>
  Math.max(game.storePlaytime?.lastPlayed ?? 0, game.lastPlayed ?? 0) || null;

export async function startupTasks(onProgress: (share: number) => void): Promise<Game[]> {
  let added: Game[] = [];
  const tasks = [
    refreshInstallStatus(),
    syncSteamPlaytime(),
    autoImportStores().then((games) => {
      added = games;
    }),
    preloadArtwork(),
  ];
  let done = 0;
  onProgress(0);
  await Promise.all(
    tasks.map((task) =>
      task
        .catch((e) => console.warn("a startup task failed", e))
        .finally(() => onProgress(++done / tasks.length)),
    ),
  );
  return added;
}

async function preloadArtwork() {
  const urls = new Set<string>();
  const add = (path: string | null | undefined) => {
    const url = fileUrl(path);
    if (url) urls.add(url);
  };
  for (const game of store.games) {
    add(game.artwork.cover);
    add(game.artwork.icon);
  }
  const first = store.games.find((g) => g.id === selectedId()) ?? [...store.games].sort((a, b) => (lastPlayedOf(b) ?? 0) - (lastPlayedOf(a) ?? 0))[0];
  if (first) {
    add(first.artwork.banner);
    add(first.artwork.logo);
  }
  if (store.settings.backdrop === "custom") add(store.settings.backdropImage);
  await Promise.all(
    [...urls].map(
      (url) =>
        new Promise<void>((resolve) => {
          const image = new Image();
          image.onload = image.onerror = () => resolve();
          image.src = url;
          setTimeout(resolve, 4000);
        }),
    ),
  );
}

export async function syncSteamPlaytime() {
  if (!store.games.some((g) => g.source?.store === "steam")) return;
  await api.syncSteamPlaytime().catch((e) => console.warn("Steam play time not read", e));
}

export async function autoImportStores(): Promise<Game[]> {
  if (!store.settings.autoImportStores) return [];
  try {
    const added = await api.autoImportStores();
    batch(() => added.forEach(upsert));
    if (added.length > 0) void refreshInstallStatus();
    return added;
  } catch (e) {
    console.warn("automatic import failed", e);
    return [];
  }
}

export async function refreshInstallStatus() {
  if (!store.games.some(isStoreGame)) return;
  const ids = await api.storeStatus().catch(() => null);
  if (ids) setStore("notInstalled", reconcile(Object.fromEntries(ids.map((id) => [id, true]))));
}

const SELECTED_KEY = "starex.selected";

function readSelected(): string | null {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

const [selectedId, setSelectedIdRaw] = createSignal<string | null>(readSelected());
export { selectedId };

export function select(id: string | null) {
  setSelectedIdRaw(id);
  try {
    if (id) localStorage.setItem(SELECTED_KEY, id);
    else localStorage.removeItem(SELECTED_KEY);
  } catch {
  }
}

export const [query, setQuery] = createSignal("");

export type Dialog =
  | { type: "add" }
  | { type: "addFolder"; path?: string; downloaded?: boolean }
  | { type: "github" }
  | { type: "settings"; section?: SettingsSection }
  | { type: "properties"; id: string; tab?: PropertiesTab }
  | { type: "remove"; id: string }
  | { type: "saves"; id: string }
  | { type: "threats"; id: string }
  | { type: "runtimes"; id: string; runtimes: Runtime[] }
  | { type: "update" }
  | { type: "changelog" }
  | { type: "welcome" }
  | { type: "import"; store: Store }
  | { type: "modCrash"; id: string; suspects: ModSuspect[] }
  | { type: "move"; id: string; fromSettings?: boolean }
  | { type: "palette" };

export const [bigPicture, setBigPicture] = createSignal(false);

export type PropertiesTab = "general" | "launch" | "saves" | "artwork";

export const [savesVersion, setSavesVersion] = createSignal(0);

const [scanReports, setScanReports] = createStore<Record<string, ScanReport | undefined>>({});
export { scanReports };

export type SettingsSection = "general" | "appearance" | "games" | "storage" | "integrations" | "updates" | "about" | "testing";

export const [dialog, setDialog] = createSignal<Dialog | null>(null);

export const [contextMenu, setContextMenu] = createSignal<{ gameId: string; x: number; y: number } | null>(null);

export function openContextMenu(gameId: string, e: MouseEvent) {
  e.preventDefault();
  setContextMenu({ gameId, x: e.clientX, y: e.clientY });
}

export const selectedGame = createMemo(() => store.games.find((g) => g.id === selectedId()) ?? null);

const HIDDEN_KEY = "starex.showHidden";

function readShowHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

const [showHidden, setShowHiddenRaw] = createSignal(readShowHidden());
export { showHidden };

export function setShowHidden(show: boolean) {
  setShowHiddenRaw(show);
  try {
    localStorage.setItem(HIDDEN_KEY, show ? "1" : "0");
  } catch {
  }
}

export const visibleGames = createMemo(() => {
  const q = query().trim().toLowerCase();
  const list = store.games.filter((g) => (showHidden() || !g.hidden) && (!q || g.name.toLowerCase().includes(q)));
  const sort = store.settings.librarySort;
  const sizes = new Map(sort === "size" ? (storageOverview()?.games ?? []).map((s) => [s.gameId, s.bytes]) : []);
  return [...list].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    if (sort === "size") return (sizes.get(b.id) ?? -1) - (sizes.get(a.id) ?? -1) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    if (sort === "name") return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    if (sort === "playtime") return playtimeOf(b) - playtimeOf(a) || a.name.localeCompare(b.name);
    return (lastPlayedOf(b) ?? b.addedAt) - (lastPlayedOf(a) ?? a.addedAt);
  });
});

const [startHidden, setStartHidden] = createSignal(false);
export { startHidden };

export async function init() {
  const [boot] = await Promise.all([api.bootstrap(), loadVersion()]);
  await setLanguage(boot.settings.language);
  setStartHidden(boot.startHidden);
  batch(() => {
    setStore({
      ready: true,
      games: boot.games,
      settings: boot.settings,
      running: Object.fromEntries(boot.running.map((r) => [r.gameId, r.startedAt])),
      dataDir: boot.dataDir,
      hostArch: boot.hostArch,
      hostOs: boot.hostOs,
      discordBuiltin: boot.discordBuiltin,
      repository: boot.repository,
      userName: boot.userName,
      testBuild: boot.testBuild ?? null,
    });
    if (selectedId() && !boot.games.some((g) => g.id === selectedId())) select(null);
  });

  await Promise.all([
    events.gameUpdated(upsert),
    events.taskProgress((p) => {
      const task: string = p.task;
      if (task === "move" || task === "cleanup") setMoveProgress(p.done ? null : (p as unknown as MoveProgress));
      else setStore("tasks", p.gameId, p.done ? undefined : p);
    }),
    events.scanFinished(onScanFinished),
    events.playRequest(playFromShortcut),
    events.modsCrash((c) => {
      if (!dialog()) setDialog({ type: "modCrash", id: c.gameId, suspects: c.suspects });
    }),
    events.session((e) => {
      if (e.state === "running") {
        setStore("running", e.gameId, e.startedAt);
        setStore("launching", e.gameId, false);
        return;
      }
      setStore(
        "running",
        produce((r) => {
          delete r[e.gameId];
        }),
      );
      if (e.game) upsert(e.game);
      setSavesVersion((v) => v + 1);
      if (e.game?.source?.store === "steam") setTimeout(() => void syncSteamPlaytime(), 90_000);
      if (e.test) return;
      const name = e.game?.name ?? t("store.theGame");
      if (e.exitHint) {
        toast(t("store.stoppedWithError", { name }), { tone: "warning", detail: backendText(e.exitHint), duration: 9000 });
      } else if (e.seconds < 10 && e.exitCode !== null && e.exitCode !== 0) {
        toast(t("store.closedRightAway", { name }), {
          tone: "warning",
          detail: t("store.exitedWithCode", { code: String(e.exitCode) }),
        });
      } else if (e.seconds >= 60) {
        toast(t("store.youPlayed", { name, time: playtime(e.seconds) }), { detail: sessionSummary(e.game) });
      }
    }),
  ]);

  window.addEventListener("focus", () => void refreshInstallStatus());

  const requested = await api.takeLaunchRequest().catch(() => null);
  if (requested) playFromShortcut(requested);

  if (!import.meta.env.DEV && !store.testBuild) {
    setTimeout(() => void checkForUpdates(false, store.settings.autoDownloadUpdates), 3000);
  }
}

function sessionSummary(game: Game | null): string | undefined {
  if (!game) return undefined;
  const weekAgo = Date.now() / 1000 - 7 * 86400;
  const week = game.history.filter((s) => s.start >= weekAgo).reduce((sum, s) => sum + (s.end - s.start), 0);
  return t("store.sessionSummary", { total: playtime(playtimeOf(game)), week: playtime(week) });
}

function upsert(game: Game) {
  const index = store.games.findIndex((g) => g.id === game.id);
  if (index === -1) setStore("games", (list) => [...list, game]);
  else setStore("games", index, reconcile(game));
}

async function atLeast<T>(work: Promise<T>, ms = 600): Promise<T> {
  const [result] = await Promise.all([work, new Promise((r) => setTimeout(r, ms))]);
  return result;
}

let lastPlayRequest = { id: "", at: 0 };

function playFromShortcut(id: string) {
  const now = Date.now();
  if (lastPlayRequest.id === id && now - lastPlayRequest.at < 3000) return;
  lastPlayRequest = { id, at: now };
  if (!store.games.some((g) => g.id === id)) {
    toast(t("store.notInLibrary"), { tone: "warning" });
    return;
  }
  select(id);
  void launch(id);
}

export async function launch(id: string, skip: { threats?: boolean; runtimes?: boolean } = {}) {
  if (store.launching[id] || store.running[id]) return;
  const game = store.games.find((g) => g.id === id);
  if (!skip.threats && game?.lastScan?.status === "threats") {
    if (movingGame()) toast(t("move.popupWait"), { tone: "warning" });
    else setDialog({ type: "threats", id });
    return;
  }
  if (!skip.runtimes && store.hostOs === "windows") {
    const missing = await missingRuntimes(id);
    if (missing.length > 0) {
      if (movingGame()) toast(t("move.popupWait"), { tone: "warning" });
      else setDialog({ type: "runtimes", id, runtimes: missing });
      return;
    }
  }
  setStore("launching", id, true);
  try {
    await api.launch(id);
  } catch (e) {
    toast(t("store.couldNotStart"), { tone: "danger", detail: errorText(e) });
  } finally {
    setStore("launching", id, false);
  }
}

export async function missingRuntimes(id: string): Promise<Runtime[]> {
  try {
    return (await api.checkRuntimes(id)).filter((r) => !r.installed);
  } catch {
    return [];
  }
}

export async function createShortcut(id: string, place: "desktop" | "startMenu") {
  try {
    await api.createShortcut(id, place);
    toast(place === "desktop" ? t("store.desktopShortcut") : t("store.startMenu"), {
      tone: "success",
      detail: t("store.shortcutDetail"),
    });
  } catch (e) {
    toast(t("store.shortcutFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function setOffline(id: string, offline: boolean) {
  try {
    upsert(await api.setOffline(id, offline));
    toast(offline ? t("store.offlineOn") : t("store.offlineOff"), {
      tone: "success",
      detail: offline ? t("store.offlineDetail") : undefined,
    });
  } catch (e) {
    toast(t("store.offlineFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function copyLaunchLink(id: string) {
  try {
    const link = await api.launchLink(id);
    await navigator.clipboard.writeText(link);
    toast(t("store.linkCopied"), { tone: "success", detail: link });
  } catch (e) {
    toast(t("store.linkFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function stop(id: string) {
  try {
    await api.stop(id);
  } catch (e) {
    toast(t("store.stopFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function verify(id: string, mode: VerifyMode) {
  setStore("tasks", id, { gameId: id, task: "verify", progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 } });
  try {
    const report = await atLeast(api.verify(id, mode));
    setStore("reports", id, report);
    if (report.cancelled) toast(t("store.verifyCancelled"));
    else if (report.status === "fail") toast(t("store.problemsFound"), { tone: "danger", detail: firstProblem(report) });
    else if (report.status === "warn") toast(t("store.verifiedWarnings"), { tone: "warning", detail: firstProblem(report) });
    else {
      const what = report.filesChecked > 0 ? tn("count.file", report.filesChecked) : t("store.executable");
      toast(t("store.allGood"), { tone: "success", detail: t("store.verifiedIn", { what, time: duration(report.durationMs) }) });
    }
    return report;
  } catch (e) {
    toast(t("store.verifyFailed"), { tone: "danger", detail: errorText(e) });
    return null;
  } finally {
    setStore("tasks", id, undefined);
  }
}

export async function recordBaseline(id: string) {
  setStore("tasks", id, { gameId: id, task: "baseline", progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 } });
  try {
    const info = await atLeast(api.createBaseline(id));
    if (info) toast(t("store.baselineRecorded"), { tone: "success", detail: t("store.baselineDetail", { files: tn("count.file", info.files) }) });
    else toast(t("store.baselineCancelled"));
    return info;
  } catch (e) {
    toast(t("store.baselineFailed"), { tone: "danger", detail: errorText(e) });
    return null;
  } finally {
    setStore("tasks", id, undefined);
  }
}

export async function scan(id: string) {
  setStore("tasks", id, { gameId: id, task: "scan", progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 } });
  try {
    await atLeast(api.scanGame(id));
  } catch (e) {
    toast(t("store.scanFailed"), { tone: "danger", detail: errorText(e) });
  } finally {
    setStore("tasks", id, undefined);
  }
}

function onScanFinished(report: ScanReport) {
  setScanReports(report.gameId, report);
  const name = store.games.find((g) => g.id === report.gameId)?.name ?? t("store.thisGame");
  if (report.status === "threats") {
    toast(t("store.threatsIn", { name }), {
      tone: "danger",
      detail: t("store.threatsDetail", { files: tn("count.file", report.threats.length), engine: report.engine }),
      duration: 10000,
    });
  } else if (report.status === "clean") {
    toast(t("store.noThreats"), { tone: "success", detail: t("store.scannedDetail", { name, files: tn("count.programFile", report.filesScanned) }) });
  } else if (report.status === "unavailable") {
    toast(t("store.scanUnavailable"), { tone: "warning", detail: report.message ? backendText(report.message) : undefined });
  }
}

export async function backupSaves(id: string) {
  try {
    const backup = await api.backupSaves(id);
    setSavesVersion((v) => v + 1);
    if (backup) toast(t("store.savesBackedUp"), { tone: "success", detail: t("store.copied", { files: tn("count.file", backup.files) }) });
    else toast(t("store.nothingToBackUp"), { detail: t("store.saveFolderEmpty") });
  } catch (e) {
    toast(t("store.backupFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export const [saveSync, setSaveSync] = createSignal<SyncStatus | null>(null);
export const [syncing, setSyncing] = createSignal(false);

export async function syncSaves(manual = false) {
  if (!store.settings.cloudBackupDir || syncing()) return;
  setSyncing(true);
  try {
    const status = await api.syncSaves();
    setSaveSync(status);
    if (!status) return;
    if (status.pulled > 0) setSavesVersion((v) => v + 1);
    if (status.error) {
      if (manual) toast(t("sync.failed"), { tone: "warning", detail: backendText(status.error) });
    } else if (status.pulled > 0) {
      toast(t("sync.arrived"), { tone: "success", detail: t("sync.arrivedDetail") });
    }
  } catch (e) {
    if (manual) toast(t("sync.failed"), { tone: "warning", detail: errorText(e) });
  } finally {
    setSyncing(false);
  }
}

export const [storageOverview, setStorageOverview] = createSignal<StorageOverview | null>(null);
export const [moveProgress, setMoveProgress] = createSignal<MoveProgress | null>(null);

export async function refreshStorage() {
  try {
    setStorageOverview(await api.storageOverview());
  } catch (e) {
    console.warn("storage not measured", e);
  }
}

createEffect(
  on([() => store.settings.librarySort, () => store.games.length], ([sort]) => {
    if (sort === "size") void refreshStorage();
  }),
);

const [movingGame, setMovingGame] = createSignal<string | null>(null);

export async function moveGame(id: string, parent: string) {
  setMovingGame(id);
  try {
    const done = await api.moveGame(id, parent);
    upsert(done.game);
    toast(t("move.done", { name: done.game.name }), {
      tone: done.leftover ? "warning" : "success",
      detail: done.leftover ? t("move.leftover") : done.game.installDir,
    });
    void refreshStorage();
    return done;
  } finally {
    setMovingGame(null);
  }
}

export async function restoreSaves(id: string, backupId: string) {
  try {
    await api.restoreSaves(id, backupId);
    setSavesVersion((v) => v + 1);
    toast(t("store.savesRestored"), { tone: "success", detail: t("store.savesRestoredDetail") });
    return true;
  } catch (e) {
    toast(t("store.restoreFailed"), { tone: "danger", detail: errorText(e) });
    return false;
  }
}

export async function cancelTask(id: string) {
  await api.cancelTask(id).catch(() => undefined);
}

export async function patchGame(id: string, patch: Parameters<typeof api.updateGame>[1]) {
  try {
    const game = await api.updateGame(id, patch);
    upsert(game);
    return game;
  } catch (e) {
    toast(t("store.saveFailed"), { tone: "danger", detail: errorText(e) });
    return null;
  }
}

export async function setGameMods(id: string, on: boolean) {
  try {
    upsert(await api.setModsEnabled(id, on));
    return true;
  } catch (e) {
    toast(on ? t("store.modsOnFailed") : t("store.modsOffFailed"), { tone: "warning", detail: errorText(e) });
    return false;
  }
}

export async function addGame(...args: Parameters<typeof api.addGame>) {
  const game = await api.addGame(...args);
  upsert(game);
  select(game.id);
  return game;
}

export async function importGame(found: FoundGame): Promise<Game> {
  const { inLibrary: _, ...game } = found;
  const [added] = await api.importGames([game]);
  if (!added) throw new Error(t("store.couldNotBeAdded", { name: found.name }));
  upsert(added);
  return added;
}

export async function removeGame(id: string, deleteFiles = false) {
  const game = store.games.find((g) => g.id === id);
  try {
    await api.removeGame(id, deleteFiles);
    batch(() => {
      setStore("games", (list) => list.filter((g) => g.id !== id));
      if (selectedId() === id) select(null);
    });
    toast(t("store.removed", { name: game?.name ?? t("store.game") }), {
      detail: deleteFiles ? t(store.hostOs === "windows" ? "store.removedRecycled" : "store.removedDeleted") : t("store.removedDetail"),
    });
  } catch (e) {
    toast(t("store.removeFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function setArtwork(id: string, kind: Parameters<typeof api.setArtwork>[1], source: string | null) {
  try {
    upsert(await api.setArtwork(id, kind, source));
  } catch (e) {
    toast(t("store.artworkFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function fetchArtwork(id: string, overwrite: boolean) {
  try {
    upsert(await api.fetchArtwork(id, overwrite));
    toast(t("store.artworkUpdated"), { tone: "success" });
  } catch (e) {
    toast(t("store.noArtwork"), { tone: "warning", detail: errorText(e) });
  }
}

export async function setBackdropImage(source: string) {
  try {
    setStore("settings", await api.setBackdropImage(source));
  } catch (e) {
    toast(t("store.imageFailed"), { tone: "danger", detail: errorText(e) });
  }
}

export async function saveSettings(patch: Partial<Settings>) {
  const previous = store.settings;
  const next = { ...previous, ...patch };
  setStore("settings", next);
  try {
    setStore("settings", await api.saveSettings(next));
  } catch (e) {
    setStore("settings", previous);
    toast(t("store.settingsFailed"), { tone: "danger", detail: errorText(e) });
  }
}

function firstProblem(report: VerifyReport): string | undefined {
  const detail = report.checks.find((c) => c.status === "fail")?.detail ?? report.checks.find((c) => c.status === "warn")?.detail;
  return detail === undefined ? undefined : backendText(detail);
}
