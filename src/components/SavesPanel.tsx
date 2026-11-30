import { createResource, Show } from "solid-js";
import { api } from "../lib/api";
import { timeAgo } from "../lib/format";
import { backupSaves, savesVersion, setDialog } from "../lib/store";
import type { Game } from "../lib/types";
import { Button } from "./ui/Button";
import { t, tn } from "../lib/i18n";

export function SavesPanel(props: { game: Game }) {
  const [backups] = createResource(
    () => [props.game.id, props.game.saveDir, savesVersion()] as const,
    ([id]) => api.listSaveBackups(id).catch(() => []),
  );
  const latest = () => backups()?.[0];

  return (
    <section class="panel" aria-labelledby="saves-title">
      <header class="panel-header-inline">
        <h2 id="saves-title" class="panel-eyebrow">
          {t("savesPanel.title")}
        </h2>
        <Button variant="ghost" size="sm" onClick={() => setDialog({ type: "properties", id: props.game.id, tab: "saves" })}>
          {props.game.saveDir ? t("savesPanel.change") : t("savesPanel.setUp")}
        </Button>
      </header>

      <Show
        when={props.game.saveDir}
        fallback={
          <p class="panel-note">{t("savesPanel.empty")}</p>
        }
      >
        {(dir) => (
          <>
            <dl class="detail-list">
              <div>
                <dt>{t("savesPanel.folder")}</dt>
                <dd>
                  <button type="button" class="link-path" title={dir()} onClick={() => void api.reveal(props.game.id, "saves")}>
                    {dir()}
                  </button>
                </dd>
              </div>
              <div>
                <dt>{t("savesPanel.latest")}</dt>
                <dd>
                  <Show when={latest()} fallback={<span class="muted">{t("savesPanel.noneYet")}</span>}>
                    {(b) => (
                      <>
                        {timeAgo(b().at)} · {tn("count.file", b().files)}
                      </>
                    )}
                  </Show>
                </dd>
              </div>
              <Show when={!props.game.backupSaves}>
                <div>
                  <dt>{t("savesPanel.automatic")}</dt>
                  <dd class="muted">{t("savesPanel.off")}</dd>
                </div>
              </Show>
            </dl>
            <div class="panel-actions">
              <Button size="sm" onClick={() => void backupSaves(props.game.id)}>
                {t("savesPanel.backUp")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!backups()?.length}
                onClick={() => setDialog({ type: "saves", id: props.game.id })}
              >
                {t("savesPanel.restore")}
              </Button>
            </div>
          </>
        )}
      </Show>
    </section>
  );
}
