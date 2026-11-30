import en from "../locales/en";
import { language, type MessageKey, type PluralKey, t, tn } from "./i18n";

interface Rule {
  key: string;
  re: RegExp;
  plural?: string;
}

let rules: Rule[] | null = null;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compile(): Rule[] {
  const out: Rule[] = [];
  for (const [key, text] of Object.entries(en)) {
    if (!key.startsWith("be.")) continue;
    const seen = new Set<string>();
    let pattern = "";
    let last = 0;
    for (const m of text.matchAll(/\{(\w+)\}/g)) {
      const name = m[1] ?? "";
      const at = m.index ?? 0;
      pattern += escape(text.slice(last, at));
      if (seen.has(name)) pattern += `\\k<${name}>`;
      else pattern += name === "n" || name === "total" || name === "checked" ? `(?<${name}>\\d+)` : `(?<${name}>.+?)`;
      seen.add(name);
      last = at + m[0].length;
    }
    pattern += escape(text.slice(last));
    const form = /\.(one|other)$/.exec(key);
    out.push({ key, re: new RegExp(`^${pattern}$`, "s"), plural: form ? key.slice(0, form.index) : undefined });
  }
  return out;
}

export function backendText(text: string): string {
  if (!text || language() === "en") return text;
  rules ??= compile();
  for (const rule of rules) {
    const m = rule.re.exec(text);
    if (!m) continue;
    const vars: Record<string, string | number> = {};
    for (const [name, value = ""] of Object.entries(m.groups ?? {})) {
      if (name === "n" || name === "total" || name === "checked") vars[name] = Number(value);
      else if (name === "parts") vars[name] = value.split(", ").map(backendText).join(", ");
      else vars[name] = backendText(value);
    }
    if (rule.plural) return tn(rule.plural as PluralKey, Number(vars.n), vars);
    return t(rule.key as MessageKey, vars);
  }
  return text;
}
