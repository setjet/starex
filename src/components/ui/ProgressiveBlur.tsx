import type { JSX } from "solid-js";

export function ProgressiveBlur(props: {
  class?: string;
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
    "mask-image": `linear-gradient(${isTop() ? "to bottom" : "to top"}, #000 50%, transparent)`,
    "-webkit-backdrop-filter": blur(),
    "backdrop-filter": blur(),
    "pointer-events": "none",
    "user-select": "none",
  });

  return <div class={`progressive-blur ${props.class ?? ""}`} style={style()} aria-hidden="true" />;
}
