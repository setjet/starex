import { open } from "@tauri-apps/plugin-dialog";
import { Plus, Sparkles, Trash2, X } from "./icons";
import { createResource, createSignal, For, Index, Match, Show, Switch as SolidSwitch } from "solid-js";
import { api, fileUrl } from "../lib/api";
import { timeAgo } from "../lib/format";
import { generatedArt } from "../lib/art";
import { fetchArtwork, patchGame, type PropertiesTab, setArtwork, setDialog, setGameMods, store } from "../lib/store";
import type { ArtworkKind, EnvVar, Game, LaunchProfile, SaveLocation } from "../lib/types";
import { FadeImage } from "./GameArt";
import { Button, IconButton } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Switch } from "./ui/Switch";
import { t, tn } from "../lib/i18n";

type Tab = PropertiesTab;

const artSlots: ArtworkKind[] = ["banner", "cover", "logo", "icon"];

export function PropertiesDialog(props: { game: Game; tab?: Tab }) {
  const [tab, setTab] = createSignal<Tab>(
    props.game.source && (props.tab === "launch" || props.tab === "saves") ? "general" : (props.tab ?? "general"),
  );
  const [name, setName] = createSignal(props.game.name);
  const [showOnDiscord, setShowOnDiscord] = createSignal(props.game.showOnDiscord);
  const [modsOn, setModsOn] = createSignal(props.game.modsEnabled);
  const [antiCheatWarning, setAntiCheatWarning] = createSignal<string | null>(null);
  const [checkingMods, setCheckingMods] = createSignal(false);
  const [riskAccepted, setRiskAccepted] = createSignal(false);

  const changeMods = async (on: boolean) => {
    if (!on || !props.game.source) {
      setModsOn(on);
      return;
    }
    setCheckingMods(true);
    const antiCheat = await api.modAntiCheat(props.game.id).catch(() => null);
    setCheckingMods(false);
    if (antiCheat) {
      setRiskAccepted(false);
      setAntiCheatWarning(antiCheat);
    } else setModsOn(true);
  };
  const [profiles, setProfiles] = createSignal<LaunchProfile[]>(props.game.profiles.map((p) => ({ ...p, env: [...p.env] })));
  const [executable, setExecutable] = createSignal(props.game.executable);
  const [args, setArgs] = createSignal(props.game.launchArgs);
  const [workingDir, setWorkingDir] = createSignal<string | null>(props.game.workingDir);
  const [env, setEnv] = createSignal<EnvVar[]>(props.game.env.map((v) => ({ ...v })));
  const [preLaunch, setPreLaunch] = createSignal(props.game.preLaunch);
  const [runAsAdmin, setRunAsAdmin] = createSignal(props.game.runAsAdmin);
  const [saveDir, setSaveDir] = createSignal<string | null>(props.game.saveDir);
  const [backupSaves, setBackupSaves] = createSignal(props.game.backupSaves);
  const [suggestions] = createResource(
    () => (tab() === "saves" ? props.game.id : null),
    (id) => api.suggestSaveLocations(id).catch((): SaveLocation[] => []),
  );
  const [saving, setSaving] = createSignal(false);
  const [fetching, setFetching] = createSignal(false);

  const close = () => setDialog(null);

  const save = async (e: Event) => {
    e.preventDefault();
    setSaving(true);
    const saved = await patchGame(props.game.id, {
      name: name(),
      showOnDiscord: showOnDiscord(),
      profiles: profiles(),
      executable: executable(),
      launchArgs: args(),
      workingDir: workingDir(),
      env: env().filter((v) => v.key.trim()),
      preLaunch: preLaunch(),
      runAsAdmin: runAsAdmin(),
      saveDir: saveDir(),
      backupSaves: backupSaves(),
    });
    const modsSaved = !saved || modsOn() === props.game.modsEnabled || (await setGameMods(props.game.id, modsOn()));
    setSaving(false);
    if (saved && modsSaved) close();
  };

  const pickExe = async () => {
    const picked = await open({
      title: t("addFolder.chooseExe"),
      defaultPath: props.game.installDir,
      filters: store.hostOs === "windows" ? [{ name: t("addFolder.programs"), extensions: ["exe", "bat", "cmd"] }] : undefined,
    });
    if (typeof picked === "string") setExecutable(picked);
  };

  const pickDir = async () => {
    const picked = await open({ directory: true, title: t("props.chooseWorkingDir"), defaultPath: props.game.installDir });
    if (typeof picked === "string") setWorkingDir(picked);
  };

  const pickSaveDir = async () => {
    const picked = await open({ directory: true, title: t("props.chooseSaveDir") });
    if (typeof picked === "string") setSaveDir(picked);
  };

  const pickArt = async (kind: ArtworkKind) => {
    const picked = await open({
      title: t("props.chooseImage"),
      filters: [{ name: t("settings.images"), extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif"] }],
    });
    if (typeof picked === "string") await setArtwork(props.game.id, kind, picked);
  };

  const findArt = async () => {
    setFetching(true);
    await fetchArtwork(props.game.id, true);
    setFetching(false);
  };

  const live = () => store.games.find((g) => g.id === props.game.id) ?? props.game;

  return (
    <Dialog
      title={t("props.title")}
      description={props.game.name}
      onClose={close}
      busy={saving() || !!antiCheatWarning()}
      size="lg"
      footer={
        <>
          <Button variant="ghost" icon={<Trash2 />} class="btn-danger-ghost" onClick={() => setDialog({ type: "remove", id: props.game.id })}>
            {t("props.remove")}
          </Button>
          <div class="dialog-footer-spacer" />
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="properties-form" loading={saving()} disabled={!name().trim()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div class="tabs" role="tablist">
        <For each={(props.game.source ? ["general", "artwork"] : ["general", "launch", "saves", "artwork"]) as Tab[]}>
          {(item) => (
            <button
              type="button"
              role="tab"
              class="tab"
              aria-selected={tab() === item}
              data-active={tab() === item || undefined}
              onClick={() => setTab(item)}
            >
              {t(`props.tab.${item}` as const)}
            </button>
          )}
        </For>
      </div>

      <Show when={antiCheatWarning()}>
        {(name) => (
          <Dialog
            title={
              <>
                {t("props.antiCheat.before", { game: props.game.name })}
                <span class="anti-cheat-name">{name()}</span>
                {t("props.antiCheat.after", { game: props.game.name })}
              </>
            }
            label={t("props.antiCheat.label", { game: props.game.name, name: name() })}
            description={t("props.antiCheat.description", { name: name() })}
            onClose={() => setAntiCheatWarning(null)}
            size="sm"
            footer={
              <>
                <div class="dialog-footer-spacer" />
                <Button variant="secondary" data-autofocus onClick={() => setAntiCheatWarning(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="primary"
                  disabled={!riskAccepted()}
                  onClick={() => {
                    setAntiCheatWarning(null);
                    setModsOn(true);
                  }}
                >
                  {t("props.continue")}
                </Button>
              </>
            }
          >
            <label class="risk-confirm">
              <input type="checkbox" checked={riskAccepted()} onChange={(e) => setRiskAccepted(e.currentTarget.checked)} />
              <span>{t("props.riskConfirm")}</span>
            </label>
          </Dialog>
        )}
      </Show>

      <form id="properties-form" class="form" onSubmit={save}>
        <SolidSwitch>
          <Match when={tab() === "general"}>
            <label class="field">
              <span class="field-label">{t("addFolder.name")}</span>
              <input class="input" value={name()} onInput={(e) => setName(e.currentTarget.value)} data-autofocus />
            </label>
            <div class="setting-card">
              <Switch
                label={t("props.discord.label")}
                description={t("props.discord.description")}
                checked={showOnDiscord()}
                disabled={!store.settings.discordPresence}
                onChange={setShowOnDiscord}
              />
              <Show when={store.hostOs === "windows" && !props.game.source}>
                <Switch
                  label={t("props.admin.label")}
                  description={t("props.admin.description")}
                  checked={runAsAdmin()}
                  onChange={setRunAsAdmin}
                />
              </Show>
              <Switch
                label={t("props.mods.label")}
                description={t("props.mods.description")}
                checked={modsOn()}
                disabled={checkingMods()}
                onChange={(on) => void changeMods(on)}
              />
            </div>
          </Match>

          <Match when={tab() === "launch"}>
            <div class="field">
              <span class="field-label">{t("addFolder.executable")}</span>
              <div class="input-row">
                <input class="input mono" value={executable()} onInput={(e) => setExecutable(e.currentTarget.value)} spellcheck={false} />
                <Button onClick={() => void pickExe()}>{t("addFolder.browse")}</Button>
              </div>
            </div>
            <label class="field">
              <span class="field-label">{t("addFolder.options")}</span>
              <input
                class="input mono"
                value={args()}
                placeholder={t("props.optionsPlaceholder")}
                spellcheck={false}
                onInput={(e) => setArgs(e.currentTarget.value)}
              />
              <span class="field-description">{t("props.optionsHint")}</span>
            </label>
            <div class="field">
              <span class="field-label">{t("props.workingDir")}</span>
              <div class="input-row">
                <input
                  class="input mono"
                  value={workingDir() ?? ""}
                  placeholder={t("props.workingDirPlaceholder")}
                  readOnly
                />
                <Button onClick={() => void pickDir()}>{t("addFolder.browse")}</Button>
                <Show when={workingDir()}>
                  <IconButton label={t("props.useExeFolder")} variant="secondary" onClick={() => setWorkingDir(null)}>
                    <X />
                  </IconButton>
                </Show>
              </div>
            </div>
            <label class="field">
              <span class="field-label">{t("launch.before")}</span>
              <input
                class="input mono"
                value={preLaunch()}
                placeholder={t("props.beforePlaceholder")}
                spellcheck={false}
                onInput={(e) => setPreLaunch(e.currentTarget.value)}
              />
              <span class="field-description">{t("props.beforeHint")}</span>
            </label>
            <div class="field">
              <div class="field-label-row">
                <span class="field-label">{t("props.env")}</span>
                <Button variant="ghost" size="sm" icon={<Plus />} onClick={() => setEnv([...env(), { key: "", value: "" }])}>
                  {t("props.add")}
                </Button>
              </div>
              <Show when={env().length > 0} fallback={<span class="field-description">{t("props.envNone")}</span>}>
                <div class="env-list">
                  <Index each={env()}>
                    {(v, i) => (
                      <div class="input-row">
                        <input
                          class="input mono env-key"
                          placeholder={t("props.envName")}
                          value={v().key}
                          spellcheck={false}
                          onInput={(e) => setEnv(env().map((x, j) => (j === i ? { ...x, key: e.currentTarget.value } : x)))}
                        />
                        <input
                          class="input mono"
                          placeholder={t("props.envValue")}
                          value={v().value}
                          spellcheck={false}
                          onInput={(e) => setEnv(env().map((x, j) => (j === i ? { ...x, value: e.currentTarget.value } : x)))}
                        />
                        <IconButton label={t("props.removeVariable")} variant="secondary" onClick={() => setEnv(env().filter((_, j) => j !== i))}>
                          <X />
                        </IconButton>
                      </div>
                    )}
                  </Index>
                </div>
              </Show>
            </div>
            <div class="field">
              <div class="field-label-row">
                <span class="field-label">{t("props.profiles")}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Plus />}
                  onClick={() =>
                    setProfiles([
                      ...profiles(),
                      { id: newProfileId(), name: "", launchArgs: "", executable: null, env: [] },
                    ])
                  }
                >
                  {t("props.addProfile")}
                </Button>
              </div>
              <Show
                when={profiles().length > 0}
                fallback={
                  <span class="field-description">{t("props.profilesNone")}</span>
                }
              >
                <div class="profile-list">
                  <For each={profiles()}>
                    {(profile, i) => {
                      const update = (patch: Partial<LaunchProfile>) =>
                        setProfiles(profiles().map((p, j) => (j === i() ? { ...p, ...patch } : p)));
                      return (
                        <div class="profile-card">
                          <div class="input-row">
                            <input
                              class="input profile-name"
                              placeholder={t("props.profileName")}
                              value={profile.name}
                              onInput={(e) => update({ name: e.currentTarget.value })}
                            />
                            <input
                              class="input mono"
                              placeholder={t("addFolder.options")}
                              value={profile.launchArgs}
                              spellcheck={false}
                              onInput={(e) => update({ launchArgs: e.currentTarget.value })}
                            />
                            <IconButton
                              label={t("props.removeProfile")}
                              variant="secondary"
                              onClick={() => setProfiles(profiles().filter((_, j) => j !== i()))}
                            >
                              <X />
                            </IconButton>
                          </div>
                          <div class="profile-exe">
                            <span class="field-description mono">
                              {profile.executable ?? t("props.profileExe")}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                const picked = await open({
                                  title: t("props.profileExeTitle"),
                                  defaultPath: props.game.installDir,
                                  filters:
                                    store.hostOs === "windows" ? [{ name: t("addFolder.programs"), extensions: ["exe", "bat", "cmd"] }] : undefined,
                                });
                                if (typeof picked === "string") update({ executable: picked });
                              }}
                            >
                              {t("settings.change")}
                            </Button>
                            <Show when={profile.executable}>
                              <Button variant="ghost" size="sm" onClick={() => update({ executable: null })}>
                                {t("props.reset")}
                              </Button>
                            </Show>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </div>
          </Match>

          <Match when={tab() === "saves"}>
            <div class="field">
              <span class="field-label">{t("props.saveFolder")}</span>
              <div class="input-row">
                <input class="input mono" value={saveDir() ?? ""} placeholder={t("props.notSet")} readOnly />
                <Button onClick={() => void pickSaveDir()}>{t("addFolder.browse")}</Button>
                <Show when={saveDir()}>
                  <IconButton label={t("props.forgetSaveFolder")} variant="secondary" onClick={() => setSaveDir(null)}>
                    <X />
                  </IconButton>
                </Show>
              </div>
              <span class="field-description">{t("props.saveFolderHint")}</span>
            </div>

            <div class="field">
              <span class="field-label">{t("props.found")}</span>
              <Show
                when={!suggestions.loading}
                fallback={<span class="field-description">{t("props.looking")}</span>}
              >
                <Show
                  when={(suggestions() ?? []).length > 0}
                  fallback={
                    <span class="field-description">{t("props.noneFound")}</span>
                  }
                >
                  <div class="candidates" role="radiogroup" aria-label={t("props.suggested")}>
                    <For each={suggestions()}>
                      {(location) => (
                        <button
                          type="button"
                          role="radio"
                          class="candidate"
                          aria-checked={saveDir() === location.path}
                          data-active={saveDir() === location.path || undefined}
                          onClick={() => setSaveDir(location.path)}
                        >
                          <span class="candidate-radio" aria-hidden="true" />
                          <span class="candidate-path" title={location.path}>
                            {location.path}
                          </span>
                          <Show when={location.fromDatabase}>
                            <span class="badge" data-tone="info" title={t("props.fromDatabase")}>
                              {t("props.database")}
                            </span>
                          </Show>
                          <span class="candidate-size">
                            {tn("count.file", location.files)}
                            <Show when={location.modified}>{(at) => <> · {timeAgo(at())}</>}</Show>
                          </span>
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
              </Show>
            </div>

            <div class="setting-card">
              <Switch
                label={t("props.autoBackup.label")}
                description={t("props.autoBackup.description")}
                checked={backupSaves()}
                onChange={setBackupSaves}
                disabled={!saveDir()}
              />
            </div>
          </Match>

          <Match when={tab() === "artwork"}>
            <div class="art-grid">
              <For each={artSlots}>
                {(kind) => (
                  <div class="art-slot" data-kind={kind}>
                    <div class="art-preview" style={{ background: generatedArt(live().name, 0.8) }}>
                      <FadeImage
                        src={fileUrl(live().artwork[kind])}
                        fallback={<span class="art-empty">{t(`props.art.none.${kind}` as const)}</span>}
                      />
                    </div>
                    <div class="art-slot-copy">
                      <span class="art-slot-label">{t(`artwork.kind.${kind}` as const)}</span>
                      <span class="art-slot-hint">{t(`props.art.${kind}.hint` as const)}</span>
                    </div>
                    <div class="art-slot-actions">
                      <Button size="sm" onClick={() => void pickArt(kind)}>
                        {t("settings.choose")}
                      </Button>
                      <Show when={live().artwork[kind]}>
                        <Button size="sm" variant="ghost" onClick={() => void setArtwork(props.game.id, kind, null)}>
                          {t("mods.remove")}
                        </Button>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
            <div class="art-online">
              <div>
                <span class="art-slot-label">SteamGridDB</span>
                <span class="art-slot-hint">
                  <Show when={store.settings.steamgriddbKey} fallback={t("props.addKey")}>
                    {t("props.replacesAll", { name: live().name })}
                  </Show>
                </span>
              </div>
              <Button icon={<Sparkles />} loading={fetching()} disabled={!store.settings.steamgriddbKey} onClick={() => void findArt()}>
                {t("props.findArtwork")}
              </Button>
            </div>
          </Match>
        </SolidSwitch>
      </form>
    </Dialog>
  );
}

function newProfileId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
}
