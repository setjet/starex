import {
  Check,
  ChevronDown,
  CircleCheck,
  WifiOff,
  CircleX,
  Fingerprint,
  Info,
  Play,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Square,
  TriangleAlert,
} from "./icons";
import { createMemo, createResource, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { api, fileUrl } from "../lib/api";
import { generatedArt } from "../lib/art";
import { bytes, clock, duration, playtime, relativeTo, timeAgo } from "../lib/format";
import { backendText } from "../lib/backendText";
import {
  cancelTask,
  isStoreGame,
  lastPlayedOf,
  playtimeOf,
  launch,
  patchGame,
  recordBaseline,
  scan,
  scanReports,
  setDialog,
  stop,
  store,
  verify,
} from "../lib/store";
import type { CheckStatus, Game, VerifyReport } from "../lib/types";
import { ActivityPanel } from "./ActivityPanel";
import { FadeImage } from "./GameArt";
import { LocalStatus } from "./LocalStatus";
import { ModsPanel } from "./ModsPanel";
import { NotesPanel } from "./NotesPanel";
import { SavesPanel } from "./SavesPanel";
import { SteamPanels } from "./SteamPanels";
import { ProgressiveBlur } from "./ui/ProgressiveBlur";
import { Button } from "./ui/Button";
import { Menu } from "./ui/Menu";
import { Progress, Spinner } from "./ui/Spinner";
import { locale, t, tn } from "../lib/i18n";

export function GameView(props: { game: Game }) {
  const game = () => props.game;
  const [now, setNow] = createSignal(Date.now() / 1000);
  const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
  onCleanup(() => clearInterval(timer));

  return (
    <div class="game page-enter">
      <Hero game={game()} now={now()} />
      <div class="game-body">
        <StatsPanel game={game()} />
        <ActivityPanel game={game()} />
        <NotesPanel game={game()} />
        <Show when={isStoreGame(game()) && game().modsEnabled}>
          <ModsPanel game={game()} />
        </Show>
        <SteamPanels game={game()} />
        <Show when={!isStoreGame(game())}>
          <FilesPanel game={game()} />
        </Show>
        <Show when={!isStoreGame(game()) && game().modsEnabled}>
          <ModsPanel game={game()} />
        </Show>
        <Show when={!isStoreGame(game())}>
          <SavesPanel game={game()} />
          <LaunchPanel game={game()} />
        </Show>
      </div>
    </div>
  );
}

function Hero(props: { game: Game; now: number }) {
  const g = () => props.game;
  const startedAt = () => store.running[g().id];

  return (
    <section class="hero" aria-label={g().name}>
      <div class="hero-art" style={{ background: generatedArt(g().name, 1.35) }}>
        <FadeImage src={fileUrl(g().artwork.banner ?? g().artwork.cover)} class="hero-image" />
        <FadeImage src={fileUrl(g().artwork.banner ?? g().artwork.cover)} class="hero-image-mirror" />
        <ProgressiveBlur
          class="hero-blur"
          position="bottom"
          backgroundColor="var(--sx-hero-blend)"
          height="calc(0.62 * (100% - var(--hero-bleed)) + var(--hero-bleed))"
          blurAmount="10px"
        />
      </div>
      <div class="hero-content">
        <Show
          when={g().artwork.logo}
          fallback={<h1 class="hero-title">{g().name}</h1>}
        >
          <h1 class="hero-logo-wrap">
            <FadeImage
              src={fileUrl(g().artwork.logo)}
              alt={g().name}
              class="hero-logo"
              fallback={<span class="hero-title">{g().name}</span>}
            />
          </h1>
        </Show>

        <div class="hero-meta">
          <Show when={g().offline}>
            <span class="chip">
              <WifiOff />
              {t("game.offline")}
            </span>
          </Show>
          <Show when={g().lastScan?.status === "threats"}>
            <span class="chip" data-tone="fail">
              <ShieldX />
              {t("game.threats")}
            </span>
          </Show>
        </div>

        <div class="hero-actions">
          <Switch>
            <Match when={startedAt()}>
              {(at) => (
                <>
                  <div class="play-btn is-running" role="status">
                    <span class="play-pulse" aria-hidden="true" />
                    <span>{t("game.playing")}</span>
                    <span class="play-clock">{clock(props.now - at())}</span>
                  </div>
                  <Button variant="glass" size="lg" icon={<Square />} onClick={() => void stop(g().id)}>
                    {t("game.stop")}
                  </Button>
                </>
              )}
            </Match>
            <Match when={store.notInstalled[g().id]}>
              <button type="button" class="play-btn is-unavailable" disabled>
                <span>{t("game.notInstalled")}</span>
              </button>
            </Match>
            <Match when={true}>
              <div class="play-group" data-split={(!isStoreGame(g()) && g().profiles.length > 0) || undefined}>
                <button
                  type="button"
                  class="play-btn"
                  disabled={store.launching[g().id]}
                  onClick={() => void launch(g().id)}
                  data-autofocus
                >
                  <Show when={store.launching[g().id]} fallback={<Play class="play-icon" />}>
                    <Spinner size={18} />
                  </Show>
                  <span>{store.launching[g().id] ? t("game.starting") : t("game.play")}</span>
                </button>
                <Show when={!isStoreGame(g()) && g().profiles.length > 0}>
                  <Menu
                    align="start"
                    items={() => [
                      {
                        label: t("game.standard"),
                        icon: g().activeProfile ? <span class="menu-icon-space" /> : <Check />,
                        onSelect: () => void patchGame(g().id, { activeProfile: null }),
                      },
                      ...g().profiles.map((profile) => ({
                        label: profile.name,
                        icon: g().activeProfile === profile.id ? <Check /> : <span class="menu-icon-space" />,
                        onSelect: () => void patchGame(g().id, { activeProfile: profile.id }),
                      })),
                    ]}
                    trigger={(p) => (
                      <button type="button" class="play-profile" aria-label={t("game.profile")} {...p}>
                        <span>{g().profiles.find((x) => x.id === g().activeProfile)?.name ?? t("game.standard")}</span>
                        <ChevronDown />
                      </button>
                    )}
                  />
                </Show>
              </div>
            </Match>
          </Switch>

          <LocalStatus game={g()} />
        </div>
      </div>
    </section>
  );
}

const statusText = (status: CheckStatus) =>
  status === "warn" ? t("game.attention") : status === "fail" ? t("game.problems") : t("game.verified");

function StatusChip(props: { status: CheckStatus; at: number }) {
  return (
    <span class="chip" data-tone={props.status} title={t("game.checked", { when: timeAgo(props.at) })}>
      <StatusIcon status={props.status} />
      {statusText(props.status)}
    </span>
  );
}

function StatusIcon(props: { status: CheckStatus }) {
  return (
    <Switch>
      <Match when={props.status === "pass"}>
        <CircleCheck class="status-icon" data-tone="pass" />
      </Match>
      <Match when={props.status === "warn"}>
        <TriangleAlert class="status-icon" data-tone="warn" />
      </Match>
      <Match when={props.status === "fail"}>
        <CircleX class="status-icon" data-tone="fail" />
      </Match>
      <Match when={props.status === "info"}>
        <Info class="status-icon" data-tone="info" />
      </Match>
    </Switch>
  );
}

function FilesPanel(props: { game: Game }) {
  const id = () => props.game.id;
  const task = () => store.tasks[id()];
  const report = () => store.reports[id()];
  const [baseline, { refetch }] = createResource(id, (gameId) => api.baselineInfo(gameId).catch(() => null));

  const progress = createMemo(() => {
    const p = task()?.progress;
    if (!p) return null;
    if (p.totalBytes > 0) return p.doneBytes / p.totalBytes;
    if (p.totalFiles > 0) return p.doneFiles / p.totalFiles;
    return null;
  });

  const summary = () => {
    const v = props.game.lastVerification;
    if (!v) return t("files.notChecked");
    const kind = t(v.mode === "full" ? "files.fullCheckAt" : "files.quickCheckAt", { when: timeAgo(v.at) });
    const files = v.filesChecked > 0 ? ` · ${tn("count.file", v.filesChecked)}` : "";
    return `${kind}${files} · ${duration(v.durationMs)}`;
  };

  const record = async () => {
    const info = await recordBaseline(id());
    if (info) void refetch();
  };

  return (
    <section class="panel panel-files" aria-labelledby="files-title">
      <header class="panel-header">
        <div class="panel-heading">
          <h2 id="files-title" class="panel-title">
            {t("files.title")}
          </h2>
          <p class="panel-subtitle">{summary()}</p>
        </div>
        <Show when={props.game.lastVerification} fallback={<span class="chip">{t("files.notVerified")}</span>}>
          {(v) => <StatusChip status={v().status} at={v().at} />}
        </Show>
      </header>

      <Show when={task()}>
        {(current) => (
          <div class="task">
            <div class="task-row">
              <span class="task-label">
                <Spinner size={14} />
                {t(`files.task.${current().task}` as const)}
                <Show when={current().progress.totalFiles > 0}>
                  {" "}
                  ·{" "}
                  {t("files.of", {
                    done: current().progress.doneFiles.toLocaleString(locale()),
                    total: tn("count.file", current().progress.totalFiles),
                  })}
                </Show>
                <Show when={current().progress.totalBytes > 0}>
                  {" "}
                  · {t("files.of", { done: bytes(current().progress.doneBytes), total: bytes(current().progress.totalBytes) })}
                </Show>
              </span>
              <Button variant="ghost" size="sm" onClick={() => void cancelTask(id())}>
                {t("common.cancel")}
              </Button>
            </div>
            <Progress value={progress()} />
          </div>
        )}
      </Show>

      <Show when={!task() && report()}>{(r) => <CheckResult report={r()} />}</Show>

      <div class="baseline">
        <Fingerprint class="baseline-icon" />
        <div class="baseline-copy">
          <Show
            when={baseline()}
            fallback={
              <>
                <span class="baseline-title">{t("files.noBaseline")}</span>
                <span class="baseline-detail">{t("files.noBaselineText")}</span>
              </>
            }
          >
            {(b) => (
              <>
                <span class="baseline-title">{b().shipped ? t("files.manifest") : t("files.baselineRecorded")}</span>
                <span class="baseline-detail">
                  {tn("count.file", b().files)} · {bytes(b().totalBytes)}
                  <Show when={b().generatedAt}>{(at) => <> · {timeAgo(at())}</>}</Show>
                </span>
              </>
            )}
          </Show>
        </div>
      </div>

      <VirusRow game={props.game} busy={!!task()} />

      <footer class="panel-actions">
        <Button icon={<ShieldCheck />} disabled={!!task()} onClick={() => void verify(id(), "quick")}>
          {t("files.quick")}
        </Button>
        <Button icon={<ScanSearch />} disabled={!!task() || !baseline()} onClick={() => void verify(id(), "full")}>
          {t("files.full")}
        </Button>
        <Show when={!baseline()?.shipped}>
          <Button variant="ghost" icon={<Fingerprint />} disabled={!!task()} onClick={() => void record()}>
            {baseline() ? t("files.recordAgain") : t("files.record")}
          </Button>
        </Show>
      </footer>
    </section>
  );
}

function CheckResult(props: { report: VerifyReport }) {
  const [open, setOpen] = createSignal(false);
  const [showIssues, setShowIssues] = createSignal(false);
  const problems = () => props.report.checks.filter((c) => c.status === "warn" || c.status === "fail");
  const shown = () => (open() ? props.report.checks : problems());
  const headline = () => {
    const n = props.report.checks.length;
    if (props.report.status === "fail") return t("game.problems");
    if (props.report.status === "warn") return t("files.someAttention");
    return tn("files.allPassed", n);
  };

  return (
    <div class="check-result" data-tone={props.report.status}>
      <div class="check-summary">
        <StatusIcon status={props.report.status} />
        <span class="check-summary-title">{headline()}</span>
        <button type="button" class="check-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open()}>
          {open() ? t("files.hideDetails") : problems().length ? t("files.showAll") : t("files.details")}
        </button>
      </div>
      <Show when={shown().length > 0}>
        <ul class="checks">
          <For each={shown()}>
            {(check) => (
              <li class="check">
                <StatusIcon status={check.status} />
                <div class="check-copy">
                  <span class="check-title">{backendText(check.title)}</span>
                  <span class="check-detail">{backendText(check.detail)}</span>
                </div>
              </li>
            )}
          </For>
          <Show when={props.report.issues.length > 0}>
            <li class="issues">
              <button
                type="button"
                class="issues-toggle"
                onClick={() => setShowIssues((v) => !v)}
                aria-expanded={showIssues()}
              >
                {t(showIssues() ? "files.hideAffected" : "files.showAffected", {
                  files: tn("count.affectedFile", props.report.missing + props.report.modified),
                })}
              </button>
              <Show when={showIssues()}>
                <ul class="issue-list">
                  <For each={props.report.issues}>
                    {(issue) => (
                      <li class="issue">
                        <span class="issue-kind" data-kind={issue.kind}>
                          {issue.kind === "missing" ? t("files.missing") : issue.kind === "unreadable" ? t("files.unreadable") : t("files.changed")}
                        </span>
                        <span class="issue-path">{issue.path}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </li>
          </Show>
        </ul>
      </Show>
    </div>
  );
}

function VirusRow(props: { game: Game; busy: boolean }) {
  const last = () => props.game.lastScan;
  const report = () => scanReports[props.game.id];
  const title = () => {
    switch (last()?.status) {
      case "clean":
        return t("virus.clean");
      case "threats":
        return t("virus.found", { threats: tn("count.threat", last()?.threats ?? 0) });
      case "unavailable":
        return t("virus.unavailable");
      default:
        return t("virus.notScanned");
    }
  };
  const detail = () => {
    const l = last();
    if (!l) return t("virus.intro");
    if (l.status === "unavailable") return backendText(report()?.message ?? "") || t("virus.noAntivirus");
    return `${tn("count.programFile", l.filesScanned)} · ${timeAgo(l.at)}`;
  };

  return (
    <div class="baseline" data-tone={last()?.status}>
      <Switch fallback={<ShieldCheck class="baseline-icon" />}>
        <Match when={last()?.status === "threats"}>
          <ShieldX class="baseline-icon" />
        </Match>
        <Match when={last()?.status === "unavailable"}>
          <ShieldAlert class="baseline-icon" />
        </Match>
      </Switch>
      <div class="baseline-copy">
        <span class="baseline-title">{title()}</span>
        <span class="baseline-detail">{detail()}</span>
        <Show when={last()?.status === "threats" && report()?.threats.length}>
          <ul class="issue-list">
            <For each={report()?.threats}>
              {(threat) => (
                <li class="issue">
                  <span class="issue-kind" data-kind="missing">
                    {t("threats.threat")}
                  </span>
                  <span class="issue-path" title={threat.name ?? undefined}>
                    {threat.path}
                    {threat.name ? ` · ${threat.name}` : ""}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
      <Button size="sm" variant="ghost" class="baseline-action" disabled={props.busy} onClick={() => void scan(props.game.id)}>
        {last() ? t("virus.scanAgain") : t("virus.scan")}
      </Button>
    </div>
  );
}

function StatsPanel(props: { game: Game }) {
  return (
    <section class="panel stats-strip" aria-labelledby="stats-title">
      <div class="stats-main">
        <h2 id="stats-title" class="panel-eyebrow">
          {t("stats.playtime")}
          <Show when={props.game.storePlaytime?.totalSecs != null}>
            <span class="stat-source" title={t("stats.fromSteam")}>
              Steam
            </span>
          </Show>
        </h2>
        <p class="stat-big">{playtime(playtimeOf(props.game))}</p>
      </div>
      <dl class="stat-grid">
        <Show when={props.game.storePlaytime?.recentSecs != null}>
          <div>
            <dt>{t("stats.last2Weeks")}</dt>
            <dd>{playtime(props.game.storePlaytime?.recentSecs ?? 0)}</dd>
          </div>
        </Show>
        <div>
          <dt>{t("stats.sessions")}</dt>
          <dd>{props.game.sessions.toLocaleString(locale())}</dd>
        </div>
        <div>
          <dt>{t("stats.lastPlayed")}</dt>
          <dd>{lastPlayedOf(props.game) ? timeAgo(lastPlayedOf(props.game) ?? 0) : t("common.never")}</dd>
        </div>
        <div>
          <dt>{t("stats.added")}</dt>
          <dd>{timeAgo(props.game.addedAt)}</dd>
        </div>
      </dl>
    </section>
  );
}

function LaunchPanel(props: { game: Game }) {
  return (
    <section class="panel" aria-labelledby="launch-title">
      <header class="panel-header-inline">
        <h2 id="launch-title" class="panel-eyebrow">
          {t("launch.title")}
        </h2>
        <Button variant="ghost" size="sm" onClick={() => setDialog({ type: "properties", id: props.game.id, tab: "launch" })}>
          {t("launch.edit")}
        </Button>
      </header>
      <dl class="detail-list">
        <div>
          <dt>{t("launch.executable")}</dt>
          <dd class="mono" title={props.game.executable}>
            {relativeTo(props.game.installDir, props.game.executable)}
          </dd>
        </div>
        <div>
          <dt>{t("launch.options")}</dt>
          <dd class={props.game.launchArgs ? "mono" : "muted"}>{props.game.launchArgs || t("launch.none")}</dd>
        </div>
        <div>
          <dt>{t("launch.folder")}</dt>
          <dd>
            <button type="button" class="link-path" title={props.game.installDir} onClick={() => void api.reveal(props.game.id, "folder")}>
              {props.game.installDir}
            </button>
          </dd>
        </div>
        <Show when={props.game.env.length > 0}>
          <div>
            <dt>{t("launch.environment")}</dt>
            <dd class="muted">{tn("count.variable", props.game.env.length)}</dd>
          </div>
        </Show>
        <Show when={props.game.preLaunch}>
          <div>
            <dt>{t("launch.before")}</dt>
            <dd class="mono" title={props.game.preLaunch}>
              {props.game.preLaunch}
            </dd>
          </div>
        </Show>
        <Show when={props.game.runAsAdmin && store.hostOs === "windows"}>
          <div>
            <dt>{t("launch.runsAs")}</dt>
            <dd>{t("launch.administrator")}</dd>
          </div>
        </Show>
      </dl>
    </section>
  );
}
