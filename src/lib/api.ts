import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ArtworkKind,
  BaselineInfo,
  Bootstrap,
  FolderInspection,
  Game,
  GamePatch,
  SessionEvent,
  Settings,
  TaskProgress,
  VerifyMode,
  VerifyReport,
  Artwork,
  SaveBackup,
  SaveLocation,
  ScanReport,
  ScanSummary,
  Runtime,
  Release,
  FoundGame,
  GithubRelease,
  Store,
  SteamAccount,
  NewsItem,
  Achievements,
  ModEntry,
  ModSuspect,
  ModTest,
  VersionBlock,
  StorageOverview,
  MovePlan,
  MoveDone,
  SyncStatus,
} from "./types";
import { backendText } from "./backendText";
import { t } from "./i18n";

export const api = {
  bootstrap: () => invoke<Bootstrap>("bootstrap"),
  inspectFolder: (path: string) => invoke<FolderInspection>("inspect_folder", { path }),
  addGame: (
    game: { name: string; installDir: string; executable: string; launchArgs: string },
    detected: Artwork | null,
    scan: ScanSummary | null,
  ) => invoke<Game>("add_game", { game, detected, scan }),
  scanFolder: (path: string, taskId: string) => invoke<ScanReport>("scan_folder", { path, taskId }),
  updateGame: (id: string, patch: GamePatch) => invoke<Game>("update_game", { id, patch }),
  removeGame: (id: string, deleteFiles = false) => invoke<void>("remove_game", { id, deleteFiles }),
  setArtwork: (id: string, kind: ArtworkKind, source: string | null) =>
    invoke<Game>("set_artwork", { id, kind, source }),
  fetchArtwork: (id: string, overwrite: boolean) => invoke<Game>("fetch_artwork", { id, overwrite }),
  launch: (id: string) => invoke<number>("launch_game", { id }),
  stop: (id: string) => invoke<void>("stop_game", { id }),
  verify: (id: string, mode: VerifyMode) => invoke<VerifyReport>("verify_game", { id, mode }),
  createBaseline: (id: string) => invoke<BaselineInfo | null>("create_baseline", { id }),
  deleteBaseline: (id: string) => invoke<void>("delete_baseline", { id }),
  baselineInfo: (id: string) => invoke<BaselineInfo | null>("baseline_info", { id }),
  cancelTask: (id: string) => invoke<void>("cancel_task", { id }),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),
  reveal: (id: string, target: "folder" | "executable" | "saves") => invoke<void>("reveal", { id, target }),
  scanGame: (id: string) => invoke<ScanReport>("scan_game", { id }),
  suggestSaveLocations: (id: string) => invoke<SaveLocation[]>("suggest_save_locations", { id }),
  listSaveBackups: (id: string) => invoke<SaveBackup[]>("list_save_backups", { id }),
  backupSaves: (id: string) => invoke<SaveBackup | null>("backup_saves", { id }),
  restoreSaves: (id: string, backupId: string) => invoke<void>("restore_saves", { id, backupId }),
  checkRuntimes: (id: string) => invoke<Runtime[]>("check_runtimes", { id }),
  installRuntime: (id: string, runtimeId: string) => invoke<void>("install_runtime", { id, runtimeId }),
  createShortcut: (id: string, place: "desktop" | "startMenu") => invoke<string>("create_shortcut", { id, place }),
  launchLink: (id: string) => invoke<string>("launch_link", { id }),
  takeLaunchRequest: () => invoke<string | null>("take_launch_request"),
  setBackdropImage: (source: string) => invoke<Settings>("set_backdrop_image", { source }),
  setOffline: (id: string, offline: boolean) => invoke<Game>("set_offline", { id, offline }),
  openDataDir: () => invoke<void>("open_data_dir"),
  storageOverview: () => invoke<StorageOverview>("storage_overview"),
  movePlan: (id: string, parent: string) => invoke<MovePlan>("move_plan", { id, parent }),
  moveGame: (id: string, parent: string) => invoke<MoveDone>("move_game", { id, parent }),
  syncSaves: () => invoke<SyncStatus | null>("sync_saves"),
  saveSyncStatus: () => invoke<SyncStatus | null>("save_sync_status"),
  openLink: (url: string) => invoke<void>("open_link", { url }),
  fetchChangelog: () => invoke<Release[]>("fetch_changelog"),
  scanStores: (store?: Store) => invoke<FoundGame[]>("scan_stores", { store: store ?? null }),
  storeStatus: () => invoke<string[]>("store_status"),
  syncSteamPlaytime: () => invoke<number>("sync_steam_playtime"),
  autoImportStores: () => invoke<Game[]>("auto_import_stores"),
  importGames: (games: Omit<FoundGame, "inLibrary">[]) => invoke<Game[]>("import_games", { games }),
  steamAccount: () => invoke<SteamAccount | null>("steam_account"),
  steamNews: (id: string) => invoke<NewsItem[]>("steam_news", { id }),
  steamAchievements: (id: string) => invoke<Achievements>("steam_achievements", { id }),
  openSteamNews: (id: string, gid: string) => invoke<void>("open_steam_news", { id, gid }),
  listMods: (id: string) => invoke<ModEntry[]>("list_mods", { id }),
  addMod: (id: string, path: string) => invoke<ModEntry[]>("add_mod", { id, path }),
  setModEnabled: (id: string, modId: string, enabled: boolean) =>
    invoke<ModEntry[]>("set_mod_enabled", { id, modId, enabled }),
  moveMod: (id: string, modId: string, step: -1 | 1) => invoke<ModEntry[]>("move_mod", { id, modId, step }),
  removeMod: (id: string, modId: string) => invoke<ModEntry[]>("remove_mod", { id, modId }),
  revealMod: (id: string, modId: string) => invoke<void>("reveal_mod", { id, modId }),
  modAntiCheat: (id: string) => invoke<string | null>("mod_anti_cheat", { id }),
  confirmMod: (id: string, modId: string) => invoke<ModEntry[]>("confirm_mod", { id, modId }),
  testMods: (id: string) => invoke<ModTest>("test_mods", { id }),
  setModsEnabled: (id: string, enabled: boolean) => invoke<Game>("set_mods_enabled", { id, enabled }),
  versionPolicy: () => invoke<VersionBlock | null>("version_policy"),
  checkVersionPolicy: () => invoke<VersionBlock | null>("check_version_policy"),
  installRequiredUpdate: () => invoke<void>("install_required_update"),
  githubLookup: (link: string) => invoke<GithubRelease>("github_lookup", { link }),
  githubInstall: (job: { owner: string; repo: string; tag: string; asset: string; size: number; folder: string; taskId: string }) =>
    invoke<string>("github_install", job),
  githubDiscard: (folder: string) => invoke<void>("github_discard", { folder }),
};

export const events = {
  session: (handler: (e: SessionEvent) => void): Promise<UnlistenFn> =>
    listen<SessionEvent>("starex://session", (e) => handler(e.payload)),
  gameUpdated: (handler: (g: Game) => void): Promise<UnlistenFn> =>
    listen<Game>("starex://game-updated", (e) => handler(e.payload)),
  playRequest: (handler: (gameId: string) => void): Promise<UnlistenFn> =>
    listen<string>("starex://play-request", (e) => handler(e.payload)),
  scanFinished: (handler: (r: ScanReport) => void): Promise<UnlistenFn> =>
    listen<ScanReport>("starex://scan-finished", (e) => handler(e.payload)),
  taskProgress: (handler: (p: TaskProgress) => void): Promise<UnlistenFn> =>
    listen<TaskProgress>("starex://task-progress", (e) => handler(e.payload)),
  versionPolicy: (handler: (b: VersionBlock | null) => void): Promise<UnlistenFn> =>
    listen<VersionBlock | null>("starex://version-policy", (e) => handler(e.payload)),
  updateProgress: (handler: (p: { received: number; total: number | null }) => void): Promise<UnlistenFn> =>
    listen<{ received: number; total: number | null }>("starex://update-progress", (e) => handler(e.payload)),
  modsCrash: (handler: (c: { gameId: string; suspects: ModSuspect[] }) => void): Promise<UnlistenFn> =>
    listen<{ gameId: string; suspects: ModSuspect[] }>("starex://mods-crash", (e) => handler(e.payload)),
};

export function fileUrl(path: string | null | undefined): string | undefined {
  return path ? convertFileSrc(path) : undefined;
}

export function errorRaw(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return t("error.generic");
}

export function errorText(error: unknown): string {
  return backendText(errorRaw(error));
}
