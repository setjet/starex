import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { store } from "../lib/store";
import { t } from "../lib/i18n";

const MIN_MS = 5000;
const LEAVE_MS = 820;
const SWAP_EVERY_MS = 1500;
const SWAP_MS = 150;

const WELCOME = [
  { word: "Hello", comma: ", " },
  { word: "Hola", comma: ", " },
  { word: "Привет", comma: ", " },
  { word: "Bonjour", comma: ", " },
  { word: "你好", comma: "，" },
  { word: "こんにちは", comma: "、" },
  { word: "Hallo", comma: ", " },
];

export function Splash(props: { play: boolean; ready: boolean; progress: number; onDone: () => void }) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [visible, setVisible] = createSignal(!reduce);
  const [elapsed, setElapsed] = createSignal(0);
  const [leaving, setLeaving] = createSignal(false);
  const [language, setLanguage] = createSignal(0);
  let swapText!: HTMLSpanElement;
  let started = 0;
  const timers: ReturnType<typeof setTimeout>[] = [];
  onCleanup(() => timers.forEach(clearTimeout));

  if (reduce) queueMicrotask(props.onDone);

  const greeting = () => {
    const { word, comma } = WELCOME[language()] ?? WELCOME[0]!;
    return store.userName ? `${word}${comma.trimEnd()}` : word;
  };

  const swapLanguage = () => {
    if (leaving() || !swapText) return;
    swapText.classList.add("is-exit");
    timers.push(
      setTimeout(() => {
        setLanguage((i) => (i + 1) % WELCOME.length);
        swapText.classList.remove("is-exit");
        swapText.classList.add("is-enter-start");
        void swapText.offsetWidth;
        swapText.classList.remove("is-enter-start");
      }, SWAP_MS),
    );
  };

  const leave = () => {
    setLeaving(true);
    timers.push(
      setTimeout(() => {
        setVisible(false);
        props.onDone();
      }, LEAVE_MS),
    );
  };

  const intervals: ReturnType<typeof setInterval>[] = [];
  onCleanup(() => intervals.forEach(clearInterval));
  createEffect(() => {
    if (!props.play || started || reduce) return;
    started = Date.now();
    intervals.push(setInterval(() => setElapsed(Date.now() - started), 100));
    intervals.push(setInterval(swapLanguage, SWAP_EVERY_MS));
  });

  createEffect(() => {
    const [ready, time, gone] = [props.ready, elapsed(), leaving()];
    if (started && !gone && ready && time >= MIN_MS) leave();
  });

  const shown = () => Math.min(elapsed() / MIN_MS, props.ready ? 1 : 0.15 + 0.8 * props.progress);

  return (
    <Show when={visible()}>
      <div class="splash" data-play={props.play || undefined} data-leaving={leaving() || undefined} aria-hidden="true">
        <div class="splash-stage">
          <h1 class="splash-welcome" data-named={store.userName ? "" : undefined}>
            <span class="splash-part splash-part-greeting">
              <span class="splash-swap" ref={swapText}>
                {greeting()}
              </span>
            </span>
            <Show when={store.userName}>
              {(name) => (
                <span class="splash-part splash-part-name">
                  {name()}
                </span>
              )}
            </Show>
          </h1>
          <div class="splash-status">
            <span class="splash-starting">
              {t("splash.starting")}<span class="splash-dot">.</span>
              <span class="splash-dot">.</span>
              <span class="splash-dot">.</span>
            </span>
            <span class="splash-bar">
              <span class="splash-bar-fill" style={{ transform: `scaleX(${shown()})` }} />
            </span>
          </div>
        </div>
      </div>
    </Show>
  );
}
