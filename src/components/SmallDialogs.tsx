import { createResource, createSignal, For, Show } from "solid-js";
import { api, errorText } from "../lib/api";
import { bytes } from "../lib/format";
import { launch, missingRuntimes, removeGame, restoreSaves, savesVersion, scan, scanReports, setDialog, store } from "../lib/store";
import { toast } from "../lib/toast";
import type { BackupReason, Game, Runtime } from "../lib/types";
import { beam } from "../lib/beam";
import { downloadUpdate, installUpdate, updater } from "../lib/updater";
import { StarMark } from "./StarMark";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { storeLabels } from "./ImportDialog";
import { locale, t, tn } from "../lib/i18n";

export function RemoveDialog(props: { game: Game }) {
  const [busy, setBusy] = createSignal(false);
  const [deleteFiles, setDeleteFiles] = createSignal(false);
  const confirm = async () => {
    setBusy(true);
    await removeGame(props.game.id, !props.game.source && deleteFiles());
    setBusy(false);
    setDialog(null);
  };
  return (
    <Dialog
      title={t("remove.title", { name: props.game.name })}
      description={
        props.game.source
          ? t("remove.store", { store: storeLabels[props.game.source.store] })
          : deleteFiles()
            ? t(store.hostOs === "windows" ? "remove.ownRecycle" : "remove.ownDelete")
            : t("remove.own")
      }
      onClose={() => setDialog(null)}
      busy={busy()}
      size="sm"
      footer={
        <>
          <div class="dialog-footer-spacer" />
          <Button variant="secondary" onClick={() => setDialog(null)} data-autofocus>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" loading={busy()} onClick={() => void confirm()}>
            {t("remove.confirm")}
          </Button>
        </>
      }
    >
      <Show when={!props.game.source}>
        <label class="risk-confirm remove-files">
          <input
            type="checkbox"
            checked={deleteFiles()}
            disabled={busy()}
            onChange={(e) => setDeleteFiles(e.currentTarget.checked)}
          />
          <span>{t("remove.deleteFiles")}</span>
        </label>
      </Show>
    </Dialog>
  );
}

const RESTART_HOLD_MS = 600;

export function UpdateDialog() {
  const [starting, setStarting] = createSignal(false);
  const working = () => starting() || updater.status() === "downloading" || updater.status() === "installing";

  const update = async (button: HTMLElement) => {
    if (starting()) return;
    setStarting(true);
    if (!updater.downloaded()) {
      void beam(button, "in");
      if (!(await downloadUpdate({ report: true }))) {
        setStarting(false);
        return;
      }
    }
    const burst = beam(button, "out");
    if (burst) {
      await burst;
      await new Promise((resolve) => setTimeout(resolve, RESTART_HOLD_MS));
    }
    await installUpdate();
    setStarting(false);
  };

  return (
    <Dialog title={t("update.title")} onClose={() => setDialog(null)} busy={working()} size="sm" bare class="update-popup">
      <StarMark size={40} class="update-required-mark" />
      <h2 class="update-required-title">{t("update.title")}</h2>
      <p class="update-required-message">{t("update.message", { version: updater.available()?.version ?? "" })}</p>

      <Show when={updater.status() === "error"}>
        <p class="update-required-note" data-tone="error">
          {updater.error()}
        </p>
      </Show>

      <div class="update-required-actions update-popup-actions">
        <Button variant="secondary" full onClick={() => setDialog(null)} disabled={working()}>
          {t("update.later")}
        </Button>
        <Button variant="primary" full loading={working()} onClick={(e) => void update(e.currentTarget)} data-autofocus>
          {working()
            ? updater.status() === "downloading"
              ? t("update.downloadingButton", { n: Math.round(updater.progress() * 100) })
              : t("update.installing")
            : updater.downloaded()
              ? t("update.restart")
              : t("update.now")}
        </Button>
      </div>
    </Dialog>
  );
}

const reasonLabel = (reason: BackupReason) => t(`backup.${reason}` as const);

export function SavesDialog(props: { game: Game }) {
  const [backups] = createResource(
    () => [props.game.id, savesVersion()] as const,
    ([id]) => api.listSaveBackups(id).catch(() => []),
  );
  const [confirming, setConfirming] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const restore = async (backupId: string) => {
    setBusy(true);
    const ok = await restoreSaves(props.game.id, backupId);
    setBusy(false);
    if (ok) setDialog(null);
  };

  return (
    <Dialog
      title={t("saves.title")}
      description={t("saves.description", { name: props.game.name })}
      onClose={() => setDialog(null)}
      busy={busy()}
      size="md"
    >
      <Show when={(backups() ?? []).length > 0} fallback={<p class="panel-note">{t("saves.none")}</p>}>
        <ul class="backup-list">
          <For each={backups()}>
            {(b) => (
              <li class="backup">
                <div class="backup-copy">
                  <span class="backup-when">{new Date(b.at * 1000).toLocaleString(locale())}</span>
                  <span class="backup-detail">
                    {reasonLabel(b.reason)} · {tn("count.file", b.files)} · {bytes(b.bytes)}
                    <Show when={b.device}>{(device) => <> · {t("saves.fromDevice", { device: device() })}</>}</Show>
                  </span>
                </div>
                <Show
                  when={confirming() === b.id}
                  fallback={
                    <Button size="sm" onClick={() => setConfirming(b.id)} disabled={busy()}>
                      {t("saves.restore")}
                    </Button>
                  }
                >
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(null)} disabled={busy()}>
                    {t("common.cancel")}
                  </Button>
                  <Button size="sm" variant="primary" loading={busy()} onClick={() => void restore(b.id)}>
                    {t("saves.confirm")}
                  </Button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Dialog>
  );
}

export function ThreatsDialog(props: { game: Game }) {
  const report = () => scanReports[props.game.id];
  return (
    <Dialog
      title={t("threats.title")}
      description={t("threats.description", { files: tn("count.file", props.game.lastScan?.threats ?? 0), name: props.game.name })}
      onClose={() => setDialog(null)}
      size="sm"
      footer={
        <>
          <Button variant="ghost" class="btn-danger-ghost" onClick={() => {
            setDialog(null);
            void launch(props.game.id, { threats: true });
          }}>
            {t("threats.playAnyway")}
          </Button>
          <div class="dialog-footer-spacer" />
          <Button variant="secondary" onClick={() => {
            setDialog(null);
            void scan(props.game.id);
          }}>
            {t("threats.scanAgain")}
          </Button>
          <Button variant="primary" onClick={() => setDialog(null)} data-autofocus>
            {t("threats.dontPlay")}
          </Button>
        </>
      }
    >
      <Show when={report()?.threats.length}>
        <ul class="issue-list">
          <For each={report()?.threats}>
            {(threat) => (
              <li class="issue">
                <span class="issue-kind" data-kind="missing">
                  {t("threats.threat")}
                </span>
                <span class="issue-path">{threat.path}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Dialog>
  );
}

export function RuntimesDialog(props: { game: Game; runtimes: Runtime[] }) {
  const [list, setList] = createSignal(props.runtimes);
  const [checking, setChecking] = createSignal(false);
  const [started, setStarted] = createSignal<Record<string, boolean>>({});

  const install = async (runtime: Runtime) => {
    try {
      await api.installRuntime(props.game.id, runtime.id);
      setStarted({ ...started(), [runtime.id]: true });
    } catch (e) {
      toast(t("runtimes.installFailed"), { tone: "danger", detail: errorText(e) });
    }
  };

  const checkAgain = async () => {
    setChecking(true);
    const missing = await missingRuntimes(props.game.id);
    setChecking(false);
    if (missing.length === 0) {
      setDialog(null);
      toast(t("runtimes.allInstalled"), { tone: "success" });
      void launch(props.game.id, { threats: true, runtimes: true });
    } else {
      setList(missing);
    }
  };

  return (
    <Dialog
      title={t("runtimes.title")}
      description={t(list().length === 1 ? "runtimes.descriptionOne" : "runtimes.descriptionMany", { name: props.game.name })}
      onClose={() => setDialog(null)}
      size="md"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              setDialog(null);
              void launch(props.game.id, { threats: true, runtimes: true });
            }}
          >
            {t("threats.playAnyway")}
          </Button>
          <div class="dialog-footer-spacer" />
          <Button variant="primary" loading={checking()} onClick={() => void checkAgain()} data-autofocus>
            {t("runtimes.checkAgain")}
          </Button>
        </>
      }
    >
      <ul class="backup-list">
        <For each={list()}>
          {(runtime) => (
            <li class="backup">
              <div class="backup-copy">
                <span class="backup-when">{runtime.name}</span>
                <span class="backup-detail">
                  {started()[runtime.id]
                    ? t("runtimes.finish")
                    : runtime.installer
                      ? t("runtimes.included")
                      : t("runtimes.microsoft")}
                </span>
              </div>
              <Button size="sm" variant={started()[runtime.id] ? "ghost" : "secondary"} onClick={() => void install(runtime)}>
                {runtime.installer ? t("runtimes.install") : t("runtimes.download")}
              </Button>
            </li>
          )}
        </For>
      </ul>
    </Dialog>
  );
}
