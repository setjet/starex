import { open } from "@tauri-apps/plugin-dialog";
import { createEffect, createResource, For, on, Show } from "solid-js";
import { api } from "../lib/api";
import { backendText } from "../lib/backendText";
import {
  addMod,
  cancelAddMod,
  confirmMod,
  kindLabel,
  listNames,
  loadMods,
  MOD_ARCHIVES,
  mods,
  moveMod,
  removeMod,
  setModEnabled,
  testMods,
  turnOffSuspects,
} from "../lib/mods";
import { setDialog, store } from "../lib/store";
import type { Game, ModEntry, ModSuspect } from "../lib/types";
import { ArrowDown, ArrowUp, ChevronDown, CircleCheck, Ellipsis, FileArchive, FolderOpen, Play, Plus, Puzzle, ShieldAlert, Trash2 } from "./icons";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Menu } from "./ui/Menu";
import { Spinner } from "./ui/Spinner";
import { t, tn } from "../lib/i18n";

export function ModsPanel(props: { game: Game }) {
  const id = () => props.game.id;
  const list = () => mods.lists[id()];
  const adding = () => mods.adding[id()];
  const testing = () => !!mods.testing[id()];
  const busy = () => !!adding() || !!mods.changing[id()] || testing();
  const running = () => !!store.running[id()];
  const anyOn = () => (list() ?? []).some((m) => m.enabled);

  createEffect(on(id, (gameId) => void loadMods(gameId)));
  createEffect(
    on(running, (now, before) => {
      if (before && !now) void loadMods(id());
    }, { defer: true }),
  );
  const [antiCheat] = createResource(
    () => (props.game.source ? id() : null),
    (gameId) => api.modAntiCheat(gameId).catch(() => null),
  );

  const pickArchive = async () => {
    const picked = await open({ title: t("mods.chooseMod"), filters: [{ name: t("mods.archives"), extensions: MOD_ARCHIVES }] });
    if (typeof picked === "string") void addMod(id(), picked);
  };
  const pickFolder = async () => {
    const picked = await open({ directory: true, title: t("mods.chooseFolder") });
    if (typeof picked === "string") void addMod(id(), picked);
  };

  const summary = () => {
    const all = list() ?? [];
    if (testing()) return t("mods.testing");
    if (running()) return t("mods.closeToChange");
    if (all.length === 0) return t("mods.none");
    const on = all.filter((m) => m.enabled).length;
    const attention = all.filter((m) => m.enabled && m.warnings.length > 0).length;
    const state = `${tn("count.mod", all.length)} · ${on === all.length ? t("mods.allOn") : t("mods.someOn", { n: on })}`;
    return attention > 0 ? `${state} · ${tn("mods.attention", attention)}` : state;
  };

  return (
    <section class="panel panel-mods" aria-labelledby="mods-title">
      <header class="panel-header">
        <div class="panel-heading">
          <h2 id="mods-title" class="panel-title">
            {t("mods.title")}
          </h2>
          <p class="panel-subtitle">{summary()}</p>
        </div>
        <div class="mods-actions">
          <Show when={anyOn()}>
            <Button
              size="sm"
              variant="ghost"
              icon={<Play />}
              disabled={busy() || running()}
              title={t("mods.testHint")}
              onClick={() => void testMods(id(), props.game.name)}
            >
              {t("mods.test")}
            </Button>
          </Show>
          <Menu
            align="end"
            items={() => [
              { label: t("mods.fromArchive"), icon: <FileArchive />, onSelect: () => void pickArchive() },
              { label: t("mods.fromFolder"), icon: <FolderOpen />, onSelect: () => void pickFolder() },
            ]}
            trigger={(p) => (
              <Button size="sm" icon={<Plus />} disabled={busy() || running()} {...p}>
                {t("mods.add")}
                <ChevronDown class="mods-add-chevron" />
              </Button>
            )}
          />
        </div>
      </header>

      <Show when={antiCheat()}>
        {(name) => (
          <div class="mods-alert" role="note">
            <ShieldAlert />
            <span>{t("mods.antiCheat", { name: name() })}</span>
          </div>
        )}
      </Show>

      <Show when={testing()}>
        <div class="task mods-adding">
          <div class="task-row">
            <span class="task-label">
              <Spinner size={14} />
              {t("mods.testingNote", { name: props.game.name })}
            </span>
          </div>
        </div>
      </Show>

      <Show when={adding()}>
        {(name) => (
          <div class="task mods-adding">
            <div class="task-row">
              <span class="task-label">
                <Spinner size={14} />
                {t("mods.adding", { name: name() })}
              </span>
              <Button variant="ghost" size="sm" onClick={() => void cancelAddMod(id())}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
      </Show>

      <Show
        when={(list() ?? []).length > 0}
        fallback={
          <Show when={list() && !adding()}>
            <button type="button" class="mods-empty" disabled={running()} onClick={() => void pickArchive()}>
              <span class="mods-empty-icon">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M5 18.5C5 18.9644 5 19.1966 5.02567 19.3916C5.2029 20.7378 6.26222 21.7971 7.60842 21.9743C7.80337 22 8.03558 22 8.5 22H16.2C17.8802 22 18.7202 22 19.362 21.673C19.9265 21.3854 20.3854 20.9265 20.673 20.362C21 19.7202 21 18.8802 21 17.2V9.98822C21 9.25445 21 8.88757 20.9171 8.5423C20.8436 8.2362 20.7224 7.94356 20.5579 7.67515C20.3724 7.3724 20.113 7.11296 19.5941 6.59411L16.4059 3.40589C15.887 2.88703 15.6276 2.6276 15.3249 2.44208C15.0564 2.27759 14.7638 2.15638 14.4577 2.08289C14.1124 2 13.7455 2 13.0118 2H8.5C8.03558 2 7.80337 2 7.60842 2.02567C6.26222 2.2029 5.2029 3.26222 5.02567 4.60842C5 4.80337 5 5.03558 5 5.5M9 14.5L11.5 12L9 9.5M5 9.5L2.5 12L5 14.5"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </span>
              <span class="mods-empty-title">{t("mods.emptyTitle")}</span>
              <span class="mods-empty-detail">{t("mods.emptyText")}</span>
            </button>
          </Show>
        }
      >
        <ul class="mod-list">
          <For each={list()}>
            {(mod, index) => (
              <ModRow
                game={props.game}
                mod={mod}
                first={index() === 0}
                last={index() === (list()?.length ?? 1) - 1}
                busy={busy() || running()}
              />
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

function ModRow(props: { game: Game; mod: ModEntry; first: boolean; last: boolean; busy: boolean }) {
  const gameId = () => props.game.id;
  const changing = () => mods.changing[gameId()] === props.mod.id;

  const note = (): { tone: string; text: string; title?: string } | null => {
    const m = props.mod;
    const warning = m.warnings[0];
    if (warning) {
      const more = m.warnings.length > 1 ? t("mods.more", { n: m.warnings.length - 1 }) : "";
      return { tone: "warn", text: `${backendText(warning.message)}${more}`, title: m.warnings.map((w) => backendText(w.message)).join("\n") };
    }
    if (!m.enabled) return null;
    if (m.lastLaunch?.outcome === "crashed") return { tone: "warn", text: t("mods.crashedLast") };
    if (m.lastLaunch?.outcome === "failedToLoad") {
      return { tone: "warn", text: t("mods.failedLast"), title: m.lastLaunch.detail ?? undefined };
    }
    const lost = m.overriddenBy[0];
    if (lost) {
      const vars = { files: tn("count.file", lost.files), name: lost.name };
      return { tone: "quiet", text: m.overriddenBy.length > 1 ? t("mods.replacedByOthers", vars) : t("mods.replacedBy", vars) };
    }
    const won = m.overrides[0];
    if (won) {
      const vars = { files: tn("count.sharedFile", won.files), name: won.name };
      return { tone: "info", text: m.overrides.length > 1 ? t("mods.winsOthers", vars) : t("mods.wins", vars) };
    }
    if (m.scan?.status === "unavailable") return { tone: "warn", text: t("mods.notScanned") };
    return null;
  };

  return (
    <li class="mod" data-off={!props.mod.enabled || undefined}>
      <span class="mod-icon" aria-hidden="true">
        <Show when={changing()} fallback={<Puzzle />}>
          <Spinner size={14} />
        </Show>
      </span>
      <div class="mod-copy">
        <span class="mod-name" title={props.mod.name}>
          {props.mod.name}
        </span>
        <span class="mod-meta">
          {kindLabel(props.mod.kind)} · {tn("count.file", props.mod.files)}
          <Show when={props.mod.enabled && props.mod.replaces > 0}>{t("mods.replaces", { files: tn("count.gameFile", props.mod.replaces) })}</Show>
          <Show when={props.mod.enabled && props.mod.lastLaunch?.outcome === "worked"}>{t("mods.workedLast")}</Show>
        </span>
        <Show when={note()}>
          {(n) => (
            <span class="mod-note" data-tone={n().tone} title={n().title}>
              {n().text}
            </span>
          )}
        </Show>
      </div>
      <button
        type="button"
        role="switch"
        class="switch"
        aria-label={t("mods.switch", { name: props.mod.name })}
        aria-checked={props.mod.enabled}
        data-checked={props.mod.enabled || undefined}
        disabled={props.busy}
        onClick={() => void setModEnabled(gameId(), props.mod, !props.mod.enabled)}
      >
        <span class="switch-thumb" />
      </button>
      <Menu
        align="end"
        items={() => [
          ...(props.mod.warnings.some((w) => w.kind === "gameUpdated")
            ? [{ label: t("mods.stillWorks"), icon: <CircleCheck />, disabled: props.busy, onSelect: () => void confirmMod(gameId(), props.mod) }]
            : []),
          { label: t("mods.loadEarlier"), icon: <ArrowUp />, disabled: props.first || props.busy, onSelect: () => void moveMod(gameId(), props.mod, -1) },
          { label: t("mods.loadLater"), icon: <ArrowDown />, disabled: props.last || props.busy, onSelect: () => void moveMod(gameId(), props.mod, 1) },
          { label: t("mods.reveal"), icon: <FolderOpen />, onSelect: () => void api.revealMod(gameId(), props.mod.id) },
          { label: t("mods.remove"), icon: <Trash2 />, danger: true, separatorBefore: true, disabled: props.busy, onSelect: () => void removeMod(gameId(), props.mod) },
        ]}
        trigger={(p) => (
          <button type="button" class="mod-more" aria-label={t("mods.moreFor", { name: props.mod.name })} {...p}>
            <Ellipsis />
          </button>
        )}
      />
    </li>
  );
}

export function ModCrashDialog(props: { game: Game; suspects: ModSuspect[] }) {
  const names = () => listNames(props.suspects.map((s) => s.name));
  const one = () => props.suspects.length === 1;
  return (
    <Dialog
      title={t("mods.crashed", { name: props.game.name })}
      description={t(one() ? "mods.crashedOne" : "mods.crashedMany", { names: names() })}
      onClose={() => setDialog(null)}
      size="sm"
      footer={
        <>
          <div class="dialog-footer-spacer" />
          <Button variant="secondary" onClick={() => setDialog(null)}>
            {t("mods.keepOn")}
          </Button>
          <Button
            variant="primary"
            data-autofocus
            onClick={() => {
              setDialog(null);
              void turnOffSuspects(props.game.id, props.suspects.map((s) => s.id));
            }}
          >
            {one() ? t("mods.turnOffOne") : t("mods.turnOffMany")}
          </Button>
        </>
      }
    >
      <p class="panel-note">{one() ? t("mods.backOnOne") : t("mods.backOnMany")}</p>
    </Dialog>
  );
}
