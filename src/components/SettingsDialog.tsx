import { ArrowUpRight, Blocks, Bug, ChevronDown, Eye, EyeOff, FlaskConical, FolderOpen, Gamepad2, HardDrive, Heart, Info, Lock, Palette, RefreshCw, ScrollText, Settings2, X } from "./icons";
import { createMemo, createResource, createSignal, For, type JSX, Match, onMount, Show, Switch as SolidSwitch } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fileUrl } from "../lib/api";
import { backendText } from "../lib/backendText";
import { bytes, timeAgo } from "../lib/format";
import {
  refreshStorage,
  type SettingsSection,
  saveSettings,
  saveSync,
  setBackdropImage,
  setDialog,
  setSaveSync,
  storageOverview,
  store,
  syncing,
  syncSaves,
} from "../lib/store";
import { ACCENT_ORDER, accentColor } from "../lib/theme";
import type { Accent, Drive } from "../lib/types";
import { setSplashReplay, setTestRequired } from "../lib/testing";
import { toast } from "../lib/toast";
import { checkForUpdates, clearSimulatedUpdate, downloadUpdate, simulateUpdate, updater } from "../lib/updater";
import { versionLabel } from "../lib/version";
import { GameIcon } from "./GameArt";
import { StarMark } from "./StarMark";
import { Button, IconButton } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Menu } from "./ui/Menu";
import { Spinner } from "./ui/Spinner";
import { Segmented, Switch } from "./ui/Switch";
import { LANGUAGES, language, setLanguage, t, tn } from "../lib/i18n";

const sections: { id: SettingsSection; icon: () => JSX.Element }[] = [
  { id: "general", icon: () => <Settings2 /> },
  { id: "appearance", icon: () => <Palette /> },
  { id: "games", icon: () => <Gamepad2 /> },
  { id: "storage", icon: () => <HardDrive /> },
  { id: "integrations", icon: () => <Blocks /> },
  { id: "updates", icon: () => <RefreshCw /> },
  { id: "about", icon: () => <Info /> },
  { id: "testing", icon: () => <FlaskConical /> },
];

export function SettingsDialog(props: { section?: SettingsSection }) {
  const [section, setSection] = createSignal<SettingsSection>(props.section ?? "general");
  const s = () => store.settings;

  return (
    <Dialog title={t("settings.title")} onClose={() => setDialog(null)} size="xl" bare class="settings">
      <IconButton label={t("common.close")} size="sm" class="settings-close" onClick={() => setDialog(null)}>
        <X />
      </IconButton>
      <nav class="settings-nav" aria-label={t("settings.sections")}>
        <h2 class="settings-nav-title">{t("settings.title")}</h2>
        <For each={sections.filter((item) => item.id !== "testing" || store.testBuild)}>
          {(item) => (
            <button
              type="button"
              class="settings-nav-item"
              data-active={section() === item.id || undefined}
              aria-current={section() === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}
            >
              {item.icon()}
              <span>{t(`settings.section.${item.id}` as const)}</span>
              <Show when={item.id === "updates" && updater.available()}>
                <span class="settings-nav-dot" />
              </Show>
            </button>
          )}
        </For>
      </nav>

      <div class="settings-panel">
        <div class="settings-panel-scroll">
          <SolidSwitch>
            <Match when={section() === "general"}>
              <SettingsHeader title={t("settings.section.general")} />
              <LanguageSetting />
              <Group title={t("settings.whenGameStarts")}>
                <Row label={t("settings.window.label")} description={t("settings.window.description")}>
                  <Segmented
                    label={t("settings.window.label")}
                    value={s().launchBehavior}
                    onChange={(v) => void saveSettings({ launchBehavior: v })}
                    options={[
                      { value: "keepOpen", label: t("settings.window.keepOpen") },
                      { value: "minimize", label: t("settings.window.minimize") },
                      { value: "hide", label: t("settings.window.hide") },
                    ]}
                  />
                </Row>
                <Switch
                  label={t("settings.comeBack.label")}
                  description={t("settings.comeBack.description")}
                  checked={s().restoreOnExit}
                  disabled={s().launchBehavior === "keepOpen"}
                  onChange={(v) => void saveSettings({ restoreOnExit: v })}
                />
              </Group>
              <SystemSettings />
            </Match>

            <Match when={section() === "appearance"}>
              <SettingsHeader title={t("settings.section.appearance")} />
              <AppearanceSettings />
            </Match>

            <Match when={section() === "games"}>
              <SettingsHeader title={t("settings.section.games")} />
              <Group title={t("settings.safety")}>
                <Switch
                  label={t("settings.scan.label")}
                  description={t("settings.scan.description")}
                  checked={s().scanNewGames}
                  onChange={(v) => void saveSettings({ scanNewGames: v })}
                />
                <Switch
                  label={t("settings.verify.label")}
                  description={t("settings.verify.description")}
                  checked={s().verifyBeforeLaunch}
                  onChange={(v) => void saveSettings({ verifyBeforeLaunch: v })}
                />
              </Group>
              <Group title={t("settings.library")}>
                <Switch
                  label={t("settings.autoImport.label")}
                  description={t("settings.autoImport.description")}
                  checked={s().autoImportStores}
                  onChange={(v) => void saveSettings({ autoImportStores: v })}
                />
                <Row label={t("settings.sort.label")} description={t("settings.sort.description")}>
                  <Segmented
                    label={t("settings.sort.label")}
                    value={s().librarySort}
                    onChange={(v) => void saveSettings({ librarySort: v })}
                    options={[
                      { value: "recent", label: t("settings.sort.recent") },
                      { value: "name", label: t("settings.sort.name") },
                      { value: "playtime", label: t("settings.sort.playtime") },
                      { value: "size", label: t("settings.sort.size") },
                    ]}
                  />
                </Row>
              </Group>
              <Group title={t("settings.discord")}>
                <Switch
                  label={t("settings.discord.label")}
                  description={t("settings.discord.description")}
                  checked={s().discordPresence}
                  onChange={(v) => void saveSettings({ discordPresence: v })}
                />
              </Group>
              <Show when={store.hostOs && store.hostOs !== "windows"}>
                <WineSetting />
              </Show>
            </Match>

            <Match when={section() === "storage"}>
              <SettingsHeader title={t("settings.section.storage")} />
              <SaveSettings />
              <Group title={t("settings.storage")}>
                <StorageRows />
                <Row label={t("settings.dataFolder")} description={store.dataDir}>
                  <Button icon={<FolderOpen />} onClick={() => void api.openDataDir()}>
                    {t("common.open")}
                  </Button>
                </Row>
              </Group>
            </Match>

            <Match when={section() === "integrations"}>
              <div class="settings-heading">
                <SettingsHeader title={t("settings.section.integrations")} />
                <p class="settings-subtitle">
                  <Lock />
                  {t("settings.integrations.note")}
                </p>
              </div>
              <ArtworkSettings />
              <SteamSettings />
            </Match>

            <Match when={section() === "updates"}>
              <SettingsHeader title={t("settings.section.updates")} />
              <UpdateSettings />
            </Match>

            <Match when={section() === "about"}>
              <About />
            </Match>

            <Match when={section() === "testing" && store.testBuild}>
              <div class="settings-heading">
                <SettingsHeader title={t("settings.section.testing")} />
                <p class="settings-subtitle">
                  <FlaskConical />
                  {t("settings.testing.note")}
                </p>
              </div>
              <TestingSettings />
            </Match>
          </SolidSwitch>
        </div>
      </div>
    </Dialog>
  );
}

function AppearanceSettings() {
  const s = () => store.settings;
  const chooseImage = async () => {
    const picked = await open({
      title: t("settings.backdropImage.title"),
      filters: [{ name: t("settings.images"), extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif"] }],
    });
    if (typeof picked === "string") await setBackdropImage(picked);
  };
  const accentName = (accent: Accent) => t(`settings.accent.${accent}` as const);

  return (
    <>
      <Group title={t("settings.theme")}>
        <Row label={t("settings.theme.label")} description={t("settings.theme.description")}>
          <Segmented
            label={t("settings.theme")}
            value={s().theme}
            onChange={(v) => void saveSettings({ theme: v })}
            options={[
              { value: "system", label: t("settings.theme.system") },
              { value: "dark", label: t("settings.theme.dark") },
              { value: "light", label: t("settings.theme.light") },
            ]}
          />
        </Row>
      </Group>

      <Group title={t("settings.backdrop")}>
        <Row label={t("settings.backdrop.label")} description={t("settings.backdrop.description")}>
          <Segmented
            label={t("settings.backdrop")}
            value={s().backdrop}
            onChange={(v) => {
              if (v === "custom" && !s().backdropImage) void chooseImage();
              else void saveSettings({ backdrop: v });
            }}
            options={[
              { value: "none", label: t("settings.backdrop.none") },
              { value: "aurora", label: t("settings.backdrop.aurora") },
              { value: "game", label: t("settings.backdrop.game") },
              { value: "custom", label: t("settings.backdrop.custom") },
            ]}
          />
        </Row>
        <Show when={s().backdrop === "custom"}>
          <Row label={t("settings.image.label")} description={s().backdropImage ? t("settings.image.chosen") : t("settings.image.none")}>
            <div class="input-row">
              <Show when={fileUrl(s().backdropImage)}>{(src) => <img class="backdrop-thumb" src={src()} alt="" />}</Show>
              <Button onClick={() => void chooseImage()}>{s().backdropImage ? t("settings.change") : t("settings.choose")}</Button>
            </div>
          </Row>
        </Show>
        <Row label={t("settings.strength.label")} description={t("settings.strength.description")}>
          <input
            class="slider"
            type="range"
            min="15"
            max="100"
            step="5"
            value={s().backdropStrength}
            disabled={s().backdrop === "none"}
            aria-label={t("settings.strength.aria")}
            onChange={(e) => void saveSettings({ backdropStrength: Number(e.currentTarget.value) })}
          />
        </Row>
      </Group>

      <Group title={t("settings.accent")}>
        <Row label={t("settings.accent.label")} description={accentName(s().accent)}>
          <div class="swatches" role="radiogroup" aria-label={t("settings.accent")}>
            <For each={ACCENT_ORDER}>
              {(accent) => (
                <button
                  type="button"
                  role="radio"
                  class="swatch"
                  style={{ "--swatch": accentColor(accent) }}
                  aria-label={accentName(accent)}
                  aria-checked={s().accent === accent}
                  data-active={s().accent === accent || undefined}
                  onClick={() => void saveSettings({ accent })}
                />
              )}
            </For>
          </div>
        </Row>
      </Group>

      <Group title={t("settings.motion")}>
        <Switch
          label={t("settings.launchAnimation.label")}
          description={t("settings.launchAnimation.description")}
          checked={s().launchAnimation}
          onChange={(v) => void saveSettings({ launchAnimation: v })}
        />
        <Switch
          label={t("settings.updateAnimation.label")}
          description={t("settings.updateAnimation.description")}
          checked={s().updateAnimation}
          onChange={(v) => void saveSettings({ updateAnimation: v })}
        />
        <Switch
          label={t("settings.reduceMotion.label")}
          description={t("settings.reduceMotion.description")}
          checked={s().reduceMotion}
          onChange={(v) => void saveSettings({ reduceMotion: v })}
        />
      </Group>
    </>
  );
}

function LanguageSetting() {
  const current = () => LANGUAGES.find((l) => l.id === language()) ?? LANGUAGES[0]!;
  return (
    <Group title={t("settings.language.group")}>
      <Row label={t("settings.language.label")} description={t("settings.language.description")}>
        <Menu
          items={() =>
            LANGUAGES.map((l) => ({
              label: l.name,
              icon: l.id === language() ? <span class="menu-check" aria-hidden="true" /> : <span class="menu-icon-space" />,
              onSelect: () => {
                void setLanguage(l.id);
                void saveSettings({ language: l.id });
              },
            }))
          }
          trigger={(p) => (
            <Button {...p} aria-label={t("settings.language.label")}>
              <span lang={current().tag}>{current().name}</span>
              <ChevronDown />
            </Button>
          )}
        />
      </Row>
    </Group>
  );
}

function SettingsHeader(props: { title: string }) {
  return <h2 class="settings-title">{props.title}</h2>;
}

function Group(props: { title: string; children: JSX.Element }) {
  return (
    <section class="settings-group">
      <h3 class="settings-group-title">{props.title}</h3>
      <div class="setting-card">{props.children}</div>
    </section>
  );
}

function Row(props: { label: string; description?: JSX.Element; children: JSX.Element }) {
  return (
    <div class="setting-row">
      <div class="switch-copy">
        <span class="switch-label">{props.label}</span>
        <Show when={props.description}>
          <span class="switch-description">{props.description}</span>
        </Show>
      </div>
      {props.children}
    </div>
  );
}

function SaveSettings() {
  return (
    <Group title={t("settings.saves")}>
      <Switch
        label={t("settings.saveDb.label")}
        description={t("settings.saveDb.description")}
        checked={store.settings.saveDatabase}
        onChange={(v) => void saveSettings({ saveDatabase: v })}
      />
      <SaveSyncRow />
    </Group>
  );
}

function SaveSyncRow() {
  onMount(async () => {
    if (!saveSync()) setSaveSync(await api.saveSyncStatus().catch(() => null));
  });
  const dir = () => store.settings.cloudBackupDir;
  const choose = async () => {
    const picked = await open({ directory: true, title: t("settings.cloud.title"), defaultPath: dir() || undefined });
    if (typeof picked !== "string") return;
    setSaveSync(null);
    await saveSettings({ cloudBackupDir: picked });
    void syncSaves(true);
  };
  const stop = () => {
    setSaveSync(null);
    void saveSettings({ cloudBackupDir: "" });
  };
  const status = () => {
    if (syncing()) return t("sync.syncing");
    const last = saveSync();
    if (!last) return t("sync.notYet");
    if (last.error) return backendText(last.error);
    return t("sync.synced", { when: timeAgo(last.at) });
  };
  return (
    <Row
      label={t("settings.cloud.label")}
      description={
        <Show when={dir()} fallback={t("settings.cloud.description")}>
          <span class="sync-path" title={dir()}>
            {dir()}
          </span>
          <span class="sync-status" data-tone={!syncing() && saveSync()?.error ? "warn" : undefined}>
            {status()}
          </span>
        </Show>
      }
    >
      <div class="input-row">
        <Show
          when={dir()}
          fallback={
            <Button icon={<FolderOpen />} onClick={() => void choose()}>
              {t("settings.choosePlain")}
            </Button>
          }
        >
          <IconButton
            label={t("sync.now")}
            class="sync-now"
            data-spinning={syncing() || undefined}
            disabled={syncing()}
            onClick={() => void syncSaves(true)}
          >
            <RefreshCw />
          </IconButton>
          <Button variant="ghost" onClick={stop}>
            {t("settings.stop")}
          </Button>
          <Button onClick={() => void choose()}>{t("settings.changePlain")}</Button>
        </Show>
      </div>
    </Row>
  );
}

function StorageRows() {
  onMount(() => void refreshStorage());
  const rows = createMemo(() =>
    (storageOverview()?.games ?? [])
      .flatMap((size) => {
        const game = store.games.find((g) => g.id === size.gameId);
        return game ? [{ size, game }] : [];
      })
      .sort((a, b) => b.size.bytes - a.size.bytes),
  );
  const gamesOn = (drive: Drive) =>
    rows()
      .filter((row) => row.size.drive === drive.mount)
      .reduce((sum, row) => sum + row.size.bytes, 0);
  const total = () => rows().reduce((sum, row) => sum + row.size.bytes, 0);
  return (
    <Show
      when={storageOverview()}
      fallback={
        <div class="setting-row storage-measuring">
          <Spinner size={14} />
          <span>{t("settings.storage.measuring")}</span>
        </div>
      }
    >
      {(overview) => (
        <>
          <Show when={rows().length > 0}>
            <Row label={t("settings.storage.total")} description={tn("count.game", rows().length)}>
              <span class="storage-total">{bytes(total())}</span>
            </Row>
          </Show>
          <For each={overview().drives}>{(drive) => <DriveRow drive={drive} games={gamesOn(drive)} />}</For>
          <For each={rows()}>
            {(row) => (
              <div class="storage-game">
                <GameIcon game={row.game} size={28} />
                <div class="storage-game-copy">
                  <span class="storage-game-name">{row.game.name}</span>
                  <span class="storage-game-path" title={row.game.installDir}>
                    {row.game.installDir}
                  </span>
                </div>
                <span class="storage-game-size">{bytes(row.size.bytes)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!store.running[row.game.id] || !!store.tasks[row.game.id]}
                  onClick={() => setDialog({ type: "move", id: row.game.id, fromSettings: true })}
                >
                  {t("settings.storage.move")}
                </Button>
              </div>
            )}
          </For>
        </>
      )}
    </Show>
  );
}

function DriveRow(props: { drive: Drive; games: number }) {
  const total = () => Math.max(props.drive.total, 1);
  const other = () => Math.max(0, props.drive.total - props.drive.free - props.games);
  const share = (n: number) => `${Math.min(100, (n / total()) * 100)}%`;
  return (
    <div class="storage-drive">
      <div class="storage-drive-head">
        <HardDrive />
        <span class="storage-drive-name">{props.drive.name}</span>
        <span class="storage-drive-free">
          {t("settings.storage.free", { free: bytes(props.drive.free), total: bytes(props.drive.total) })}
        </span>
      </div>
      <div class="storage-bar" aria-hidden="true">
        <span class="storage-bar-games" style={{ width: share(props.games) }} />
        <span class="storage-bar-other" style={{ width: share(other()) }} />
      </div>
      <div class="storage-legend">
        <span data-kind="games">
          {t("settings.storage.games")} <b>{bytes(props.games)}</b>
        </span>
        <span data-kind="other">
          {t("settings.storage.other")} <b>{bytes(other())}</b>
        </span>
      </div>
    </div>
  );
}

function WineSetting() {
  const [path, setPath] = createSignal(store.settings.winePath);
  const dirty = () => path().trim() !== store.settings.winePath;
  return (
    <Group title={t("settings.windowsGames")}>
      <div class="setting-stack">
        <div class="switch-copy">
          <span class="switch-label">Wine</span>
          <span class="switch-description">{t("settings.wine.description")}</span>
        </div>
        <div class="input-row">
          <input
            class="input mono"
            placeholder={t("settings.wine.placeholder")}
            value={path()}
            spellcheck={false}
            onInput={(e) => setPath(e.currentTarget.value)}
          />
          <Button variant="primary" disabled={!dirty()} onClick={() => void saveSettings({ winePath: path().trim() })}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    </Group>
  );
}

function SystemSettings() {
  const startLabel = () =>
    store.hostOs === "macos" ? t("settings.start.macos") : store.hostOs === "linux" ? t("settings.start.linux") : t("settings.start.windows");
  return (
    <Group title={t("settings.startingStarex")}>
      <Switch
        label={t("settings.tray.label")}
        description={t("settings.tray.description")}
        checked={store.settings.closeToTray}
        onChange={(v) => void saveSettings({ closeToTray: v })}
      />
      <Switch
        label={startLabel()}
        description={t("settings.startWithSystem.description")}
        checked={store.settings.startWithSystem}
        onChange={(v) => void saveSettings({ startWithSystem: v })}
      />
      <Row label={t("settings.shortcut.label")} description={t("settings.shortcut.description")}>
        <ShortcutRecorder value={store.settings.globalShortcut} onChange={(v) => void saveSettings({ globalShortcut: v })} />
      </Row>
    </Group>
  );
}

function ShortcutRecorder(props: { value: string; onChange: (value: string) => void }) {
  const [recording, setRecording] = createSignal(false);
  const keyName = (e: KeyboardEvent): string | null => {
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
    if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(e.code)) return e.code;
    if (e.code === "Space") return "Space";
    return null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (!recording()) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return setRecording(false);
    if (e.key === "Backspace" || e.key === "Delete") {
      setRecording(false);
      return props.onChange("");
    }
    const key = keyName(e);
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
    if (!key || mods.length === 0) return;
    setRecording(false);
    props.onChange([...mods, key].join("+"));
  };
  return (
    <button
      type="button"
      class="shortcut-recorder"
      data-recording={recording() || undefined}
      onClick={() => setRecording((v) => !v)}
      onKeyDown={onKey}
      onBlur={() => setRecording(false)}
      aria-label={recording() ? t("settings.shortcut.recording") : t("settings.shortcut.aria", { value: props.value || t("settings.shortcut.offLower") })}
    >
      <Show when={!recording()} fallback={<span class="shortcut-hint">{t("settings.shortcut.press")}</span>}>
        <Show when={props.value} fallback={<span class="shortcut-hint">{t("settings.shortcut.off")}</span>}>
          <For each={props.value.split("+")}>{(part) => <kbd>{part}</kbd>}</For>
        </Show>
      </Show>
    </button>
  );
}

function ArtworkSettings() {
  const [key, setKey] = createSignal(store.settings.steamgriddbKey);
  const [reveal, setReveal] = createSignal(false);
  const dirty = () => key().trim() !== store.settings.steamgriddbKey;

  return (
    <>
      <Group title={t("settings.artwork.group")}>
        <div class="setting-stack">
          <div class="switch-copy">
            <span class="switch-label">{t("settings.apiKey")}</span>
            <span class="switch-description">{t("settings.artwork.description")}</span>
          </div>
          <div class="input-row">
            <input
              class="input mono"
              type={reveal() ? "text" : "password"}
              placeholder={t("settings.pasteKey")}
              value={key()}
              spellcheck={false}
              autocomplete="off"
              onInput={(e) => setKey(e.currentTarget.value)}
            />
            <Button variant="secondary" onClick={() => setReveal((v) => !v)} icon={reveal() ? <EyeOff /> : <Eye />} aria-label={reveal() ? t("settings.hideKey") : t("settings.showKey")} />
            <Button variant="primary" disabled={!dirty()} onClick={() => void saveSettings({ steamgriddbKey: key().trim() })}>
              {t("common.save")}
            </Button>
          </div>
          <button type="button" class="text-link" onClick={() => void api.openLink("https://www.steamgriddb.com/profile/preferences/api")}>
            {t("settings.getGridKey")} <ArrowUpRight />
          </button>
        </div>
        <Switch
          label={t("settings.autoArtwork.label")}
          description={t("settings.autoArtwork.description")}
          checked={store.settings.autoArtwork}
          disabled={!store.settings.steamgriddbKey}
          onChange={(v) => void saveSettings({ autoArtwork: v })}
        />
      </Group>
    </>
  );
}

function UpdateSettings() {
  const status = () => updater.status();
  const line = () => {
    if (store.testBuild) return t("settings.updates.testBuild");
    const version = updater.available()?.version ?? "";
    switch (status()) {
      case "checking":
        return t("settings.updates.checking");
      case "upToDate":
        return t("settings.updates.upToDate");
      case "available":
        return updater.downloaded() ? t("settings.updates.ready", { version }) : t("settings.updates.available", { version });
      case "downloading":
        return t("settings.updates.downloading", { n: Math.round(updater.progress() * 100) });
      case "installing":
        return t("settings.updates.installing");
      case "error":
        return updater.error() || t("settings.updates.checkFailed");
      default:
        return updater.lastChecked()
          ? t("settings.updates.lastChecked", { when: timeAgo(updater.lastChecked()! / 1000) })
          : t("settings.updates.notChecked");
    }
  };

  return (
    <>
      <div class="update-hero">
        <div class="update-hero-copy">
          <span class="update-version">{t("settings.updates.version", { version: versionLabel() })}</span>
          <span class="update-status" data-status={status()}>
            {line()}
          </span>
        </div>
        <Show
          when={status() === "available"}
          fallback={
            <Show when={!store.testBuild}>
              <Button icon={<RefreshCw />} loading={status() === "checking"} onClick={() => void checkForUpdates(true, store.settings.autoDownloadUpdates)}>
                {t("settings.updates.checkNow")}
              </Button>
            </Show>
          }
        >
          <Button variant="primary" onClick={() => setDialog({ type: "update" })}>
            {t("settings.updates.view")}
          </Button>
        </Show>
      </div>
      <Group title={t("settings.updates.options")}>
        <Switch
          label={t("settings.updates.auto.label")}
          description={t("settings.updates.auto.description")}
          checked={store.settings.autoDownloadUpdates}
          onChange={(v) => {
            void saveSettings({ autoDownloadUpdates: v });
            if (v) void downloadUpdate();
          }}
        />
      </Group>
      <Group title={t("settings.updates.notes")}>
        <Row label={t("settings.updates.changelog")} description={t("settings.updates.changelogDescription")}>
          <Button icon={<ScrollText />} onClick={() => setDialog({ type: "changelog" })}>
            {t("common.open")}
          </Button>
        </Row>
      </Group>
    </>
  );
}

function TestingSettings() {
  const showUpdate = (options: { ready?: boolean; fail?: boolean }) => {
    simulateUpdate(options);
    setDialog({ type: "update" });
  };
  const showRequired = (updateReady: boolean) => {
    setDialog(null);
    setTestRequired({
      message: t("settings.testing.requiredMessage"),
      updateReady,
    });
  };
  const showToasts = () => {
    toast(t("settings.testing.toastSuccess"), { tone: "success", detail: t("settings.testing.toastSuccessDetail") });
    toast(t("settings.testing.toastPlain"));
    toast(t("settings.testing.toastWarning"), { tone: "warning", detail: t("settings.testing.toastWarningDetail") });
    toast(t("settings.testing.toastError"), { tone: "danger", detail: t("settings.testing.toastErrorDetail") });
  };

  return (
    <>
      <Group title={t("settings.testing.updates")}>
        <Row label={t("settings.testing.available.label")} description={t("settings.testing.available.description")}>
          <Button onClick={() => showUpdate({})}>{t("common.show")}</Button>
        </Row>
        <Row label={t("settings.testing.downloaded.label")} description={t("settings.testing.downloaded.description")}>
          <Button onClick={() => showUpdate({ ready: true })}>{t("common.show")}</Button>
        </Row>
        <Row label={t("settings.testing.fails.label")} description={t("settings.testing.fails.description")}>
          <Button onClick={() => showUpdate({ fail: true })}>{t("common.show")}</Button>
        </Row>
        <Show when={updater.simulated()}>
          <Row label={t("settings.testing.pretend.label")} description={t("settings.testing.pretend.description")}>
            <Button variant="ghost" onClick={clearSimulatedUpdate}>
              {t("settings.testing.clear")}
            </Button>
          </Row>
        </Show>
      </Group>
      <Group title={t("settings.testing.required")}>
        <Row label={t("settings.testing.requiredReady.label")} description={t("settings.testing.requiredReady.description")}>
          <Button onClick={() => showRequired(true)}>{t("common.show")}</Button>
        </Row>
        <Row label={t("settings.testing.offline.label")} description={t("settings.testing.offline.description")}>
          <Button onClick={() => showRequired(false)}>{t("common.show")}</Button>
        </Row>
      </Group>
      <Group title={t("settings.testing.popups")}>
        <Row label={t("settings.testing.welcome.label")} description={t("settings.testing.welcome.description")}>
          <Button onClick={() => setDialog({ type: "welcome" })}>{t("common.show")}</Button>
        </Row>
        <Row label={t("settings.testing.whatsNew.label")} description={t("settings.testing.whatsNew.description")}>
          <Button onClick={() => setDialog({ type: "changelog" })}>{t("common.show")}</Button>
        </Row>
        <Row label={t("settings.testing.loader.label")} description={t("settings.testing.loader.description")}>
          <Button onClick={() => setSplashReplay((n) => n + 1)}>{t("settings.testing.play")}</Button>
        </Row>
        <Row label={t("settings.testing.messages.label")} description={t("settings.testing.messages.description")}>
          <Button onClick={showToasts}>{t("common.show")}</Button>
        </Row>
      </Group>
    </>
  );
}

const osNames: Record<string, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };
const archNames: Record<string, string> = { x86_64: "x64", aarch64: "ARM64", x86: "x86" };

function About() {
  const platform = () =>
    [osNames[store.hostOs] ?? store.hostOs, archNames[store.hostArch] ?? store.hostArch].filter(Boolean).join(" · ");

  return (
    <div class="about">
      <header class="about-header">
        <div class="about-mark">
          <StarMark size={64} />
        </div>
        <div class="about-identity">
          <h2 class="about-name">
            Starex
            <Show when={store.testBuild}>
              <span class="about-test-badge">{t("settings.about.testBadge")}</span>
            </Show>
          </h2>
          <p class="about-tagline">{t("settings.about.tagline")}</p>
        </div>
      </header>

      <Show when={store.testBuild}>
        {(build) => (
          <p class="about-test-note">{t("settings.about.testNote", { build: build() })}</p>
        )}
      </Show>

      <dl class="about-details setting-card">
        <div class="about-row">
          <dt>{t("settings.about.version")}</dt>
          <dd>{versionLabel()}</dd>
        </div>
        <div class="about-row">
          <dt>{t("settings.about.platform")}</dt>
          <dd>{platform()}</dd>
        </div>
        <div class="about-row">
          <dt>{t("settings.about.license")}</dt>
          <dd>PolyForm Strict</dd>
        </div>
      </dl>

      <div class="about-actions">
        <Button icon={<Bug />} onClick={() => void api.openLink(`${store.repository}/issues/new/choose`)}>
          {t("settings.about.report")}
        </Button>
      </div>

      <CreatorCredit />
    </div>
  );
}

const CREATOR = "inthecayenne";

function CreatorCredit() {
  const [avatarFailed, setAvatarFailed] = createSignal(false);
  return (
    <div class="about-credit">
      <span class="about-credit-text">
        {t("settings.about.madeWith")} <Heart class="about-credit-heart" aria-label={t("settings.about.love")} /> {t("settings.about.by")}
      </span>
      <button
        type="button"
        class="creator-pill"
        title={t("settings.about.onX", { name: CREATOR })}
        onClick={() => void api.openLink(`https://x.com/${CREATOR}`)}
      >
        <Show when={!avatarFailed()} fallback={<span class="creator-avatar creator-avatar-fallback">{CREATOR[0]?.toUpperCase()}</span>}>
          <img
            class="creator-avatar"
            src={`https://unavatar.io/x/${CREATOR}`}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        </Show>
        <span class="creator-handle">@{CREATOR}</span>
      </button>
    </div>
  );
}

function SteamSettings() {
  const [key, setKey] = createSignal(store.settings.steamApiKey);
  const [steamId, setSteamId] = createSignal(store.settings.steamId);
  const [reveal, setReveal] = createSignal(false);
  const [account] = createResource(() => api.steamAccount().catch(() => null));
  const dirty = () => key().trim() !== store.settings.steamApiKey || steamId().trim() !== store.settings.steamId;
  const placeholder = () => {
    const found = account();
    return found ? `${found.steamId} (${found.name || t("settings.steam.foundInSteam")})` : t("settings.steam.idPlaceholder");
  };
  return (
    <Group title={t("settings.steam.group")}>
      <div class="setting-stack">
        <div class="switch-copy">
          <span class="switch-label">{t("settings.steam.label")}</span>
          <span class="switch-description">{t("settings.steam.description")}</span>
        </div>
        <div class="input-row">
          <input
            class="input mono"
            type={reveal() ? "text" : "password"}
            placeholder={t("settings.steam.keyPlaceholder")}
            value={key()}
            spellcheck={false}
            autocomplete="off"
            onInput={(e) => setKey(e.currentTarget.value)}
          />
          <Button
            variant="secondary"
            onClick={() => setReveal((v) => !v)}
            icon={reveal() ? <EyeOff /> : <Eye />}
            aria-label={reveal() ? t("settings.hideKey") : t("settings.showKey")}
          />
        </div>
        <div class="input-row">
          <input
            class="input mono"
            placeholder={placeholder()}
            value={steamId()}
            spellcheck={false}
            autocomplete="off"
            onInput={(e) => setSteamId(e.currentTarget.value)}
          />
          <Button
            variant="primary"
            disabled={!dirty()}
            onClick={() => void saveSettings({ steamApiKey: key().trim(), steamId: steamId().trim() })}
          >
            {t("common.save")}
          </Button>
        </div>
        <button type="button" class="text-link" onClick={() => void api.openLink("https://steamcommunity.com/dev/apikey")}>
          {t("settings.steam.getKey")} <ArrowUpRight />
        </button>
      </div>
    </Group>
  );
}
