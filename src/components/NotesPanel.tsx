import { createSignal, onCleanup, onMount } from "solid-js";
import { patchGame, store } from "../lib/store";
import type { Game } from "../lib/types";
import { t } from "../lib/i18n";

const SAVE_DELAY = 700;
const SAVED_FOR = 1600;
const LIMIT = 4000;

export function NotesPanel(props: { game: Game }) {
  const id = props.game.id;
  const [text, setText] = createSignal(props.game.notes);
  const [saved, setSaved] = createSignal(false);
  let area: HTMLTextAreaElement | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let fade: ReturnType<typeof setTimeout> | undefined;

  const fit = () => {
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  };

  const save = () => {
    clearTimeout(pending);
    pending = undefined;
    const value = text().trimEnd();
    if (value === (store.games.find((g) => g.id === id)?.notes ?? "")) return;
    void patchGame(id, { notes: value }).then((game) => {
      if (!game) return;
      setSaved(true);
      clearTimeout(fade);
      fade = setTimeout(() => setSaved(false), SAVED_FOR);
    });
  };

  const type = (value: string) => {
    setText(value);
    setSaved(false);
    fit();
    clearTimeout(pending);
    pending = setTimeout(save, SAVE_DELAY);
  };

  onMount(fit);
  onCleanup(() => {
    clearTimeout(fade);
    if (pending) save();
  });

  return (
    <section class="panel notes" aria-labelledby="notes-title">
      <header class="notes-header">
        <h2 id="notes-title" class="panel-eyebrow">
          {t("notes.title")}
        </h2>
        <span class="notes-status" data-shown={saved() || undefined} aria-hidden={!saved()}>
          {t("notes.saved")}
        </span>
      </header>
      <textarea
        ref={area}
        class="notes-input"
        rows={1}
        maxLength={LIMIT}
        spellcheck={false}
        placeholder={t("notes.placeholder")}
        aria-labelledby="notes-title"
        value={text()}
        onInput={(e) => type(e.currentTarget.value)}
        onBlur={() => {
          if (pending) save();
        }}
      />
    </section>
  );
}
