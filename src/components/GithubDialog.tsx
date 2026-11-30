import { open } from "@tauri-apps/plugin-dialog";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { api, errorRaw } from "../lib/api";
import { backendText } from "../lib/backendText";
import { bytes } from "../lib/format";
import { cancelTask, setDialog, store } from "../lib/store";
import type { GithubAsset, GithubRelease } from "../lib/types";
import { CircleX, Hourglass, ShieldAlert } from "./icons";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Progress, Spinner } from "./ui/Spinner";
import { locale, t } from "../lib/i18n";

export function GithubMark(props: { class?: string }) {
  return (
    <svg class={props.class} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const DIR_KEY = "starex.githubInstallDir";
function rememberedDir(): string | null {
  try {
    return localStorage.getItem(DIR_KEY);
  } catch {
    return null;
  }
}
function rememberDir(dir: string) {
  try {
    localStorage.setItem(DIR_KEY, dir);
  } catch {
  }
}

const TOO_FAST = "Wow, you're going too fast. Try again in a few minutes.";
const CANCELLED = "The download was cancelled.";

export function GithubDialog() {
  const [phase, setPhase] = createSignal<"enter" | "looking" | "release" | "installing">("enter");
  const [link, setLink] = createSignal("");
  const [release, setRelease] = createSignal<GithubRelease | null>(null);
  const [asset, setAsset] = createSignal<GithubAsset | null>(null);
  const [dir, setDir] = createSignal("");
  const [error, setError] = createSignal("");
  const [taskId, setTaskId] = createSignal<string | null>(null);
  const [cancelling, setCancelling] = createSignal(false);

  const close = () => setDialog(null);
  const stop = () => {
    const id = taskId();
    if (!id) return;
    setCancelling(true);
    void cancelTask(id);
  };
  onCleanup(stop);

  const find = async (e?: Event) => {
    e?.preventDefault();
    if (!link().trim() || phase() === "looking") return;
    setError("");
    setPhase("looking");
    try {
      const found = await api.githubLookup(link());
      setRelease(found);
      setAsset(found.assets[0] ?? null);
      setDir(rememberedDir() || found.installDir);
      setPhase("release");
    } catch (err) {
      setError(errorRaw(err));
      setPhase("enter");
    }
  };

  const browse = async () => {
    const picked = await open({ directory: true, title: t("github.chooseFolder"), defaultPath: dir() || undefined });
    if (typeof picked === "string") setDir(picked);
  };

  const install = async () => {
    const r = release();
    const a = asset();
    if (!r || !a || !dir()) return;
    const id = `github-${Date.now()}`;
    setError("");
    setCancelling(false);
    setTaskId(id);
    setPhase("installing");
    try {
      const folder = await api.githubInstall({
        owner: r.owner,
        repo: r.repo,
        tag: r.tag,
        asset: a.name,
        size: a.size,
        folder: dir(),
        taskId: id,
      });
      setTaskId(null);
      rememberDir(dir());
      setDialog({ type: "addFolder", path: folder, downloaded: true });
    } catch (err) {
      setTaskId(null);
      if (errorRaw(err) !== CANCELLED) setError(errorRaw(err));
      setPhase("release");
    }
  };

  const progress = () => {
    const id = taskId();
    return id ? store.tasks[id] : undefined;
  };
  const unpacking = () => (progress()?.task as string | undefined) === "unpack";
  const fraction = () => {
    const p = progress()?.progress;
    return p && p.totalBytes > 0 && !unpacking() ? Math.min(1, p.doneBytes / p.totalBytes) : null;
  };
  const published = (r: GithubRelease) => {
    if (!r.publishedAt) return null;
    const at = new Date(r.publishedAt);
    return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
  };

  return (
    <Dialog
      title={t("github.title")}
      description={t("github.description")}
      onClose={close}
      busy={phase() === "installing"}
      size="md"
      class="github-dialog"
      footer={
        <Switch>
          <Match when={phase() === "enter" || phase() === "looking"}>
            <div class="dialog-footer-spacer" />
            <Button variant="secondary" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" type="submit" form="github-form" disabled={!link().trim()} loading={phase() === "looking"}>
              {t("github.find")}
            </Button>
          </Match>
          <Match when={phase() === "release"}>
            <Button
              variant="ghost"
              onClick={() => {
                setError("");
                setPhase("enter");
              }}
            >
              {t("github.another")}
            </Button>
            <div class="dialog-footer-spacer" />
            <Button variant="secondary" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={() => void install()} disabled={!asset() || !dir()}>
              {t("github.install")}
            </Button>
          </Match>
          <Match when={phase() === "installing"}>
            <div class="dialog-footer-spacer" />
            <Button variant="secondary" onClick={stop} disabled={cancelling() || unpacking()}>
              {t("common.cancel")}
            </Button>
          </Match>
        </Switch>
      }
    >
      <Switch>
        <Match when={phase() === "enter" || phase() === "looking"}>
          <form id="github-form" class="form" onSubmit={(e) => void find(e)}>
            <label class="field">
              <span class="field-label">{t("github.link")}</span>
              <input
                class="input"
                value={link()}
                placeholder="github.com/owner/project"
                spellcheck={false}
                autocomplete="off"
                disabled={phase() === "looking"}
                onInput={(e) => setLink(e.currentTarget.value)}
                data-autofocus
              />
              <span class="field-description">{t("github.linkHint")}</span>
            </label>
            <Show when={error()}>
              <ErrorNote raw={error()} />
            </Show>
          </form>
        </Match>

        <Match when={(phase() === "release" || phase() === "installing") && release()}>
          {(r) => (
            <div class="form">
              <div class="github-release">
                <span class="github-release-mark">
                  <GithubMark />
                </span>
                <span class="github-release-copy">
                  <span class="github-release-repo">
                    <span class="github-release-owner">{r().owner}/</span>
                    {r().repo}
                  </span>
                  <span class="github-release-meta">
                    <span>{r().name}</span>
                    <Show when={r().name !== r().tag}>
                      <span class="mono">{r().tag}</span>
                    </Show>
                    <Show when={published(r())}>{(date) => <span>{date()}</span>}</Show>
                  </span>
                </span>
                <Show when={r().prerelease}>
                  <span class="badge" data-tone="info">
                    {t("github.prerelease")}
                  </span>
                </Show>
              </div>

              <Show
                when={phase() === "installing"}
                fallback={
                  <>
                    <div class="field">
                      <span class="field-label">{t("github.download")}</span>
                      <div class="candidates" role="radiogroup" aria-label={t("github.download")}>
                        <For each={r().assets}>
                          {(a) => (
                            <button
                              type="button"
                              role="radio"
                              class="candidate"
                              aria-checked={asset()?.name === a.name}
                              data-active={asset()?.name === a.name || undefined}
                              onClick={() => setAsset(a)}
                            >
                              <span class="candidate-radio" aria-hidden="true" />
                              <span class="candidate-path">{a.name}</span>
                              <span class="candidate-size">{bytes(a.size)}</span>
                            </button>
                          )}
                        </For>
                      </div>
                    </div>

                    <div class="field">
                      <div class="field-label-row">
                        <span class="field-label">{t("github.installTo")}</span>
                        <Button variant="ghost" size="sm" onClick={() => void browse()}>
                          {t("addFolder.browse")}
                        </Button>
                      </div>
                      <p class="github-dir mono" title={dir()}>
                        {dir()}
                      </p>
                      <span class="field-description">{t("github.installToHint")}</span>
                    </div>

                    <Show when={error()}>
                      <ErrorNote raw={error()} />
                    </Show>
                    <p class="safety-notice">
                      <ShieldAlert />
                      <span>{t("github.safety")}</span>
                    </p>
                  </>
                }
              >
                <div class="virus-check" role="status">
                  <div class="virus-check-row">
                    <Spinner size={16} />
                    <span class="virus-check-title">
                      {cancelling() ? t("github.cancelling") : unpacking() ? t("github.unpacking") : t("github.downloading")}
                    </span>
                    <Show when={!unpacking() && progress()?.progress}>
                      {(p) => (
                        <span class="virus-check-meta">
                          {p().totalBytes > 0
                            ? t("github.of", { done: bytes(p().doneBytes), total: bytes(p().totalBytes) })
                            : bytes(p().doneBytes)}
                        </span>
                      )}
                    </Show>
                  </div>
                  <Progress value={fraction()} />
                </div>
                <p class="field-description">{t("github.afterDownload")}</p>
              </Show>
            </div>
          )}
        </Match>
      </Switch>
    </Dialog>
  );
}

function ErrorNote(props: { raw: string }) {
  return (
    <Show
      when={props.raw === TOO_FAST}
      fallback={
        <p class="callout" data-level="error">
          <CircleX />
          <span>{backendText(props.raw)}</span>
        </p>
      }
    >
      <p class="callout github-slow" data-level="info">
        <Hourglass />
        <span>{backendText(props.raw)}</span>
      </p>
    </Show>
  );
}
