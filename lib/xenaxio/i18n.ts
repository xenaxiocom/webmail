// Strings of the xenaxio pages (sign-in, onboarding, workspace admin, operator).
// Kept apart from Bulwark's locales/*/common.json so upstream merges stay
// clean. German and English are bundled; Russian and Ukrainian (platform step
// 157) are chunks loaded with the locale's Bulwark catalog
// (`withXenaxioCatalog`), so they cost nothing to the other languages. Every
// other locale, and any key a catalog lacks, falls back to English.
import { useCallback } from "react";
import { useLocale } from "next-intl";
import de from "./messages-de.json";
import en from "./messages-en.json";

type Tree = { [key: string]: string | Tree };
const CATALOGS: Record<string, Tree> = { de, en };

/** Languages of the xenaxio build (spec W6, step 157). */
export const XENAXIO_LANGUAGES = ["de", "en", "ru", "uk"] as const;

const LAZY_CATALOGS: Record<string, () => Promise<{ default: unknown }>> = {
  ru: () => import("./messages-ru.json"),
  uk: () => import("./messages-uk.json"),
};

/** Loads the xenaxio strings of a lazily loaded language; English and German are always there. */
export async function loadXenaxioCatalog(locale: string): Promise<void> {
  const base = locale.split("-")[0] ?? "en";
  if (CATALOGS[base] || !LAZY_CATALOGS[base]) return;
  CATALOGS[base] = (await LAZY_CATALOGS[base]()).default as Tree;
}

/**
 * Wraps a locale loader of the Bulwark catalog so the xenaxio strings of that
 * language are there before the page draws. A failed xenaxio chunk leaves
 * English in their place rather than failing the whole catalog.
 */
export function withXenaxioCatalog<T>(locale: string, load: () => Promise<T>): () => Promise<T> {
  return () => Promise.all([load(), loadXenaxioCatalog(locale).catch(() => undefined)]).then(([messages]) => messages);
}

function lookup(tree: Tree, path: string): string | undefined {
  let node: string | Tree | undefined = tree;
  for (const part of path.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = node[part];
  }
  return typeof node === "string" ? node : undefined;
}

const pluralRules = new Map<string, Intl.PluralRules>();
function pluralCategory(locale: string, n: number): string {
  let rules = pluralRules.get(locale);
  if (!rules) {
    try {
      rules = new Intl.PluralRules(locale);
    } catch {
      rules = new Intl.PluralRules("en");
    }
    pluralRules.set(locale, rules);
  }
  return rules.select(n);
}

/** Index of the brace that closes the one opened at `open`, or -1. */
function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/**
 * The branches of an ICU plural body: `one {…} few {…} other {…}`, also exact
 * matches `=0 {…}`. Undefined when the body is not of that shape.
 */
function pluralBranches(body: string): Map<string, string> | undefined {
  const branches = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    const match = /^\s*(=\d+|zero|one|two|few|many|other)\s*\{/.exec(body.slice(i));
    if (!match) return body.slice(i).trim() === "" ? branches : undefined;
    const open = i + match[0].length - 1;
    const close = closingBrace(body, open);
    if (close < 0) return undefined;
    branches.set(match[1], body.slice(open + 1, close));
    i = close + 1;
  }
  return branches;
}

/**
 * Fills `{name}` and the ICU plural `{count, plural, one {# file} few {# files} other {# files}}`
 * (`#` is the number, written for the locale). Anything it can't read stays as written.
 */
export function format(locale: string, text: string, values?: Record<string, string | number>): string {
  if (!values || !text.includes("{")) return text;
  let out = "";
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open < 0) break;
    out += text.slice(i, open);
    const close = closingBrace(text, open);
    if (close < 0) {
      out += text.slice(open);
      return out;
    }
    const inner = text.slice(open + 1, close);
    const plural = /^\s*(\w+)\s*,\s*plural\s*,/.exec(inner);
    if (plural) {
      const name = plural[1];
      const branches = pluralBranches(inner.slice(plural[0].length));
      const n = Number(values[name]);
      if (branches && name in values && Number.isFinite(n)) {
        const branch = branches.get(`=${n}`) ?? branches.get(pluralCategory(locale, n)) ?? branches.get("other") ?? "";
        const shown = typeof values[name] === "number" ? new Intl.NumberFormat(locale).format(n) : String(values[name]);
        out += format(locale, branch.replace(/#/g, shown), values);
      } else {
        out += text.slice(open, close + 1);
      }
    } else if (/^\w+$/.test(inner) && inner in values) {
      out += String(values[inner]);
    } else {
      out += text.slice(open, close + 1);
    }
    i = close + 1;
  }
  return out + text.slice(i);
}

export function translate(locale: string, key: string, values?: Record<string, string | number>): string {
  const base = locale.split("-")[0] ?? "en";
  const own = CATALOGS[base] ? lookup(CATALOGS[base], key) : undefined;
  const text = own ?? lookup(en, key) ?? key;
  return format(own === undefined ? "en" : locale, text, values);
}

/** `t("login.title")`, `t("domain.last_checked", { time })` */
export function useXT() {
  const locale = useLocale();
  return useCallback((key: string, values?: Record<string, string | number>) => translate(locale, key, values), [locale]);
}
