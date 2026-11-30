import { Match, Show, Switch } from "solid-js";
import { fileUrl } from "../lib/api";
import { lastPlayedOf, selectedGame, store } from "../lib/store";
import { FadeImage } from "./GameArt";

export function Backdrop() {
  const mode = () => store.settings.backdrop;
  const gameArt = () => {
    const game =
      selectedGame() ??
      [...store.games].filter((g) => !g.hidden).sort((a, b) => (lastPlayedOf(b) ?? 0) - (lastPlayedOf(a) ?? 0))[0];
    return fileUrl(game?.artwork.banner ?? game?.artwork.cover);
  };

  return (
    <Show when={mode() !== "none"}>
      <div
        class="backdrop"
        data-mode={mode()}
        style={{ "--backdrop-strength": String(store.settings.backdropStrength / 100) }}
        aria-hidden="true"
      >
        <Switch>
          <Match when={mode() === "custom" && store.settings.backdropImage}>
            <Show when={fileUrl(store.settings.backdropImage)} keyed>
              {(src) => <FadeImage src={src} class="backdrop-image" />}
            </Show>
          </Match>
          <Match when={mode() === "game" && gameArt()}>
            <Show when={gameArt()} keyed>
              {(src) => <FadeImage src={src} class="backdrop-image backdrop-blur" />}
            </Show>
          </Match>
          <Match when={true}>
            <div class="backdrop-aurora" />
          </Match>
        </Switch>
        <div class="backdrop-dim" />
      </div>
    </Show>
  );
}
