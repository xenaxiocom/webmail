"use client";

// xenaxio step 78: the meeting page speaks German or English — and since step
// 157 Russian and Ukrainian. Guests get the browser's language; signed-in
// people their saved choice. A switch on the page.
import { createContext, type ReactNode, useCallback, useContext, useMemo } from "react";
import { type GuestLang, guestLangOf, guestLocale } from "@/lib/xenaxio/booking";
import { useGuestLang } from "@/lib/xenaxio/guest-lang";
import { translate } from "@/lib/xenaxio/i18n";

export type Lang = GuestLang;
export type T = (key: string, values?: Record<string, string | number>) => string;

/** The language the person chose in the app (stores/locale-store.ts), if any. */
function savedLocale(): Lang | null {
  try {
    const raw = localStorage.getItem("locale-storage");
    const locale = raw ? (JSON.parse(raw) as { state?: { locale?: string } }).state?.locale : "";
    return guestLangOf(locale);
  } catch {
    // No storage: the browser's language.
  }
  return null;
}

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: T } | null>(null);

export function MeetLangProvider({ children }: { children: ReactNode }) {
  const { lang, setLang, version } = useGuestLang(() => (typeof window === "undefined" ? "de" : (savedLocale() ?? guestLocale())));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- version: the language's strings arrived
  const t: T = useCallback((key, values) => translate(lang, `meet.${key}`, values), [lang, version]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMeetLang() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useMeetLang outside MeetLangProvider");
  return ctx;
}

/** A known error code as text; anything else as the general one. */
export function meetError(t: T, code: string): string {
  const text = t(`errors.${code}`);
  return text === `meet.errors.${code}` ? t("errors.internal") : text;
}
