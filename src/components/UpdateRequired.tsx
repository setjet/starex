import { relaunch } from "@tauri-apps/plugin-process";
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api, errorText, events } from "../lib/api";
import { backendText } from "../lib/backendText";
import { recheckPolicy } from "../lib/policy";
import { setTestRequired } from "../lib/testing";
import type { VersionBlock } from "../lib/types";
import { StarMark } from "./StarMark";
import { Button } from "./ui/Button";
import { t } from "../lib/i18n";

export function UpdateRequired(props: { block: VersionBlock; preview?: boolean }) {
  let panel!: HTMLDivElement;
  const [phase, setPhase] = createSignal<"idle" | "downloading" | "installing" | "checking">("idle");
  const [progress, setProgress] = createSignal<number | null>(null);
  const [error, setError] = createSignal("");

  const onKey = (e: KeyboardEvent) => {
    const inside = panel.contains(e.target as Node);
    if (!inside || e.key === "Escape" || e.ctrlKey || e.metaKey || e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!inside) panel.querySelector<HTMLElement>("button")?.focus();
      return;
    }
    if (e.key === "Tab") {
      const items = [...panel.querySelectorAll<HTMLElement>("button:not([disabled])")];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  window.addEventListener("keydown", onKey, true);
  onCleanup(() => window.removeEventListener("keydown", onKey, true));
  onMount(() => queueMicrotask(() => panel.querySelector<HTMLElement>("button")?.focus()));

  const unlisten = events.updateProgress((p) => {
    setProgress(p.total ? Math.min(1, p.received / p.total) : null);
    if (p.total && p.received >= p.total) setPhase("installing");
  });
  onCleanup(() => void unlisten.then((stop) => stop()));

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const install = async () => {
    setError("");
    setPhase("downloading");
    setProgress(0);
    if (props.preview) {
      for (let step = 1; step <= 40; step++) {
        await wait(100);
        setProgress(step / 40);
      }
      setPhase("installing");
      await wait(1500);
      await relaunch().catch((e) => {
        setError(errorText(e));
        setPhase("idle");
      });
      return;
    }
    try {
      await api.installRequiredUpdate();
    } catch (e) {
      setError(errorText(e));
      setPhase("idle");
    }
  };

  const retry = async () => {
    setError("");
    setPhase("checking");
    if (props.preview) await wait(1200);
    else await recheckPolicy();
    setPhase("idle");
  };

  const busy = () => phase() !== "idle";

  return (
    <Portal>
      <div class="dialog-overlay update-required-overlay" onPointerDown={(e) => e.preventDefault()}>
        <div
          ref={panel}
          class="dialog dialog-sm update-required"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="update-required-title"
          aria-describedby="update-required-message"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <StarMark size={40} class="update-required-mark" />
          <h2 id="update-required-title" class="update-required-title">
            {t("update.required")}
          </h2>
          <p id="update-required-message" class="update-required-message">
            {backendText(props.block.message)}
          </p>

          <Show when={!props.block.updateReady && !busy()}>
            <p class="update-required-note">{t("update.offline")}</p>
          </Show>
          <Show when={error()}>
            <p class="update-required-note" data-tone="error">
              {error()}
            </p>
          </Show>

          <div class="update-required-actions">
            <Show
              when={props.block.updateReady}
              fallback={
                <Button variant="primary" full loading={phase() === "checking"} onClick={() => void retry()}>
                  {t("common.tryAgain")}
                </Button>
              }
            >
              <Button variant="primary" full loading={busy()} onClick={() => void install()}>
                {phase() === "installing"
                  ? t("update.installing")
                  : phase() === "downloading"
                    ? progress() === null
                      ? t("update.downloading")
                      : t("update.downloadingButton", { n: Math.round((progress() ?? 0) * 100) })
                    : t("update.now")}
              </Button>
            </Show>
            <Show when={props.preview}>
              <Button variant="ghost" full disabled={busy()} onClick={() => setTestRequired(null)}>
                {t("update.endTest")}
              </Button>
            </Show>
          </div>
        </div>
      </div>
    </Portal>
  );
}
