import { Play, Plus } from "./icons";
import { For, Show } from "solid-js";
import { generatedArt } from "../lib/art";
import { timeAgo } from "../lib/format";
import { lastPlayedOf, launch, openContextMenu, query, select, setDialog, store, visibleGames } from "../lib/store";
import { GameCover } from "./GameArt";
import { StarMark } from "./StarMark";
import { Button } from "./ui/Button";
import { t, tn } from "../lib/i18n";

export function LibraryView() {

  return (
    <Show when={store.games.length > 0} fallback={<EmptyLibrary />}>
      <div class="library page-enter">
        <header class="library-header">
          <div>
            <h1 class="library-title">{t("library.title")}</h1>
            <p class="library-subtitle">{tn("count.game", store.games.length)}</p>
          </div>
          <Button variant="primary" icon={<Plus />} onClick={() => setDialog({ type: "add" })}>
            {t("library.addGame")}
          </Button>
        </header>

        <Show
          when={visibleGames().length > 0}
          fallback={<p class="library-no-results">{query() ? t("library.noMatch", { query: query() }) : t("library.noneInView")}</p>}
        >
          <div class="library-grid">
            <For each={visibleGames()}>
              {(game, index) => (
                <article
                  onContextMenu={(e) => openContextMenu(game.id, e)}
                  class="library-card"
                  style={{ "--stagger": `${Math.min(index(), 12) * 24}ms` }}
                  data-running={store.running[game.id] ? "" : undefined}
                >
                  <button type="button" class="library-card-open" onClick={() => select(game.id)} aria-label={t("library.open", { name: game.name })}>
                    <GameCover game={game} />
                  </button>
                  <button
                    type="button"
                    class="library-card-play"
                    aria-label={t("library.play", { name: game.name })}
                    disabled={!!store.running[game.id] || store.launching[game.id] || store.notInstalled[game.id]}
                    onClick={() => void launch(game.id)}
                  >
                    <Play />
                  </button>
                  <div class="library-card-meta">
                    <Show when={game.artwork.cover}>
                      <span class="library-card-name">{game.name}</span>
                    </Show>
                    <span class="library-card-detail">
                      <Show
                        when={store.running[game.id]}
                        fallback={
                          store.notInstalled[game.id]
                            ? t("library.notInstalled")
                            : lastPlayedOf(game)
                              ? t("library.played", { when: timeAgo(lastPlayedOf(game) ?? 0) })
                              : t("library.neverPlayed")
                        }
                      >
                        <span class="running-label">{t("library.playingNow")}</span>
                      </Show>
                    </span>
                  </div>
                </article>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  );
}

function EmptyLibrary() {
  return (
    <div class="onboard">
      <div class="onboard-fan" aria-hidden="true">
        <div class="onboard-cover onboard-cover-left" style={{ background: generatedArt("Starex left") }} />
        <div class="onboard-cover onboard-cover-right" style={{ background: generatedArt("Starex right") }} />
        <div class="onboard-cover onboard-cover-center" style={{ background: generatedArt("Starex") }}>
          <StarMark size={56} />
        </div>
      </div>

      <h1 class="onboard-title">{t("library.emptyTitle")}</h1>
      <p class="onboard-text">{t("library.emptyText")}</p>

      <Button variant="primary" size="lg" icon={<Plus />} onClick={() => setDialog({ type: "add" })} data-autofocus>
        {t("library.addAGame")}
      </Button>
      <p class="onboard-hint">
        <kbd>Ctrl</kbd>
        <kbd>N</kbd>
        <span>{t("library.dropHint")}</span>
      </p>
    </div>
  );
}
