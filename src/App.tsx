import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CircleCheck, CircleX, FolderInput, Info, Puzzle, TriangleAlert } from "./components/icons";
import { createEffect, createSignal, ErrorBoundary, For, type JSX, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { AddChooser } from "./components/AddChooser";
import { AddGameDialog } from "./components/AddGameDialog";
import { BigPicture } from "./components/BigPicture";
import { CommandPalette } from "./components/CommandPalette";
import { ImportDialog } from "./components/ImportDialog";
import { ChangelogDialog } from "./components/ChangelogDialog";
import { GameView } from "./components/GameView";
import { LibraryView } from "./components/LibraryView";
import { ModCrashDialog } from "./components/ModsPanel";
import { PropertiesDialog } from "./components/PropertiesDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { Backdrop } from "./components/Backdrop";
import { Splash } from "./components/Splash";
import { RemoveDialog, RuntimesDialog, SavesDialog, ThreatsDialog, UpdateDialog } from "./components/SmallDialogs";
import { TitleBar } from "./components/TitleBar";
import { WelcomeDialog } from "./components/WelcomeDialog";
import { OverlayScrollbar } from "./components/ui/OverlayScrollbar";
import { gameMenuItems } from "./components/gameMenu";
import { ContextMenu } from "./components/ui/Menu";
import { errorText } from "./lib/api";
import { addMod, isModArchive } from "./lib/mods";
import { initPolicy, requiredUpdate } from "./lib/policy";
import { UpdateRequired } from "./components/UpdateRequired";
import { activeTheme, applyAccent, applyTheme } from "./lib/theme";
import {
  bigPicture,
  contextMenu,
  dialog,
  init,
  launch,
  selectedGame,
  setBigPicture,
  setContextMenu,
  setDialog,
  startHidden,
  startupTasks,
  store,
} from "./lib/store";
import { dismiss, toast, toasts } from "./lib/toast";

export function App() {
  let search!: HTMLInputElement;
  let content: HTMLElement | undefined;
  const [dropping, setDropping] = createSignal(false);
  /** The game a dragged mod archive would be added to. */
  const [dropMod, setDropMod] = createSignal<string | null>(null);

  const dropModArchive = (path: string) => {
    const game = selectedGame();
    if (dialog()) toast("Close the open dialog first, then drop the mod again.");
    else if (!game) toast("Open a game first", { detail: "Then drop the mod on it to add it to that game." });
    else if (!game.modsEnabled) toast("Turn on mods for this game first", { detail: "It's in the game's Properties, under General." });
    else void addMod(game.id, path);
  };
  const [failed, setFailed] = createSignal("");
  const [splashPlay, setSplashPlay] = createSignal(false);
  const [showSplash, setShowSplash] = createSignal(true);
  // The launch loader waits for the startup work, but never longer than this.
  const MAX_LOAD_MS = 8000;
  // Without the loader (turned off, or reduced motion), the window opens once the startup work is
  // done, waiting at most this long.
  const QUIET_LOAD_MS = 3000;
  const [loadProgress, setLoadProgress] = createSignal(0);
  const [loaded, setLoaded] = createSignal(false);
  let finishSplash!: () => void;
  const splashFinished = new Promise<void>((resolve) => (finishSplash = resolve));
  const [splashDone, setSplashDone] = createSignal(false);
  void splashFinished.then(() => setSplashDone(true));

  onMount(async () => {
    try {
      await init();
    } catch (e) {
      setFailed(errorText(e));
    }
    void initPolicy().catch((e) => console.warn("version policy not read", e));
    // The window starts hidden so it never flashes white; show it once the first frame is ready.
    // The launch animation can be turned off in Settings > Appearance.
    const animate =
      store.settings.launchAnimation && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!animate) {
      setShowSplash(false);
      finishSplash();
    }
    // The startup work: install states, Steam play time, new launcher games and artwork. It runs
    // the same with or without the launch loader, which stays until it is done (at least five
    // seconds, at most MAX_LOAD_MS).
    const work = startupTasks(setLoadProgress);
    const workOrTimeout = (ms: number) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms))]);
    void workOrTimeout(MAX_LOAD_MS).then(() => setLoaded(true));
    // The first time Starex opens: a welcome, once the launch loader has finished.
    if (!store.settings.welcomeSeen) {
      void splashFinished.then(() =>
        setTimeout(() => {
          if (!dialog()) setDialog({ type: "welcome" });
        }, 100),
      );
    }
    // Games newly installed with Steam or Epic, when that is on in Settings. Said once the launch
    // loader has finished, so the message is seen.
    void Promise.all([work, splashFinished]).then(([added]) => {
      if (added.length === 0) return;
      const names = added.map((g) => g.name);
      toast(added.length === 1 ? `${names[0]} added to your library` : `${added.length} new games added to your library`, {
        tone: "success",
        detail: added.length === 1 ? "Newly installed, found automatically." : names.slice(0, 4).join(", ") + (names.length > 4 ? " and more" : ""),
      });
    });
    // Started with the system: wait in the tray instead of opening.
    if (startHidden()) setSplashPlay(true);
    else {
      // Without the loader, the window opens once everything has loaded, so nothing pops in.
      if (!animate) await workOrTimeout(QUIET_LOAD_MS);
      requestAnimationFrame(() => {
        void getCurrentWindow()
          .show()
          .finally(() => setSplashPlay(true));
      });
    }

    const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
      const kind = event.payload.type;
      if (kind === "enter") {
        // A mod archive over a game you added goes to that game's mods.
        const path = event.payload.paths[0] ?? "";
        const game = selectedGame();
        setDropMod(isModArchive(path) && game?.modsEnabled ? game.name : null);
      }
      if (kind === "enter" || kind === "over") setDropping(true);
      else setDropping(false);
      if (kind === "drop") {
        const path = event.payload.paths[0];
        if (path && isModArchive(path)) {
          dropModArchive(path);
          return;
        }
        if (path && !dialog()) setDialog({ type: "addFolder", path });
        else if (path) toast("Close the open dialog first, then drop the folder again.");
      }
    });
    onCleanup(unlisten);
  });

  const onKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (dialog()) return;
    if (mod && e.key.toLowerCase() === "f") {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (mod && e.key.toLowerCase() === "n") {
      e.preventDefault();
      setDialog({ type: "add" });
    } else if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      setDialog({ type: "palette" });
    } else if (mod && e.key === ",") {
      e.preventDefault();
      setDialog({ type: "settings" });
    } else if (mod && e.key === "Enter") {
      const game = selectedGame();
      if (game) void launch(game.id);
    }
  };
  document.addEventListener("keydown", onKey);
  onCleanup(() => document.removeEventListener("keydown", onKey));

  // Disable the webview's own context menu and reload shortcuts in release builds.
  if (!import.meta.env.DEV) {
    const block = (e: Event) => {
      const target = e.target as HTMLElement;
      if (!target.closest("input, textarea")) e.preventDefault();
    };
    document.addEventListener("contextmenu", block);
    onCleanup(() => document.removeEventListener("contextmenu", block));
  }

  createEffect(() => {
    document.documentElement.toggleAttribute("data-reduce-motion", store.settings.reduceMotion);
  });
  createEffect(() => applyTheme(store.settings.theme));
  createEffect(() => applyAccent(store.settings.accent, activeTheme()));

  return (
    <div class="app" data-os={store.hostOs || undefined} data-backdrop={store.settings.backdrop !== "none" || undefined}>
      <Backdrop />
      <TitleBar />
      <div class="shell">
        <Sidebar searchRef={(el) => (search = el)} />
        <div class="content-frame">
        <main class="content" ref={content} data-ready={store.ready || undefined}>
          <Show when={!failed()} fallback={<StartupError message={failed()} />}>
            <Show when={store.ready}>
              <Guard>
                <Show when={selectedGame()} keyed fallback={<LibraryView />}>
                  {(game) => <GameView game={game} />}
                </Show>
              </Guard>
            </Show>
          </Show>
        </main>
        <OverlayScrollbar target={() => content} />
        </div>
      </div>

      <Show when={bigPicture() && store.ready}>
        <Guard onReset={() => setBigPicture(false)}>
          <BigPicture />
        </Guard>
      </Show>

      <Show when={dropping()}>
        <div class="drop-overlay" aria-hidden="true">
          <div class="drop-card">
            <Show when={dropMod()} fallback={<FolderInput />}>
              <Puzzle />
            </Show>
            <span>{dropMod() ? `Drop to add this mod to ${dropMod()}` : "Drop to add this game"}</span>
          </div>
        </div>
      </Show>

      <Show when={dialog()} keyed>
        {(d) => (
          <Guard onReset={() => setDialog(null)}>
          <Switch>
            <Match when={d.type === "add"}>
              <AddChooser />
            </Match>
            <Match when={d.type === "addFolder" && d}>{(a) => <AddGameDialog initialPath={a().path} />}</Match>
            <Match when={d.type === "settings" && d}>{(s) => <SettingsDialog section={s().section} />}</Match>
            <Match when={d.type === "properties" && d}>
              {(p) => (
                <Show when={store.games.find((g) => g.id === p().id)} keyed>
                  {(game) => <PropertiesDialog game={game} tab={p().tab} />}
                </Show>
              )}
            </Match>
            <Match when={d.type === "remove" && d}>
              {(r) => (
                <Show when={store.games.find((g) => g.id === r().id)} keyed>
                  {(game) => <RemoveDialog game={game} />}
                </Show>
              )}
            </Match>
            <Match when={d.type === "saves" && d}>
              {(r) => (
                <Show when={store.games.find((g) => g.id === r().id)} keyed>
                  {(game) => <SavesDialog game={game} />}
                </Show>
              )}
            </Match>
            <Match when={d.type === "modCrash" && d}>
              {(r) => (
                <Show when={store.games.find((g) => g.id === r().id)} keyed>
                  {(game) => <ModCrashDialog game={game} suspects={r().suspects} />}
                </Show>
              )}
            </Match>
            <Match when={d.type === "threats" && d}>
              {(r) => (
                <Show when={store.games.find((g) => g.id === r().id)} keyed>
                  {(game) => <ThreatsDialog game={game} />}
                </Show>
              )}
            </Match>
            <Match when={d.type === "runtimes" && d}>
              {(r) => (
                <Show when={store.games.find((g) => g.id === r().id)} keyed>
                  {(game) => <RuntimesDialog game={game} runtimes={r().runtimes} />}
                </Show>
              )}
            </Match>
            <Match when={d.type === "update"}>
              <UpdateDialog />
            </Match>
            <Match when={d.type === "changelog"}>
              <ChangelogDialog />
            </Match>
            <Match when={d.type === "welcome"}>
              <WelcomeDialog />
            </Match>
            <Match when={d.type === "import" && d}>{(i) => <ImportDialog store={i().store} />}</Match>
            <Match when={d.type === "palette"}>
              <CommandPalette />
            </Match>
          </Switch>
          </Guard>
        )}
      </Show>

      <Show when={contextMenu()} keyed>
        {(menu) => (
          <Show when={store.games.find((g) => g.id === menu.gameId)}>
            {(game) => (
              <ContextMenu x={menu.x} y={menu.y} items={gameMenuItems(game())} onClose={() => setContextMenu(null)} />
            )}
          </Show>
        )}
      </Show>

      {/* A blocked version must update: shown once the launch loader is done, and never over a
          running game (it waits until the game closes). */}
      <Show when={splashDone() && Object.keys(store.running).length === 0 && requiredUpdate()}>
        {(block) => <UpdateRequired block={block()} />}
      </Show>

      <Show when={showSplash()}>
        <Splash play={splashPlay()} ready={loaded()} progress={loadProgress()} onDone={finishSplash} />
      </Show>

      <div class="toasts" role="status" aria-live="polite">
        <For each={toasts()}>
          {(t) => (
            <div class="toast" data-tone={t.tone} data-leaving={t.leaving || undefined} onClick={() => dismiss(t.id)}>
              <Switch fallback={<Info class="toast-icon" />}>
                <Match when={t.tone === "success"}>
                  <CircleCheck class="toast-icon" />
                </Match>
                <Match when={t.tone === "warning"}>
                  <TriangleAlert class="toast-icon" />
                </Match>
                <Match when={t.tone === "danger"}>
                  <CircleX class="toast-icon" />
                </Match>
              </Switch>
              <div class="toast-copy">
                <span class="toast-title">{t.title}</span>
                <Show when={t.detail}>
                  <span class="toast-detail">{t.detail}</span>
                </Show>
              </div>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

/** Keeps one broken view from blanking the whole window. */
function Guard(props: { children: JSX.Element; onReset?: () => void }) {
  return (
    <ErrorBoundary
      fallback={(error, reset) => {
        console.error(error);
        return (
          <div class="empty">
            <h1 class="empty-title">This view ran into a problem</h1>
            <p class="empty-text">{errorText(error)}</p>
            <button
              type="button"
              class="btn btn-secondary btn-md"
              onClick={() => {
                props.onReset?.();
                reset();
              }}
            >
              Try again
            </button>
          </div>
        );
      }}
    >
      {props.children}
    </ErrorBoundary>
  );
}

function StartupError(props: { message: string }) {
  return (
    <div class="empty">
      <h1 class="empty-title">Starex could not open your library</h1>
      <p class="empty-text">{props.message}</p>
    </div>
  );
}
