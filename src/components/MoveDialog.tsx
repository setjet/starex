import { open } from "@tauri-apps/plugin-dialog";
import { createSignal, Match, onCleanup, Show, Switch } from "solid-js";
import { api, errorRaw } from "../lib/api";
import { backendText } from "../lib/backendText";
import { bytes } from "../lib/format";
import { cancelTask, moveGame, moveProgress, setDialog, storageOverview } from "../lib/store";
import type { Game, MovePlan } from "../lib/types";
import { CircleX, TriangleAlert } from "./icons";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Progress, Spinner } from "./ui/Spinner";
import { t } from "../lib/i18n";

const CANCELLED = "The move was cancelled.";
const PARENT_KEY = "starex.moveParent";

function rememberedParent(): string | undefined {
  try {
    return localStorage.getItem(PARENT_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function rememberParent(dir: string) {
  try {
    localStorage.setItem(PARENT_KEY, dir);
  } catch {
  }
}

export function MoveDialog(props: { game: Game; fromSettings?: boolean }) {
  const [parent, setParent] = createSignal("");
  const [plan, setPlan] = createSignal<MovePlan | null>(null);
  const [planning, setPlanning] = createSignal(false);
  const [error, setError] = createSignal("");
  const [moving, setMoving] = createSignal(false);
  const [cancelling, setCancelling] = createSignal(false);

  const close = () => setDialog(props.fromSettings ? { type: "settings", section: "storage" } : null);
  onCleanup(() => {
    if (moving()) void cancelTask(props.game.id);
  });

  const knownSize = () => plan()?.bytes ?? storageOverview()?.games.find((s) => s.gameId === props.game.id)?.bytes;
  const fits = () => {
    const p = plan();
    return !p || p.sameDrive || !p.drive || p.drive.free >= p.bytes * 1.02;
  };
  const task = () => {
    const p = moveProgress();
    return p?.gameId === props.game.id ? p : null;
  };
  const cleaning = () => task()?.task === "cleanup";
  const fraction = () => {
    const p = task()?.progress;
    return task()?.task === "move" && p && p.totalBytes > 0 ? Math.min(1, p.doneBytes / p.totalBytes) : null;
  };

  const choose = async () => {
    const picked = await open({ directory: true, title: t("move.choose"), defaultPath: parent() || rememberedParent() });
    if (typeof picked !== "string") return;
    setParent(picked);
    setError("");
    setPlan(null);
    setPlanning(true);
    try {
      setPlan(await api.movePlan(props.game.id, picked));
    } catch (e) {
      setError(errorRaw(e));
    } finally {
      setPlanning(false);
    }
  };

  const start = async () => {
    if (!plan() || !fits() || moving()) return;
    setError("");
    setCancelling(false);
    setMoving(true);
    try {
      await moveGame(props.game.id, parent());
      rememberParent(parent());
      setMoving(false);
      close();
    } catch (e) {
      setMoving(false);
      if (errorRaw(e) !== CANCELLED) setError(errorRaw(e));
    }
  };

  const stop = () => {
    setCancelling(true);
    void cancelTask(props.game.id);
  };

  return (
    <Dialog
      title={t("move.title", { name: props.game.name })}
      description={t("move.description")}
      onClose={close}
      busy={moving()}
      size="md"
      class="move-dialog"
      footer={
        <Show
          when={moving()}
          fallback={
            <>
              <div class="dialog-footer-spacer" />
              <Button variant="secondary" onClick={close}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" disabled={!plan() || !fits() || planning()} onClick={() => void start()}>
                {t("move.confirm")}
              </Button>
            </>
          }
        >
          <div class="dialog-footer-spacer" />
          <Button variant="secondary" onClick={stop} disabled={cancelling() || cleaning() || !!plan()?.sameDrive}>
            {t("common.cancel")}
          </Button>
        </Show>
      }
    >
      <Show
        when={moving()}
        fallback={
          <div class="form">
            <div class="field">
              <div class="field-label-row">
                <span class="field-label">{t("move.from")}</span>
                <Show when={knownSize() !== undefined}>
                  <span class="move-size">{bytes(knownSize() ?? 0)}</span>
                </Show>
              </div>
              <p class="github-dir mono" title={props.game.installDir}>
                {props.game.installDir}
              </p>
            </div>

            <div class="field">
              <div class="field-label-row">
                <span class="field-label">{t("move.to")}</span>
                <Button variant="ghost" size="sm" onClick={() => void choose()} disabled={planning()} data-autofocus>
                  {parent() ? t("settings.change") : t("settings.choose")}
                </Button>
              </div>
              <Switch>
                <Match when={planning()}>
                  <p class="github-dir move-pending">
                    <Spinner size={14} />
                    <span>{t("move.checking")}</span>
                  </p>
                </Match>
                <Match when={plan()}>
                  {(p) => (
                    <p class="github-dir mono" title={p().target}>
                      {p().target}
                    </p>
                  )}
                </Match>
                <Match when={true}>
                  <button type="button" class="github-dir move-empty" onClick={() => void choose()}>
                    {t("move.none")}
                  </button>
                </Match>
              </Switch>
              <Show when={plan()}>
                {(p) => (
                  <span class="field-description">
                    {p().sameDrive
                      ? t("move.sameDrive")
                      : p().drive
                        ? t("move.otherDrive", { drive: p().drive?.name ?? "", free: bytes(p().drive?.free ?? 0) })
                        : t("move.otherDriveUnknown")}
                  </span>
                )}
              </Show>
            </div>

            <Show when={!fits() && plan()}>
              {(p) => (
                <p class="callout" data-level="warn">
                  <TriangleAlert />
                  <span>
                    {t("move.noSpace", { drive: p().drive?.name ?? "", need: bytes(p().bytes), free: bytes(p().drive?.free ?? 0) })}
                  </span>
                </p>
              )}
            </Show>
            <Show when={error()}>
              <p class="callout" data-level="error">
                <CircleX />
                <span>{backendText(error())}</span>
              </p>
            </Show>
          </div>
        }
      >
        <div class="form">
          <div class="virus-check" role="status">
            <div class="virus-check-row">
              <Spinner size={16} />
              <span class="virus-check-title">
                {cancelling() ? t("move.cancelling") : cleaning() ? t("move.cleaning") : t("move.moving")}
              </span>
              <Show when={task()?.task === "move" && task()?.progress}>
                {(p) => (
                  <span class="virus-check-meta">
                    {t("github.of", { done: bytes(p().doneBytes), total: bytes(p().totalBytes) })}
                  </span>
                )}
              </Show>
            </div>
            <Progress value={plan()?.sameDrive || cleaning() ? null : fraction()} />
          </div>
          <p class="field-description">{t("move.keepOpen")}</p>
        </div>
      </Show>
    </Dialog>
  );
}
