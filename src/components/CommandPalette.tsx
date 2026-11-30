import { createEffect, createMemo, createSignal, For, type JSX, on, Show } from "solid-js";
import { timeAgo } from "../lib/format";
import { lastPlayedOf, launch, select, setBigPicture, setDialog, store } from "../lib/store";
import type { Game } from "../lib/types";
import { GameIcon } from "./GameArt";
import { Gamepad2, LayoutGrid, Plus, Search, Settings } from "./icons";
import { Dialog } from "./ui/Dialog";
import { t } from "../lib/i18n";

interface Action {
  label: () => string;
  icon: () => JSX.Element;
  run: () => void;
}

type Item = { kind: "game"; game: Game } | { kind: "action"; action: Action };

const actions: Action[] = [
  {
    label: () => t("palette.library"),
    icon: () => <LayoutGrid />,
    run: () => {
      setDialog(null);
      select(null);
    },
  },
  { label: () => t("palette.add"), icon: () => <Plus />, run: () => setDialog({ type: "add" }) },
  {
    label: () => t("palette.bigPicture"),
    icon: () => <Gamepad2 />,
    run: () => {
      setDialog(null);
      setBigPicture(true);
    },
  },
  { label: () => t("palette.settings"), icon: () => <Settings />, run: () => setDialog({ type: "settings" }) },
];

function score(text: string, query: string): number {
  const lower = text.toLowerCase();
  const at = lower.indexOf(query);
  if (at === 0) return 300;
  if (at > 0) return (/\s/.test(lower[at - 1] ?? "") ? 200 : 100) - at;
  let i = 0;
  for (const c of lower) if (c === query[i]) i++;
  return i === query.length ? 10 : -1;
}

export function CommandPalette() {
  let list: HTMLDivElement | undefined;
  const [q, setQ] = createSignal("");
  const [active, setActive] = createSignal(0);

  const items = createMemo<Item[]>(() => {
    const query = q().trim().toLowerCase();
    const games = query
      ? store.games
          .map((game) => ({ game, s: score(game.name, query) }))
          .filter((x) => x.s >= 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, 8)
          .map((x) => x.game)
      : [...store.games]
          .filter((g) => !g.hidden)
          .sort((a, b) => (lastPlayedOf(b) ?? b.addedAt) - (lastPlayedOf(a) ?? a.addedAt))
          .slice(0, 5);
    const matched = query ? actions.filter((a) => score(a.label(), query) >= 0) : actions;
    return [
      ...games.map((game): Item => ({ kind: "game", game })),
      ...matched.map((action): Item => ({ kind: "action", action })),
    ];
  });
  const gameCount = () => items().filter((i) => i.kind === "game").length;

  createEffect(on(q, () => setActive(0)));
  createEffect(() => {
    active();
    list?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
  });

  const run = (item: Item | undefined, play: boolean) => {
    if (!item) return;
    if (item.kind === "action") {
      item.action.run();
      return;
    }
    setDialog(null);
    select(item.game.id);
    if (play) void launch(item.game.id);
  };

  const onKey = (e: KeyboardEvent) => {
    const n = items().length;
    if (e.key === "ArrowDown" && n > 0) {
      e.preventDefault();
      setActive((active() + 1) % n);
    } else if (e.key === "ArrowUp" && n > 0) {
      e.preventDefault();
      setActive((active() - 1 + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(items()[active()], e.ctrlKey || e.metaKey);
    }
  };

  return (
    <Dialog title={t("palette.title")} onClose={() => setDialog(null)} size="md" bare class="palette">
      <div class="palette-search">
        <Search />
        <input
          class="palette-input"
          placeholder={t("palette.placeholder")}
          value={q()}
          spellcheck={false}
          autocomplete="off"
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={onKey}
          aria-label={t("palette.placeholder")}
          data-autofocus
        />
      </div>
      <div class="palette-list" ref={list} role="listbox" aria-label={t("palette.results")}>
        <Show when={items().length > 0} fallback={<p class="palette-empty">{t("palette.nothing", { query: q() })}</p>}>
          <For each={items()}>
            {(item, i) => (
              <>
                <Show when={i() === 0 && item.kind === "game"}>
                  <p class="palette-group">{q().trim() ? t("palette.games") : t("palette.recent")}</p>
                </Show>
                <Show when={i() === gameCount() && item.kind === "action"}>
                  <p class="palette-group">{t("palette.actions")}</p>
                </Show>
                <button
                  type="button"
                  role="option"
                  class="palette-item"
                  aria-selected={active() === i()}
                  data-active={active() === i() || undefined}
                  onPointerMove={() => setActive(i())}
                  onClick={(e) => run(item, e.ctrlKey || e.metaKey)}
                >
                  <Show
                    when={item.kind === "game" && item.game}
                    fallback={<span class="palette-item-icon">{item.kind === "action" && item.action.icon()}</span>}
                  >
                    {(game) => <GameIcon game={game()} size={28} />}
                  </Show>
                  <span class="palette-item-copy">
                    <span class="palette-item-name">{item.kind === "game" ? item.game.name : item.action.label()}</span>
                    <Show when={item.kind === "game" && item.game}>
                      {(game) => (
                        <span class="palette-item-detail">
                          {store.running[game().id]
                            ? t("library.playingNow")
                            : lastPlayedOf(game())
                              ? t("library.played", { when: timeAgo(lastPlayedOf(game()) ?? 0) })
                              : t("library.neverPlayed")}
                        </span>
                      )}
                    </Show>
                  </span>
                  <Show when={item.kind === "game"}>
                    <span class="palette-item-hint">
                      <kbd>Ctrl Enter</kbd>
                      {t("palette.play")}
                    </span>
                  </Show>
                </button>
              </>
            )}
          </For>
        </Show>
      </div>
      <footer class="palette-footer">
        <span>
          <kbd>↑↓</kbd>
          {t("palette.move")}
        </span>
        <span>
          <kbd>Enter</kbd>
          {t("palette.open")}
        </span>
        <span>
          <kbd>Ctrl Enter</kbd>
          {t("palette.play")}
        </span>
        <span>
          <kbd>Esc</kbd>
          {t("palette.close")}
        </span>
      </footer>
    </Dialog>
  );
}
