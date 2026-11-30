import { createSignal } from "solid-js";
import en from "../locales/en";

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string> & { [key: string]: string };
export type PluralKey = MessageKey extends infer K ? (K extends `${infer B}.other` ? B : never) : never;

export type Language = "en" | "zh" | "es" | "fr" | "pt" | "ru";

export const LANGUAGES: { id: Language; name: string; tag: string }[] = [
  { id: "en", name: "English", tag: "en" },
  { id: "zh", name: "中文", tag: "zh-CN" },
  { id: "es", name: "Español", tag: "es" },
  { id: "fr", name: "Français", tag: "fr" },
  { id: "pt", name: "Português", tag: "pt-BR" },
  { id: "ru", name: "Русский", tag: "ru" },
];

const loaders: Record<Exclude<Language, "en">, () => Promise<{ default: Messages }>> = {
  zh: () => import("../locales/zh"),
  es: () => import("../locales/es"),
  fr: () => import("../locales/fr"),
  pt: () => import("../locales/pt"),
  ru: () => import("../locales/ru"),
};

const [language, setCurrent] = createSignal<Language>("en");
const [messages, setMessages] = createSignal<Messages>(en);
export { language };

export const locale = () => LANGUAGES.find((l) => l.id === language())?.tag ?? "en";

export async function setLanguage(id: string) {
  const entry = LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]!;
  let dict: Messages = en;
  if (entry.id !== "en") {
    try {
      dict = (await loaders[entry.id]()).default;
    } catch (e) {
      console.warn("language not loaded", e);
      return;
    }
  }
  setMessages(() => dict);
  setCurrent(entry.id);
  document.documentElement.lang = entry.tag;
}

function fill(text: string, vars?: Record<string, string | number>) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = vars[name];
    if (value === undefined) return whole;
    return typeof value === "number" ? value.toLocaleString(locale()) : value;
  });
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  return fill(messages()[key] ?? en[key], vars);
}

const pluralRules = new Map<string, Intl.PluralRules>();

export function tn(key: PluralKey, n: number, vars?: Record<string, string | number>): string {
  const tag = locale();
  let rules = pluralRules.get(tag);
  if (!rules) pluralRules.set(tag, (rules = new Intl.PluralRules(tag)));
  const dict = messages();
  const text = dict[`${key}.${rules.select(n)}`] ?? dict[`${key}.other`] ?? (en as Messages)[`${key}.other`] ?? key;
  return fill(text, { n, ...vars });
}
