import { HardDrive } from "./icons";
import { Show } from "solid-js";
import { timeAgo } from "../lib/format";
import { store } from "../lib/store";
import { storeLabels } from "./ImportDialog";
import type { Game } from "../lib/types";
import { Spinner } from "./ui/Spinner";
import { t, tn } from "../lib/i18n";

type Tone = "ok" | "busy" | "warn" | "bad" | "idle" | "live";

const taskLabel = (task: "verify" | "baseline" | "scan") => t(`status.${task}` as const);

export function LocalStatus(props: { game: Game }) {
  const g = () => props.game;
  const task = () => store.tasks[g().id];

  const status = (): { tone: Tone; text: string } => {
    if (store.running[g().id]) return { tone: "live", text: t("status.playing") };
    const source = g().source;
    if (source) {
      if (store.notInstalled[g().id]) return { tone: "bad", text: t("status.notInstalled") };
      return { tone: "ok", text: t("status.installedWith", { store: storeLabels[source.store] }) };
    }
    const running = task();
    if (running) {
      const p = running.progress;
      const share = p.totalBytes > 0 ? p.doneBytes / p.totalBytes : p.totalFiles > 0 ? p.doneFiles / p.totalFiles : 0;
      return { tone: "busy", text: `${taskLabel(running.task)}${share > 0 ? ` · ${Math.round(share * 100)}%` : "…"}` };
    }
    if (g().lastScan?.status === "threats") return { tone: "bad", text: t("status.threats") };
    const v = g().lastVerification;
    if (!v) return { tone: "idle", text: t("status.notChecked") };
    if (v.status === "fail") {
      return { tone: "bad", text: v.missing > 0 ? t("status.missing", { files: tn("count.file", v.missing) }) : t("status.problems") };
    }
    if (v.status === "warn") return { tone: "warn", text: t("status.attention") };
    return { tone: "ok", text: t("status.upToDate") };
  };

  const detail = () => {
    const source = g().source;
    if (source) {
      return store.notInstalled[g().id]
        ? t("status.uninstalledIn", { store: storeLabels[source.store] })
        : t("status.storeKeeps", { store: storeLabels[source.store] });
    }
    const v = g().lastVerification;
    const parts = [v ? t("status.filesChecked", { when: timeAgo(v.at) }) : t("status.filesNotChecked")];
    const scan = g().lastScan;
    if (scan && scan.status !== "unavailable") parts.push(t("status.virusScan", { when: timeAgo(scan.at) }));
    return `${parts.join(" · ")}.`;
  };

  return (
    <div class="local-status" data-tone={status().tone} title={detail()} role="status">
      <span class="local-status-icon" aria-hidden="true">
        <Show when={status().tone === "busy"} fallback={<HardDrive />}>
          <Spinner size={16} />
        </Show>
      </span>
      <span class="local-status-copy">
        <span class="local-status-label">{t("status.label")}</span>
        <span class="local-status-value">
          {status().text}
        </span>
      </span>
    </div>
  );
}
