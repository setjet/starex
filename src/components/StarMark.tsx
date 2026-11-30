import outlined from "../assets/starex-logo-outline.webp";
import mark from "../assets/starex-logo.webp";
import { activeTheme } from "../lib/theme";

export function StarMark(props: { size?: number; class?: string; onDark?: boolean }) {
  return (
    <img
      class={props.class}
      src={!props.onDark && activeTheme() === "light" ? outlined : mark}
      width={props.size ?? 16}
      height={props.size ?? 16}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}
