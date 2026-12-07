import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Game, ModEntry, Settings, VerifyReport } from "../lib/types";

const now = Math.floor(Date.now() / 1000);
const day = 86400;

function game(id: string, name: string, extra: Partial<Game>): Game {
  return {
    id,
    name,
    installDir: `D:\\Games\\${name.replace(/\W+/g, "")}`,
    executable: `D:\\Games\\${name.replace(/\W+/g, "")}\\${name.replace(/\W+/g, "")}.exe`,
    launchArgs: "",
    workingDir: null,
    env: [],
    artwork: { banner: null, cover: null, logo: null, icon: null },
    favorite: false,
    addedAt: now - 40 * day,
    lastPlayed: null,
    playtimeSecs: 0,
    sessions: 0,
    lastVerification: null,
    saveDir: null,
    backupSaves: true,
    lastScan: null,
    tags: [],
    hidden: false,
    history: [],
    profiles: [],
    activeProfile: null,
    showOnDiscord: true,
    offline: false,
    source: null,
    storePlaytime: null,
    runAsAdmin: false,
    preLaunch: "",
    modsEnabled: false,
    notes: "",
    ...extra,
  };
}

function demoHistory() {
  const sessions: { start: number; end: number }[] = [];
  const lengths = [0, 1.6, 0.7, 0, 2.4, 1.1, 3.2, 0.5, 0, 1.9, 2.7, 0, 1.3, 0.8];
  lengths.forEach((hours, i) => {
    if (hours === 0) return;
    const start = now - (13 - i) * day - 20 * 3600 + 18 * 3600;
    sessions.push({ start, end: start + Math.round(hours * 3600) });
  });
  return sessions;
}

const games: Game[] = [
  game("nebula", "Nebula Drift", {
    favorite: true,
    source: { store: "steam", id: "4000" },
    storePlaytime: { totalSecs: 182 * 3600 + 40 * 60, recentSecs: 6 * 3600 + 15 * 60, lastPlayed: now - 2 * 3600, updatedAt: now },
    lastPlayed: now - 2 * 3600,
    playtimeSecs: 51_720,
    sessions: 23,
    launchArgs: "-dx12 -windowed",
    saveDir: "C:/Users/you/Saved Games/Nebula Drift",
    lastScan: { at: now - 3 * day, status: "clean", threats: 0, filesScanned: 38 },
    tags: ["Ported", "Sci-fi"],
    history: demoHistory(),
    profiles: [
      { id: "dx11", name: "DX11", launchArgs: "-dx11", executable: null, env: [] },
      { id: "modded", name: "Modded", launchArgs: "-dx12 -mods", executable: null, env: [] },
    ],
    activeProfile: "dx11",
    lastVerification: { at: now - 3 * 3600, mode: "full", status: "pass", filesChecked: 4_812, missing: 0, modified: 0, durationMs: 6_400 },
  }),
  game("hollow", "Hollow Meridian", { lastPlayed: now - 3 * day, playtimeSecs: 9_300, sessions: 6 }),
  game("ember", "Ember & Ash", {
    modsEnabled: true,
    tags: ["Ported"],
    lastPlayed: now - 9 * day,
    playtimeSecs: 132_000,
    sessions: 71,
    lastVerification: { at: now - 9 * day, mode: "quick", status: "warn", filesChecked: 1_220, missing: 0, modified: 2, durationMs: 380 },
  }),
  game("signal", "Signal Lost", { playtimeSecs: 0 }),
  game("tidal", "Tidal Engine", { lastPlayed: now - 30 * day, playtimeSecs: 4_100, sessions: 3 }),
  game("orbit", "Orbit Kitchen", { lastPlayed: now - 65 * day, playtimeSecs: 22_000, sessions: 14 }),
  game("paper", "Paper Kingdoms", { playtimeSecs: 600, sessions: 1, lastPlayed: now - 120 * day }),
];

let settings: Settings = {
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type DemoMod = Omit<ModEntry, "overrides" | "overriddenBy" | "replaces" | "warnings" | "lastLaunch"> & {
  paths: string[];
  replacesGame: number;
  warnings?: ModEntry["warnings"];
  lastLaunch?: ModEntry["lastLaunch"];
};
const demoMods: Record<string, DemoMod[]> = {
  ember: [
    { id: "m1", name: "BepInEx 5", kind: "loader", enabled: true, addedAt: now - 6 * day, target: "", files: 14, bytes: 1_200_000, scan: { at: now - 6 * day, status: "clean", threats: 0, filesScanned: 9 }, paths: ["winhttp.dll", "bepinex/core/bepinex.dll"], replacesGame: 0 },
    { id: "m2", name: "Better HUD", kind: "bepinex", enabled: true, addedAt: now - 5 * day, target: "BepInEx/plugins/Better HUD", files: 3, bytes: 240_000, scan: { at: now - 5 * day, status: "clean", threats: 0, filesScanned: 1 }, paths: ["ui/hud.bundle", "ui/fonts.bundle", "betterhud.dll"], replacesGame: 0, lastLaunch: { at: now - day, outcome: "worked", detail: null } },
    { id: "m3", name: "Ember HD Textures", kind: "files", enabled: true, addedAt: now - 2 * day, target: "", files: 812, bytes: 3_400_000_000, scan: { at: now - 2 * day, status: "clean", threats: 0, filesScanned: 0 }, paths: ["ui/hud.bundle", "textures/a.dds"], replacesGame: 640, warnings: [{ kind: "gameUpdated", message: "The game changed since this mod was added. It may need an update." }] },
    { id: "m4", name: "Free Camera", kind: "bepinex", enabled: false, warnings: [{ kind: "wrongBuild", message: "This is a Mono game, but the plugin needs BepInEx for IL2CPP games." }], addedAt: now - day, target: "BepInEx/plugins/Free Camera", files: 1, bytes: 48_000, scan: { at: now - day, status: "clean", threats: 0, filesScanned: 1 }, paths: ["freecam.dll"], replacesGame: 0 },
  ],
};

function modOverview(gameId: string): ModEntry[] {
  const list = demoMods[gameId] ?? [];
  const owner = new Map<string, string[]>();
  for (const m of list.filter((m) => m.enabled)) for (const p of m.paths) owner.set(p, [...(owner.get(p) ?? []), m.id]);
  return list.map(({ paths: _, replacesGame, warnings, lastLaunch, ...m }) => {
    const overrides: ModEntry["overrides"] = [];
    const overriddenBy: ModEntry["overriddenBy"] = [];
    for (const ids of owner.values()) {
      if (ids.length < 2) continue;
      const winner = ids[ids.length - 1] ?? "";
      const add = (to: ModEntry["overrides"], other: string) => {
        const name = list.find((x) => x.id === other)?.name ?? "";
        const found = to.find((o) => o.modId === other);
        if (found) found.files++;
        else to.push({ modId: other, name, files: 1 });
      };
      if (winner === m.id) ids.slice(0, -1).forEach((l) => add(overrides, l));
      else if (ids.includes(m.id)) add(overriddenBy, winner);
    }
    return { ...m, overrides, overriddenBy, replaces: m.enabled ? replacesGame : 0, warnings: warnings ?? [], lastLaunch: lastLaunch ?? null };
  });
}

function report(id: string, mode: "quick" | "full"): VerifyReport {
  return {
    gameId: id,
    mode,
    status: "pass",
    checks: [
      { id: "folder", title: "Game folder", detail: `D:\\Games\\${id}`, status: "pass" },
      { id: "executable", title: "Executable", detail: "NebulaDrift.exe · 64-bit x64", status: "pass" },
      { id: "files", title: "Game files", detail: "All 4,812 files are present and intact, checked against your baseline.", status: "pass" },
    ],
    issues: [],
    manifestSource: "baseline",
    filesChecked: 4812,
    bytesChecked: 68_000_000_000,
    missing: 0,
    modified: 0,
    modded: 0,
    durationMs: mode === "full" ? 6400 : 310,
    cancelled: false,
    at: Math.floor(Date.now() / 1000),
  };
}

const demoDrives = [
  { mount: "C:\\", name: "Local Disk (C:)", total: 511_000_000_000, free: 148_000_000_000 },
  { mount: "D:\\", name: "Games (D:)", total: 1_000_000_000_000, free: 386_000_000_000 },
];

const demoSizes: Record<string, number> = { nebula: 68_400_000_000 };

export function installDemo() {
  mockWindows("main");
  mockIPC(
    async (cmd, raw) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      const id = args.id as string;
      switch (cmd) {
        case "bootstrap":
          return { games, settings, running: [], dataDir: "C:\\Users\\you\\AppData\\Roaming\\Starex", hostArch: "x86_64", hostOs: "windows", startHidden: false, discordBuiltin: false, repository: "https://github.com/setjet/starex", userName: "Alex", testBuild: null };
        case "save_settings":
          settings = args.settings as Settings;
          return settings;
        case "update_game": {
          const g = games.find((x) => x.id === id);
          if (g) Object.assign(g, args.patch);
          return g;
        }
        case "baseline_info":
          return id === "nebula" ? { files: 4812, totalBytes: 68_000_000_000, generatedAt: now - 12 * day, shipped: false } : null;
        case "launch_game":
          await sleep(700);
          void emit("starex://session", { state: "running", gameId: id, startedAt: Math.floor(Date.now() / 1000) });
          return Math.floor(Date.now() / 1000);
        case "stop_game":
          void emit("starex://session", { state: "exited", gameId: id, seconds: 75, exitCode: 0, game: games.find((g) => g.id === id) });
          return null;
        case "verify_game": {
          for (let i = 1; i <= 10; i++) {
            await sleep(120);
            void emit("starex://task-progress", {
              gameId: id,
              task: "verify",
              progress: { doneFiles: i * 481, totalFiles: 4812, doneBytes: i * 6.8e9, totalBytes: 6.8e10 },
            });
          }
          return report(id, args.mode as "quick" | "full");
        }
        case "scan_game": {
          for (let i = 1; i <= 6; i++) {
            await sleep(150);
            void emit("starex://task-progress", {
              gameId: id,
              task: "scan",
              progress: { doneFiles: i * 6, totalFiles: 38, doneBytes: i * 4e7, totalBytes: 2.4e8 },
            });
          }
          const scanned = {
            gameId: id,
            status: "clean",
            engine: "Windows antivirus (AMSI)",
            filesScanned: 38,
            bytesScanned: 2.4e8,
            skipped: 0,
            threats: [],
            message: null,
            durationMs: 900,
            at: Math.floor(Date.now() / 1000),
          };
          const g = games.find((x) => x.id === id);
          if (g) g.lastScan = { at: scanned.at, status: "clean", threats: 0, filesScanned: 38 };
          if (g) void emit("starex://game-updated", g);
          void emit("starex://scan-finished", scanned);
          return scanned;
        }
        case "list_save_backups":
          return id === "nebula"
            ? [
                { id: "2", at: now - 2 * 3600, reason: "afterSession", files: 6, bytes: 2_400_000, device: "LIVING-ROOM-PC" },
                { id: "1", at: now - 3 * day, reason: "beforeLaunch", files: 5, bytes: 2_100_000, device: null },
              ]
            : [];
        case "suggest_save_locations":
          return [{ path: "C:/Users/you/Saved Games/Nebula Drift", files: 6, modified: now - 2 * 3600 }];
        case "backup_saves":
          return { id: "3", at: Math.floor(Date.now() / 1000), reason: "manual", files: 6, bytes: 2_400_000, device: null };
        case "restore_saves":
          await sleep(400);
          return null;
        case "set_offline": {
          await sleep(600);
          const g = games.find((x) => x.id === id);
          if (g) g.offline = args.offline as boolean;
          return g;
        }
        case "check_runtimes":
          return id === "ember"
            ? [
                {
                  id: "vc2015-x64",
                  name: "Visual C++ 2015–2022 (x64)",
                  missing: ["vcruntime140.dll", "msvcp140.dll"],
                  installed: false,
                  installer: "D:/Games/EmberAsh/_CommonRedist/vcredist/2022/VC_redist.x64.exe",
                  download: "https://aka.ms/vs/17/release/vc_redist.x64.exe",
                },
                {
                  id: "directx",
                  name: "DirectX End-User Runtime (June 2010)",
                  missing: ["d3dx9_43.dll"],
                  installed: false,
                  installer: null,
                  download: "https://www.microsoft.com/en-us/download/details.aspx?id=35",
                },
              ]
            : [];
        case "fetch_changelog":
          await sleep(700);
          return [
            {
              version: "0.2.0",
              name: "v0.2.0",
              notes:
                "## [0.2.0](https://github.com/setjet/starex/compare/v0.1.0...v0.2.0) (2026-11-20)\n\n\n### Features\n\n* **settings:** changelog popup with release notes from GitHub ([#14](https://github.com/setjet/starex/issues/14)) ([a1b2c3d](https://github.com/setjet/starex/commit/a1b2c3d))\n* **library:** sort games by play time ([#12](https://github.com/setjet/starex/issues/12)) ([b2c3d4e](https://github.com/setjet/starex/commit/b2c3d4e))\n\n### Bug Fixes\n\n* toasts no longer stack behind open dialogs ([#13](https://github.com/setjet/starex/issues/13)) ([c3d4e5f](https://github.com/setjet/starex/commit/c3d4e5f))\n",
              url: "https://github.com/setjet/starex/releases/tag/v0.2.0",
              publishedAt: "2026-11-20T12:00:00Z",
              prerelease: false,
            },
            {
              version: "0.1.0",
              name: "v0.1.0",
              notes:
                "## 0.1.0 (2026-11-01)\n\n\n### Features\n\n* initial release of Starex ([f2918f3](https://github.com/setjet/starex/commit/f2918f3))\n",
              url: "https://github.com/setjet/starex/releases/tag/v0.1.0",
              publishedAt: "2026-11-01T12:00:00Z",
              prerelease: false,
            },
          ];
        case "scan_stores":
          await sleep(900);
          return [
            ["steam", "220", "Half Light 2", false],
            ["steam", "4000", "Nebula Drift", true],
            ["steam", "4100", "Copper Coast", false],
            ["steam", "4200", "Lantern Keep", false],
            ["steam", "4300", "Velvet Circuit", false],
            ["epic", "ns:item:quail", "Quiet Harbor", false],
            ["epic", "ns:item:moss", "Mossbound", false],
            ["gog", "1207658924", "The Long Road", false],
            ["xbox", "Starfall", "Starfall", false],
          ]
            .filter(([store]) => !args.store || store === args.store)
            .map(([store, sid, name, inLibrary]) => ({
            source: { store, id: sid },
            name,
            installDir: `D:\\${store}\\${String(name).replace(/\W+/g, "")}`,
            executable: `D:\\${store}\\${String(name).replace(/\W+/g, "")}\\game.exe`,
            artwork: { banner: null, cover: null, logo: null, icon: null },
            inLibrary,
          }));
        case "store_status":
          return [];
        case "sync_steam_playtime":
          return 0;
        case "auto_import_stores":
          await sleep(600);
          return settings.autoImportStores
            ? [game(`auto-${Date.now()}`, "Copper Coast", { source: { store: "steam", id: "4100" }, addedAt: Math.floor(Date.now() / 1000) })]
            : [];
        case "import_games": {
          await sleep(500);
          const list = args.games as { source: Game["source"]; name: string; installDir: string; executable: string }[];
          return list.map((g, i) => game(`import-${Date.now()}-${i}`, g.name, { source: g.source, installDir: g.installDir, executable: g.executable, addedAt: Math.floor(Date.now() / 1000) }));
        }
        case "steam_account":
          return { steamId: "76561198000000000", name: "you" };
        case "steam_news":
          await sleep(500);
          if (games.find((g) => g.id === id)?.source?.store !== "steam") throw "This is not a Steam game.";
          return [
            { gid: "1", title: "Patch 1.4: smoother warp jumps", summary: "Warp jumps no longer stutter on large stations. Docking is faster, and the freighter's cargo hold remembers its layout between sessions.", date: now - 2 * day, source: "Community Announcements" },
            { gid: "2", title: "The Storm Season update is live", summary: "A new season of storms rolls through the nebula with three new stations, a story chapter and photo mode.", date: now - 16 * day, source: "Community Announcements" },
            { gid: "3", title: "Nebula Drift is 30% off this week", summary: "Celebrate the anniversary with the biggest discount yet.", date: now - 40 * day, source: "Steam" },
          ];
        case "steam_achievements":
          await sleep(500);
          if (games.find((g) => g.id === id)?.source?.store !== "steam") throw "This is not a Steam game.";
          if (!settings.steamApiKey) throw "Add a Steam Web API key in Settings > Integrations to see achievements.";
          return {
            total: 24,
            unlocked: 9,
            items: Array.from({ length: 24 }, (_, i) => ({
              name: ["First Light", "Salvager", "Storm Chaser", "Trader", "Long Haul", "Dockmaster"][i % 6] + (i >= 6 ? ` ${Math.floor(i / 6) + 1}` : ""),
              description: "Reach a milestone in the nebula.",
              icon: "",
              iconGray: "",
              achieved: i < 9,
              unlockedAt: i < 9 ? now - i * 3 * day : null,
              percent: Math.max(1, 80 - i * 3.2),
            })),
          };
        case "open_steam_news":
          return null;
        case "list_mods":
          await sleep(150);
          return modOverview(id);
        case "add_mod": {
          await sleep(1600);
          const path = String(args.path);
          if (/\.rar$/i.test(path)) throw "Starex cannot open .rar files yet. Extract it, then add the folder.";
          const base = path.split(/[\\/]/).pop() ?? "Mod";
          const name = (base.replace(/\.(zip|7z)$/i, "").split("-")[0] ?? base).replace(/_/g, " ");
          (demoMods[id] ??= []).push({
            id: `m${Date.now()}`,
            name,
            kind: /\.7z$/i.test(path) ? "pak" : "bepinex",
            enabled: true,
            addedAt: Math.floor(Date.now() / 1000),
            target: "",
            files: 4,
            bytes: 90_000,
            scan: { at: now, status: "clean", threats: 0, filesScanned: 1 },
            paths: [`${name}.dll`],
            replacesGame: 0,
          });
          return modOverview(id);
        }
        case "set_mod_enabled": {
          await sleep(350);
          const m = demoMods[id]?.find((x) => x.id === args.modId);
          if (m) m.enabled = args.enabled as boolean;
          return modOverview(id);
        }
        case "move_mod": {
          await sleep(250);
          const list = demoMods[id] ?? [];
          const from = list.findIndex((x) => x.id === args.modId);
          const to = from + (args.step as number);
          const a = list[from];
          const b = list[to];
          if (a && b) {
            list[from] = b;
            list[to] = a;
          }
          return modOverview(id);
        }
        case "remove_mod":
          await sleep(300);
          demoMods[id] = (demoMods[id] ?? []).filter((x) => x.id !== args.modId);
          return modOverview(id);
        case "reveal_mod":
          return null;
        case "test_mods": {
          await sleep(2500);
          for (const m of demoMods[id] ?? []) if (m.enabled && !m.warnings?.length) m.lastLaunch = { at: Math.floor(Date.now() / 1000), outcome: "worked", detail: null };
          return { worked: true, seconds: 20, mods: modOverview(id) };
        }
        case "version_policy":
        case "check_version_policy":
          return new URLSearchParams(location.search).has("blocked")
            ? { message: "This version can delete save backups. Please update to keep playing.", updateReady: !new URLSearchParams(location.search).has("offline") }
            : null;
        case "install_required_update":
          for (let i = 1; i <= 10; i++) {
            await sleep(250);
            void emit("starex://update-progress", { received: i * 3_400_000, total: 34_000_000 });
          }
          await sleep(1500);
          throw "The update could not be installed. Try again. (demo)";
        case "mod_anti_cheat":
          return id === "tidal" || id === "nebula" ? "Easy Anti-Cheat" : null;
        case "set_mods_enabled": {
          await sleep(300);
          const g = games.find((x) => x.id === id);
          return g ? { ...(JSON.parse(JSON.stringify(g)) as Game), modsEnabled: args.enabled as boolean } : null;
        }
        case "confirm_mod": {
          await sleep(300);
          const m = demoMods[id]?.find((x) => x.id === args.modId);
          if (m) m.warnings = [];
          return modOverview(id);
        }
        case "github_lookup": {
          await sleep(700);
          const link = String(args.link);
          const m = /(?:github\.com\/)?([\w-]+)\/([\w.-]+)/.exec(link);
          if (!m) throw "Paste a GitHub link, like github.com/owner/project.";
          if (/missing/i.test(link)) throw "Starex could not find that project on GitHub. Check the link. Private projects cannot be installed.";
          if (/toofast/i.test(link)) throw "Wow, you're going too fast. Try again in a few minutes.";
          if (/source/i.test(link)) throw "This release has no .zip or .7z download to install. It may only have the source code.";
          return {
            owner: m[1],
            repo: m[2],
            tag: "v0.9.2",
            name: "Community build 0.9.2",
            publishedAt: new Date(Date.now() - 3 * day * 1000).toISOString(),
            prerelease: /beta/i.test(link),
            assets: [
              { name: `${m[2]}-win64.zip`, size: 3_480_000_000 },
              { name: `${m[2]}-win64-lite.7z`, size: 1_920_000_000 },
            ],
            installDir: "C:\\Users\\you\\Games",
          };
        }
        case "github_install": {
          const total = Number(args.size);
          for (let i = 1; i <= 20; i++) {
            await sleep(180);
            void emit("starex://task-progress", {
              gameId: args.taskId,
              task: "download",
              progress: { doneFiles: 0, totalFiles: 0, doneBytes: (total * i) / 20, totalBytes: total },
            });
          }
          void emit("starex://task-progress", {
            gameId: args.taskId,
            task: "unpack",
            progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 },
          });
          await sleep(1200);
          void emit("starex://task-progress", { gameId: args.taskId, task: "download", progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 }, done: true });
          return `${String(args.folder)}\\${String(args.repo)}`;
        }
        case "github_discard":
          return null;
        case "storage_overview": {
          await sleep(700);
          const own = games.filter((g) => !g.source);
          return {
            drives: demoDrives.filter((d) => own.some((g) => g.installDir.startsWith(d.mount))),
            games: own.map((g, i) => ({
              gameId: g.id,
              bytes: demoSizes[g.id] ?? (i + 2) * 7_300_000_000,
              drive: demoDrives.find((d) => g.installDir.startsWith(d.mount))?.mount ?? null,
            })),
          };
        }
        case "move_plan": {
          await sleep(500);
          const g = games.find((x) => x.id === id);
          const parent = String(args.parent).replace(/[\\/]+$/, "");
          const name = g?.installDir.split(/[\\/]/).pop() ?? "Game";
          const drive = demoDrives.find((d) => parent.toUpperCase().startsWith(d.mount.toUpperCase())) ?? null;
          return {
            target: `${parent}\\${name}`,
            bytes: demoSizes[id] ?? 21_900_000_000,
            sameDrive: !!g && !!drive && g.installDir.toUpperCase().startsWith(drive.mount.toUpperCase()),
            drive,
          };
        }
        case "move_game": {
          const total = demoSizes[id] ?? 21_900_000_000;
          for (let i = 1; i <= 24; i++) {
            await sleep(160);
            void emit("starex://task-progress", {
              gameId: id,
              task: "move",
              progress: { doneFiles: 0, totalFiles: 0, doneBytes: (total * i) / 24, totalBytes: total },
            });
          }
          void emit("starex://task-progress", { gameId: id, task: "cleanup", progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 } });
          await sleep(900);
          const g = games.find((x) => x.id === id);
          if (g) {
            const parent = String(args.parent).replace(/[\\/]+$/, "");
            const name = g.installDir.split(/[\\/]/).pop() ?? "Game";
            const old = g.installDir;
            g.installDir = `${parent}\\${name}`;
            g.executable = g.executable.replace(old, g.installDir);
          }
          void emit("starex://task-progress", { gameId: id, task: "move", progress: { doneFiles: 0, totalFiles: 0, doneBytes: 0, totalBytes: 0 }, done: true });
          return { game: g, leftover: false };
        }
        case "sync_saves":
          await sleep(900);
          return settings.cloudBackupDir ? { at: Math.floor(Date.now() / 1000), pushed: 1, pulled: 0, error: null } : null;
        case "save_sync_status":
          return null;
        case "launch_link":
          return `starex://play/${id}`;
        case "take_launch_request":
          return null;
        case "plugin:window|is_maximized":
          return false;
        case "plugin:app|version":
          return "0.1.0";
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
}
