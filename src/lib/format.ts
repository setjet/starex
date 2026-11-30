import { locale, t } from "./i18n";
const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

function relative() {
  const tag = locale();
  let format = relativeFormats.get(tag);
  if (!format) relativeFormats.set(tag, (format = new Intl.RelativeTimeFormat(tag, { numeric: "auto" })));
  return format;
}

export function timeAgo(unixSeconds: number, now = Date.now() / 1000): string {
  const diff = unixSeconds - now;
  const abs = Math.abs(diff);
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [3600, "minute"],
    [86400, "hour"],
    [604800, "day"],
    [2629800, "week"],
    [31557600, "month"],
    [Infinity, "year"],
  ];
  if (abs < 45) return t("time.justNow");
  let divisor = 1;
  for (const [limit, unit] of steps) {
    if (abs < limit) return relative().format(Math.round(diff / divisor), unit);
    divisor = limit;
  }
  return relative().format(Math.round(diff / 31557600), "year");
}

export function playtime(seconds: number): string {
  if (seconds < 60) return seconds > 0 ? t("time.underMinute") : t("time.minutes", { m: 0 });
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return t("time.minutes", { m: minutes });
  return minutes === 0 ? t("time.hours", { h: hours }) : t("time.hoursMinutes", { h: hours, m: minutes });
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const units = ["B", "KB", "MB", "GB", "TB"];

export function bytes(value: number): string {
  let n = value;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function relativeTo(root: string, path: string): string {
  const base = root.replace(/[\\/]+$/, "");
  const inside = path.toLowerCase().startsWith(base.toLowerCase()) && /[\\/]/.test(path.charAt(base.length));
  return inside ? path.slice(base.length + 1) : path;
}

export const archLabel: Record<string, string> = {
  x64: "x64",
  x86: "x86",
  arm64: "ARM64",
  arm: "ARM",
  universal: "Universal",
  unknown: "Unknown",
};

export function duration(ms: number): string {
  return ms < 1000 ? t("time.ms", { n: ms }) : t("time.seconds", { n: Number((ms / 1000).toFixed(1)) });
}
