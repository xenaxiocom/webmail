// xenaxio: the web client runs behind the platform BFF. Mail, calendar and
// contacts go through /api/jmap with the httpOnly session cookie; the browser
// never holds mail server credentials (spec A1, A4, W2).
import { getLocaleFromPath, withBasePath } from "@/lib/browser-navigation";

/** Build flag: `NEXT_PUBLIC_XENAXIO_BFF=1` (set by the xenaxio image). */
export const XENAXIO_BFF = process.env.NEXT_PUBLIC_XENAXIO_BFF === "1";

/**
 * The product speaks German, English, Russian and Ukrainian (spec W6, step 157).
 * The static build also exports only these (LITE_LOCALES=en,de,ru,uk), so any
 * other locale in the URL is a 404.
 */
export const XENAXIO_LOCALES: readonly string[] = ["de", "en", "ru", "uk"];

/**
 * The language the platform writes emails and notices in for this interface
 * language. The platform has German and English texts; Russian and Ukrainian
 * get English for now (step 157, minimum). Undefined for anything else, so the
 * stored language stays as it is.
 */
export function mailLocale(locale: string | undefined): "de" | "en" | undefined {
  if (locale === "de") return "de";
  return locale === "en" || locale === "ru" || locale === "uk" ? "en" : undefined;
}

/** The `Intl` locale for dates and numbers on xenaxio pages: German and English as before (en-GB), Russian, Ukrainian. */
export function intlLocale(locale: string): string {
  const base = locale.split("-")[0];
  return base === "de" ? "de-DE" : base === "ru" ? "ru-RU" : base === "uk" ? "uk-UA" : "en-GB";
}

/** Step 29: accounts in one browser, the active one included (the platform's limit on Xenaxio addresses; XenRooms keeps up to 50 — the rail asks the platform, step 98). */
export const BFF_MAX_ACCOUNTS = 5;

/** JMAP base URL for the cookie-mode client: discovery is `<this>/.well-known/jmap`. */
export function bffJmapUrl(): string {
  return `${window.location.origin}${withBasePath("/api/jmap")}`;
}

/** Sends the browser to a xenaxio page in the current language, e.g. "login". */
export function goToPage(page: string): void {
  const target = withBasePath(`/${getLocaleFromPath()}/${page}/`);
  if (window.location.pathname === target) return;
  window.location.assign(target);
}

export function redirectToLogin(): void {
  if (window.location.pathname.includes("/login")) return;
  goToPage("login");
}
