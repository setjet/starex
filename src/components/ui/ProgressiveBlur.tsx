import type { JSX } from "solid-js";

/*
 * Progressive blur: whatever sits behind it blurs and washes into `backgroundColor` towards one
 * edge, so art dissolves into the page instead of ending under a dark shadow.
 *
 * A SolidJS port of Skiper UI's "Progressive Blur" (skiper41) by gxuri, https://skiper-ui.com.
 * The parent needs `position: relative` (or any positioned box).
 */
export function ProgressiveBlur(props: {
  class?: string;
  /** The colour the blur fades into. Any CSS colour, including `var(--…)`. */
  backgroundColor?: string;
  position?: "top" | "bottom";
  height?: string;
  blurAmount?: string;
}) {
  const isTop = () => (props.position ?? "top") === "top";
  const bg = () => props.backgroundColor ?? "#f5f4f3";
  const blur = () => `blur(${props.blurAmount ?? "4px"})`;

  const style = (): JSX.CSSProperties => ({
    position: "absolute",
    left: 0,
    width: "100%",
    [isTop() ? "top" : "bottom"]: 0,
    height: props.height ?? "150px",
    background: `linear-gradient(${isTop() ? "to top" : "to bottom"}, transparent, ${bg()})`,
    // The mask only reads alpha, so it uses solid black: a translucent background colour would
    // otherwise hide the blur too.
    "mask-image": `linear-gradient(${isTop() ? "to bottom" : "to top"}, #000 50%, transparent)`,
    "-webkit-backdrop-filter": blur(),
    "backdrop-filter": blur(),
    "pointer-events": "none",
    "user-select": "none",
  });

  return <div class={`progressive-blur ${props.class ?? ""}`} style={style()} aria-hidden="true" />;
}
