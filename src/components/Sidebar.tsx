import { ArrowDownUp, Gamepad2, LayoutGrid, Plus, Search, Settings, Star, X } from "./icons";
import { For, Show } from "solid-js";
import {
  openContextMenu,
  query,
  saveSettings,
  select,
  selectedId,
  setBigPicture,
  setDialog,
  setQuery,
  setShowHidden,
  showHidden,
  store,
  visibleGames,
} from "../lib/store";
import type { LibrarySort } from "../lib/types";
import { updater } from "../lib/updater";
import { versionLabel } from "../lib/version";
import { GameIcon } from "./GameArt";
import { IconButton } from "./ui/Button";
import { Menu } from "./ui/Menu";
import { t } from "../lib/i18n";

const SORTS: LibrarySort[] = ["recent", "name", "playtime", "size"];
const sortLabel = (sort: LibrarySort) => t(`sidebar.sort.${sort}` as const);

const NAME_LIMIT = 22;

function shortName(name: string): string {
  if (name.length <= NAME_LIMIT) return name;
  const cut = name.slice(0, NAME_LIMIT + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 8 ? cut.slice(0, space) : cut.slice(0, NAME_LIMIT)).trimEnd()}…`;
}

export function Sidebar(props: { searchRef: (el: HTMLInputElement) => void }) {
  return (
    <nav class="sidebar" aria-label={t("sidebar.label")}>
      <div class="sidebar-search">
        <Search class="sidebar-search-icon" />
        <input
          ref={props.searchRef}
          class="sidebar-search-input"
          type="search"
          placeholder={t("sidebar.search")}
          spellcheck={false}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
              e.currentTarget.blur();
            }
            if (e.key === "Enter") {
              const first = visibleGames()[0];
              if (first) select(first.id);
            }
          }}
          aria-label={t("sidebar.searchLabel")}
        />
        <Show when={query()}>
          <button type="button" class="sidebar-search-clear" aria-label={t("sidebar.clearSearch")} onClick={() => setQuery("")}>
            <X />
          </button>
        </Show>
      </div>

      <button
        type="button"
        class="sidebar-item sidebar-home"
        data-active={selectedId() === null || undefined}
        onClick={() => select(null)}
      >
        <span class="sidebar-home-icon">
          <LayoutGrid />
        </span>
        <span class="sidebar-item-name">{t("sidebar.library")}</span>
        <span class="sidebar-count">{store.games.length}</span>
      </button>

      <div class="sidebar-section">
        <span>{t("sidebar.games")}</span>
        <Menu
          items={() => [
            ...SORTS.map((sort) => ({
              label: sortLabel(sort),
              icon: store.settings.librarySort === sort ? <CheckDot /> : <span class="menu-icon-space" />,
              onSelect: () => void saveSettings({ librarySort: sort }),
            })),
            {
              label: t("sidebar.showHidden"),
              icon: showHidden() ? <CheckDot /> : <span class="menu-icon-space" />,
              separatorBefore: true,
              onSelect: () => setShowHidden(!showHidden()),
            },
          ]}
          align="start"
          trigger={(p) => (
            <IconButton label={t("sidebar.sortLabel", { sort: sortLabel(store.settings.librarySort) })} size="sm" {...p}>
              <ArrowDownUp />
            </IconButton>
          )}
        />
      </div>

      <div class="sidebar-list scroll-fade">
        <For
          each={visibleGames()}
          fallback={
            <Show when={store.games.length > 0}>
              <p class="sidebar-empty">{query() ? t("sidebar.noMatch", { query: query() }) : t("sidebar.allHidden")}</p>
            </Show>
          }
        >
          {(game) => (
            <button
              type="button"
              class="sidebar-item"
              data-active={selectedId() === game.id || undefined}
              data-hidden={game.hidden || undefined}
              onClick={() => select(game.id)}
              onContextMenu={(e) => openContextMenu(game.id, e)}
              onDblClick={() => select(game.id)}
            >
              <GameIcon game={game} size={24} />
              <span class="sidebar-item-name" title={shortName(game.name) !== game.name ? game.name : undefined}>
                {shortName(game.name)}
              </span>
              <Show
                when={store.running[game.id]}
                fallback={
                  <Show when={game.favorite}>
                    <Star class="sidebar-favorite" aria-label={t("sidebar.favorite")} />
                  </Show>
                }
              >
                <span class="sidebar-running" aria-label={t("sidebar.running")} />
              </Show>
            </button>
          )}
        </For>
      </div>

      <div class="sidebar-footer">
        <button type="button" class="sidebar-add" onClick={() => setDialog({ type: "add" })}>
          <Plus />
          <span>{t("sidebar.addGame")}</span>
          <kbd>Ctrl N</kbd>
        </button>
        <div class="sidebar-footer-row">
          <IconButton label={t("sidebar.settings")} size="sm" onClick={() => setDialog({ type: "settings" })}>
            <Settings />
          </IconButton>
          <IconButton label={t("sidebar.bigPicture")} size="sm" onClick={() => setBigPicture(true)}>
            <Gamepad2 />
          </IconButton>
          <button type="button" class="sidebar-version" onClick={() => setDialog({ type: "settings", section: "updates" })}>
            {t("sidebar.version", { version: versionLabel() })}
            <Show when={updater.available()}>
              <span class="sidebar-version-dot" aria-label={t("sidebar.updateAvailable")} />
            </Show>
          </button>
        </div>
      </div>
    </nav>
  );
}

function CheckDot() {
  return <span class="menu-check" aria-hidden="true" />;
}
