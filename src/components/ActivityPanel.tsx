import { createMemo, createSignal, For, Show } from "solid-js";
import { playtime } from "../lib/format";
import type { Game, PlaySession } from "../lib/types";
import { locale, t } from "../lib/i18n";

const DAY = 86400;
const dayName = { format: (ms: number) => new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(ms) };
const fullDate = { format: (ms: number) => new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "short" }).format(ms) };
const sessionDate = {
  format: (ms: number) => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(ms),
};

function dayStart(unix: number): number {
  const d = new Date(unix * 1000);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

export function WeekChart(props: { sessions: PlaySession[] }) {
  const [hovered, setHovered] = createSignal<number | null>(null);

  const days = createMemo(() => {
    const today = dayStart(Date.now() / 1000);
    const list = Array.from({ length: 7 }, (_, i) => ({ start: today - (6 - i) * DAY, seconds: 0 }));
    for (const s of props.sessions) {
      const bucket = list.find((d) => s.start >= d.start && s.start < d.start + DAY);
      if (bucket) bucket.seconds += Math.max(0, s.end - s.start);
    }
    return list;
  });
  const week = () => days().reduce((sum, d) => sum + d.seconds, 0);
  const scale = () => Math.max(3600, Math.ceil(Math.max(...days().map((d) => d.seconds)) / 3600) * 3600);

  return (
    <figure class="activity-chart" aria-label={t("activity.chartLabel", { total: playtime(week()) })}>
      <div class="activity-plot">
        <div class="activity-grid" aria-hidden="true">
          <span data-label={t("activity.hours", { n: scale() / 3600 })} />
          <span data-label={t("activity.hours", { n: scale() / 7200 })} />
          <span data-label="0" />
        </div>
        <For each={days()}>
          {(day, i) => (
            <div
              class="activity-column"
              onPointerEnter={() => setHovered(i())}
              onPointerLeave={() => setHovered(null)}
              data-today={i() === 6 || undefined}
            >
              <Show when={hovered() === i()}>
                <div class="activity-tooltip" role="tooltip">
                  <span>{fullDate.format(day.start * 1000)}</span>
                  <strong>{day.seconds > 0 ? playtime(day.seconds) : t("activity.notPlayed")}</strong>
                </div>
              </Show>
              <div
                class="activity-bar"
                data-empty={day.seconds === 0 || undefined}
                style={{ height: day.seconds > 0 ? `max(4px, ${(day.seconds / scale()) * 100}%)` : "2px" }}
              />
            </div>
          )}
        </For>
      </div>
      <div class="activity-days" aria-hidden="true">
        <For each={days()}>{(day, i) => <span data-today={i() === 6 || undefined}>{i() === 6 ? t("activity.today") : dayName.format(day.start * 1000)}</span>}</For>
      </div>
      <table class="sr-only">
        <caption>{t("activity.perDay")}</caption>
        <tbody>
          <For each={days()}>
            {(day) => (
              <tr>
                <th scope="row">{fullDate.format(day.start * 1000)}</th>
                <td>{playtime(day.seconds)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </figure>
  );
}

export function ActivityPanel(props: { game: Game }) {
  const recent = () => [...props.game.history].reverse().slice(0, 6);

  return (
    <section class="panel activity" aria-labelledby="activity-title">
      <header class="panel-header-inline">
        <h2 id="activity-title" class="panel-eyebrow">
          {t("activity.title")}
        </h2>
      </header>

      <div class="activity-body">
        <WeekChart sessions={props.game.history} />

        <div class="activity-sessions">
          <h3 class="activity-sessions-title">{t("activity.recent")}</h3>
          <Show when={recent().length > 0} fallback={<p class="panel-note">{t("activity.empty")}</p>}>
            <ul>
              <For each={recent()}>
                {(s) => (
                  <li class="activity-session">
                    <span>{sessionDate.format(s.start * 1000)}</span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </div>
    </section>
  );
}
