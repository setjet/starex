import { open } from "@tauri-apps/plugin-dialog";
import { CircleX, FolderInput, Info, ShieldAlert, ShieldCheck, TriangleAlert } from "./icons";
import { createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { api, errorText } from "../lib/api";
import { archLabel, bytes } from "../lib/format";
import { backendText } from "../lib/backendText";
import { addGame, cancelTask, setDialog, store } from "../lib/store";
import { toast } from "../lib/toast";
import type { ExecutableCandidate, FolderInspection, ScanReport } from "../lib/types";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Progress, Spinner } from "./ui/Spinner";
import { locale, t, tn } from "../lib/i18n";

const packageLabel = (p: string) =>
  p === "microsoftGdk" ? "Microsoft GDK" : p === "steam" ? "Steam" : p === "msix" ? t("addFolder.package.msix") : p === "xboxContainer" ? t("addFolder.package.xboxContainer") : p;

const archName = (arch: string) =>
  arch === "universal" ? t("addFolder.arch.universal") : arch === "unknown" ? t("addFolder.arch.unknown") : (archLabel[arch] ?? arch);

export function AddGameDialog(props: { initialPath?: string; downloaded?: boolean }) {
  const [phase, setPhase] = createSignal<"choose" | "scanning" | "review" | "notGame">("choose");
  const [inspection, setInspection] = createSignal<FolderInspection | null>(null);
  const [name, setName] = createSignal("");
  const [exe, setExe] = createSignal<string | null>(null);
  const [args, setArgs] = createSignal("");
  const [useArt, setUseArt] = createSignal(true);
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [virus, setVirus] = createSignal<
    { state: "off" } | { state: "running"; taskId: string } | { state: "done"; report: ScanReport } | { state: "skipped" }
  >({ state: "off" });

  const stopScan = () => {
    const v = virus();
    if (v.state === "running") void cancelTask(v.taskId);
  };
  onCleanup(stopScan);
  let addedRoot: string | null = null;
  onCleanup(() => {
    const folder = props.downloaded ? props.initialPath : undefined;
    if (folder && !addedRoot?.toLowerCase().startsWith(folder.toLowerCase())) void api.githubDiscard(folder).catch(() => {});
  });

  const close = () => setDialog(null);

  const scanForViruses = async (folder: string) => {
    const taskId = `add-${Date.now()}`;
    setVirus({ state: "running", taskId });
    try {
      const report = await api.scanFolder(folder, taskId);
      const current = virus();
      if (current.state !== "running" || current.taskId !== taskId) return;
      setVirus(report.status === "cancelled" ? { state: "skipped" } : { state: "done", report });
    } catch (e) {
      setVirus({
        state: "done",
        report: {
          gameId: taskId,
          status: "unavailable",
          engine: "",
          filesScanned: 0,
          bytesScanned: 0,
          skipped: 0,
          threats: [],
          message: errorText(e),
          durationMs: 0,
          at: Math.floor(Date.now() / 1000),
        },
      });
    }
  };

  const scan = async (path: string) => {
    let folder = path;
    let preferred: string | null = null;
    if (/\.(exe|bat|cmd)$/i.test(path)) {
      preferred = path;
      folder = path.replace(/[\\/][^\\/]+$/, "");
    }
    setPhase("scanning");
    setError("");
    try {
      const result = await api.inspectFolder(folder);
      setInspection(result);
      if (!result.looksLikeGame && !store.testBuild) {
        setPhase("notGame");
        return;
      }
      setName(backendText(result.suggestedName));
      const first = result.candidates.find((c) => c.runnable);
      const match = preferred && result.candidates.find((c) => c.path.toLowerCase() === preferred?.toLowerCase());
      setExe(match ? match.path : (first?.path ?? preferred));
      setPhase("review");
      if (store.settings.scanNewGames) void scanForViruses(result.root);
    } catch (e) {
      setError(errorText(e));
      setPhase("choose");
    }
  };

  const choose = async () => {
    const picked = await open({ directory: true, title: t("addFolder.chooseFolder") });
    if (typeof picked === "string") await scan(picked);
  };

  const browseExe = async () => {
    const root = inspection()?.root;
    const picked = await open({
      title: t("addFolder.chooseExe"),
      defaultPath: root,
      filters: store.hostOs === "windows" ? [{ name: t("addFolder.programs"), extensions: ["exe", "bat", "cmd"] }] : undefined,
    });
    if (typeof picked === "string") setExe(picked);
  };

  onMount(() => {
    if (props.initialPath) void scan(props.initialPath);
  });

  const selected = (): ExecutableCandidate | undefined => inspection()?.candidates.find((c) => c.path === exe());
  const hasArt = () => {
    const a = inspection()?.artwork;
    return !!a && !!(a.banner || a.cover || a.logo || a.icon);
  };
  const scanning = () => virus().state === "running";
  const report = () => {
    const v = virus();
    return v.state === "done" ? v.report : null;
  };
  const threats = () => report()?.status === "threats";
  const canAdd = () =>
    !!exe() &&
    name().trim().length > 0 &&
    (selected()?.runnable ?? true) &&
    (!!inspection()?.looksLikeGame || !!store.testBuild) &&
    !scanning();
  const scanProgress = () => {
    const v = virus();
    const p = v.state === "running" ? store.tasks[v.taskId]?.progress : undefined;
    return p && p.totalFiles > 0 ? p : null;
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    const info = inspection();
    const executable = exe();
    if (!info || !executable || !canAdd()) return;
    setSaving(true);
    try {
      const r = report();
      const game = await addGame(
        { name: name().trim(), installDir: info.root, executable, launchArgs: args() },
        useArt() ? info.artwork : null,
        r ? { at: r.at, status: r.status, threats: r.threats.length, filesScanned: r.filesScanned } : null,
      );
      addedRoot = info.root;
      toast(t("addFolder.added", { name: game.name }), { tone: "success", detail: t("addFolder.addedDetail") });
      close();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={phase() === "notGame" ? t("addFolder.noGame") : t("addFolder.title")}
      description={
        phase() === "review" || phase() === "notGame"
          ? inspection()?.root
          : t("addFolder.description")
      }
      onClose={close}
      busy={saving()}
      size={phase() === "notGame" ? "sm" : "lg"}
      class={phase() === "notGame" ? "no-game" : undefined}
      footer={
        <Show
          when={phase() === "review"}
          fallback={
            <Show when={phase() === "notGame"}>
              <div class="dialog-footer-spacer" />
              <Button variant="secondary" onClick={close}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" onClick={() => void choose()}>
                {t("addFolder.another")}
              </Button>
            </Show>
          }
        >
          <Button
            variant="ghost"
            onClick={() => {
              stopScan();
              setVirus({ state: "off" });
              setPhase("choose");
            }}
            disabled={saving()}
          >
            {t("addFolder.another")}
          </Button>
          <div class="dialog-footer-spacer" />
          <Button variant="secondary" onClick={close} disabled={saving()}>
            {t("common.cancel")}
          </Button>
          <Button
            variant={threats() ? "destructive" : "primary"}
            type="submit"
            form="add-game-form"
            disabled={!canAdd()}
            loading={saving()}
          >
            {threats() ? t("addFolder.addAnyway") : t("addFolder.add")}
          </Button>
        </Show>
      }
    >
      <Switch>
        <Match when={phase() === "choose"}>
          <button type="button" class="dropzone" onClick={() => void choose()} data-autofocus>
            <FolderInput class="dropzone-icon" />
            <span class="dropzone-title">{t("addFolder.choose")}</span>
            <span class="dropzone-text">{t("addFolder.orDrop")}</span>
          </button>
          <Show when={error()}>
            <p class="callout" data-level="error">
              <CircleX />
              <span>{error()}</span>
            </p>
          </Show>
          <SafetyNotice />
        </Match>

        <Match when={phase() === "scanning"}>
          <div class="scanning" role="status">
            <Spinner size={22} />
            <span>{t("addFolder.scanning")}</span>
          </div>
        </Match>

        <Match when={phase() === "notGame"}>
          <p class="no-game-text">{t("addFolder.noGameText")}</p>
        </Match>

        <Match when={phase() === "review" && inspection()}>
          {(info) => (
            <form id="add-game-form" class="review" onSubmit={submit}>
              <div class="review-stats">
                <span>{tn("count.file", info().fileCount)}</span>
                <span>{bytes(info().totalBytes)}</span>
                <Show when={info().package}>{(p) => <span>{packageLabel(p())}</span>}</Show>
                <Show when={info().hasManifest}>
                  <span data-tone="pass">{t("addFolder.manifest")}</span>
                </Show>
              </div>

              <Switch>
                <Match when={virus().state === "running"}>
                  <div class="virus-check" role="status">
                    <div class="virus-check-row">
                      <Spinner size={16} />
                      <span class="virus-check-title">{t("addFolder.scanningViruses")}</span>
                      <Show when={scanProgress()}>
                        {(p) => (
                          <span class="virus-check-meta">
                            {t("addFolder.of", { done: p().doneFiles.toLocaleString(locale()), total: tn("count.file", p().totalFiles) })}
                          </span>
                        )}
                      </Show>
                      <button type="button" class="virus-check-cancel" onClick={stopScan}>
                        {t("addFolder.skip")}
                      </button>
                    </div>
                    <Progress
                      value={scanProgress() ? (scanProgress()?.doneFiles ?? 0) / (scanProgress()?.totalFiles ?? 1) : null}
                    />
                  </div>
                </Match>
                <Match when={report()?.status === "clean" && report()}>
                  {(r) => (
                    <p class="virus-check virus-check-row" data-tone="clean">
                      <ShieldCheck />
                      <span class="virus-check-title">{t("addFolder.noThreats")}</span>
                      <span class="virus-check-meta">{t("addFolder.scanned", { files: tn("count.programFile", r().filesScanned) })}</span>
                    </p>
                  )}
                </Match>
                <Match when={threats() && report()}>
                  {(r) => (
                    <div class="callout" data-level="error">
                      <ShieldAlert />
                      <div class="callout-body">
                        <span>{t("addFolder.flagged", { files: tn("count.file", r().threats.length) })}</span>
                        <ul class="issue-list">
                          <For each={r().threats}>{(threat) => <li class="issue-path">{threat.path}</li>}</For>
                        </ul>
                      </div>
                    </div>
                  )}
                </Match>
                <Match when={report()?.status === "unavailable" && report()}>
                  {(r) => (
                    <p class="callout" data-level="warn">
                      <TriangleAlert />
                      <span>{r().message ? backendText(r().message ?? "") : t("addFolder.scanFailed")}</span>
                    </p>
                  )}
                </Match>
                <Match when={virus().state === "skipped"}>
                  <p class="virus-check virus-check-row">
                    <ShieldAlert />
                    <span class="virus-check-title">{t("addFolder.skipped")}</span>
                    <button type="button" class="virus-check-cancel" onClick={() => void scanForViruses(info().root)}>
                      {t("addFolder.scan")}
                    </button>
                  </p>
                </Match>
              </Switch>

              <For each={info().notes}>
                {(note) => (
                  <p class="callout" data-level={note.level}>
                    <Switch>
                      <Match when={note.level === "error"}>
                        <CircleX />
                      </Match>
                      <Match when={note.level === "warn"}>
                        <TriangleAlert />
                      </Match>
                      <Match when={note.level === "info"}>
                        <Info />
                      </Match>
                    </Switch>
                    <span>{backendText(note.text)}</span>
                  </p>
                )}
              </For>

              <label class="field">
                <span class="field-label">{t("addFolder.name")}</span>
                <input class="input" value={name()} onInput={(e) => setName(e.currentTarget.value)} data-autofocus />
              </label>

              <div class="field">
                <div class="field-label-row">
                  <span class="field-label">{t("addFolder.executable")}</span>
                  <Button variant="ghost" size="sm" onClick={() => void browseExe()}>
                    {t("addFolder.browse")}
                  </Button>
                </div>
                <Show
                  when={info().candidates.length > 0}
                  fallback={<p class="field-description">{t("addFolder.noExe")}</p>}
                >
                  <div class="candidates" role="radiogroup" aria-label={t("addFolder.executable")}>
                    <For each={info().candidates}>
                      {(c) => (
                        <button
                          type="button"
                          role="radio"
                          class="candidate"
                          aria-checked={exe() === c.path}
                          data-active={exe() === c.path || undefined}
                          data-invalid={!c.runnable || undefined}
                          onClick={() => setExe(c.path)}
                        >
                          <span class="candidate-radio" aria-hidden="true" />
                          <span class="candidate-path">{c.relative}</span>
                          <span class="candidate-meta">
                            <Show
                              when={c.runnable}
                              fallback={<span class="badge" data-tone="fail">{c.problem === "notExecutable" ? t("addFolder.notWindows") : t("addFolder.cantRun")}</span>}
                            >
                              <Show when={c.host === "emulated"}>
                                <span class="badge" data-tone="info">{store.hostOs === "macos" ? "Rosetta" : t("addFolder.emulated")}</span>
                              </Show>
                              <Show when={c.host === "compat"}>
                                <span class="badge" data-tone="info">Wine</span>
                              </Show>
                              <span class="badge">
                                {c.format === "batch" || c.format === "script" ? t("addFolder.script") : archName(c.arch ?? "unknown")}
                              </span>
                            </Show>
                            <span class="candidate-size">{bytes(c.size)}</span>
                          </span>
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
                <Show when={exe() && !selected()}>
                  <p class="field-description mono">{exe()}</p>
                </Show>
              </div>

              <label class="field">
                <span class="field-label">{t("addFolder.options")}</span>
                <input
                  class="input mono"
                  placeholder={t("addFolder.optionsPlaceholder")}
                  value={args()}
                  spellcheck={false}
                  onInput={(e) => setArgs(e.currentTarget.value)}
                />
              </label>

              <Show when={hasArt()}>
                <label class="art-found">
                  <input type="checkbox" checked={useArt()} onChange={(e) => setUseArt(e.currentTarget.checked)} />
                  <span>{t("addFolder.useArt")}</span>
                  <span class="art-found-kinds">
                    <For each={(["banner", "cover", "logo", "icon"] as const).filter((k) => info().artwork[k])}>
                      {(kind) => <span class="badge">{t(`artwork.kind.${kind}` as const)}</span>}
                    </For>
                  </span>
                </label>
              </Show>

              <SafetyNotice />
            </form>
          )}
        </Match>
      </Switch>
    </Dialog>
  );
}

function SafetyNotice() {
  return (
    <p class="safety-notice">
      <ShieldAlert />
      <span>{t("addFolder.safety")}</span>
    </p>
  );
}
