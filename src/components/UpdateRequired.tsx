import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api, errorText, events } from "../lib/api";
import { recheckPolicy } from "../lib/policy";
import type { VersionBlock } from "../lib/types";
import { StarMark } from "./StarMark";
import { Button } from "./ui/Button";
import { Progress } from "./ui/Spinner";

/**
 * This version of Starex must update (the version policy). The popup cannot be closed: there is
 * no close button, Escape and clicks outside do nothing, and keyboard shortcuts stay inside it.
 * The backend also refuses to start games until Starex is updated.
 */
export function UpdateRequired(props: { block: VersionBlock }) {
  let panel!: HTMLDivElement;
  const [phase, setPhase] = createSignal<"idle" | "downloading" | "installing" | "checking">("idle");
  const [progress, setProgress] = createSignal<number | null>(null);
  const [error, setError] = createSignal("");

  // Keys belong to the popup alone: shortcuts, Escape and focus outside it are stopped.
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

  const install = async () => {
    setError("");
    setPhase("downloading");
    setProgress(0);
    try {
      // Restarts Starex once installed, so this only returns on failure.
      await api.installRequiredUpdate();
    } catch (e) {
      setError(errorText(e));
      setPhase("idle");
    }
  };

  const retry = async () => {
    setError("");
    setPhase("checking");
    await recheckPolicy();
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
            Update required
          </h2>
          <p id="update-required-message" class="update-required-message">
            {props.block.message}
          </p>

          <Show when={phase() === "downloading" || phase() === "installing"}>
            <div class="update-required-progress">
              <Progress value={phase() === "installing" ? null : progress()} />
              <span>
                {phase() === "installing"
                  ? "Installing. Starex restarts in a moment."
                  : progress() === null
                    ? "Downloading the update"
                    : `Downloading the update · ${Math.round((progress() ?? 0) * 100)}%`}
              </span>
            </div>
          </Show>

          <Show when={!props.block.updateReady && !busy()}>
            <p class="update-required-note">Connect to the internet to download the update.</p>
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
                  Try again
                </Button>
              }
            >
              <Button variant="primary" full loading={busy()} onClick={() => void install()}>
                {phase() === "installing" ? "Installing" : phase() === "downloading" ? "Downloading" : "Update now"}
              </Button>
            </Show>
          </div>
        </div>
      </div>
    </Portal>
  );
}
