"use client";

// Step 56: the public booking pages, like Calendly. Visitors need no account:
//   /book/<employee>              the employee's meeting types
//   /book/<employee>/<type>       pick a day and a time, then name and e-mail
//   /book/manage/#<token>         the visitor's link from the e-mail: move or cancel
// The platform serves this one page for every /book/… address and it reads the
// address itself. Times are shown in the visitor's zone (changeable); the page
// speaks a guest language by the browser or by ?lang=, with a switch.
import { type CSSProperties, type FormEvent, type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Calendar, Check, ChevronLeft, ChevronRight, Clock, Globe, MapPin, Phone, Video } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/xenaxio/ui";
import { withBasePath } from "@/lib/browser-navigation";
import { XenaxioApiError } from "@/lib/xenaxio/api";
import { findBackground } from "@/lib/xenaxio/backgrounds";
import { safeHttpUrl } from "@/lib/xenaxio/brand";
import {
  addDays,
  booking,
  browserTimeZone,
  downloadIcs,
  type EmbedOptions,
  GUEST_LANGS,
  type GuestLang,
  guestLocale,
  type Legal,
  localDate,
  type Look,
  type ManageView,
  parseEmbed,
  type PublicPerson,
  type PublicType,
  timeZones,
  zonedToUtc,
} from "@/lib/xenaxio/booking";
import { type EmbedGuest, useEmbedMessages } from "@/lib/xenaxio/booking-embed";
import { intlLocale, mailLocale } from "@/lib/xenaxio/bff";
import { useGuestLang } from "@/lib/xenaxio/guest-lang";
import { translate } from "@/lib/xenaxio/i18n";
import { contrastRatio, usePortal } from "@/lib/xenaxio/portal";

type Lang = GuestLang;
type T = (key: string, values?: Record<string, string | number>) => string;

type Route = { kind: "person"; user: string } | { kind: "type"; user: string; type: string } | { kind: "manage"; token: string } | { kind: "none" };

/** What the address names; null until the browser is there (static build). */
export function parseBookingRoute(pathname: string, hash: string): Route {
  const at = pathname.indexOf("/book/");
  const rest = at === -1 ? [] : pathname.slice(at + 6).split("/").filter(Boolean).map((s) => decodeURIComponent(s));
  if (rest[0] === "manage") {
    const token = hash.replace(/^#/, "");
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? { kind: "manage", token } : { kind: "none" };
  }
  const valid = (s: string | undefined) => !!s && /^[a-z0-9-]{1,40}$/.test(s);
  if (valid(rest[0]) && valid(rest[1])) return { kind: "type", user: rest[0]!, type: rest[1]! };
  if (valid(rest[0]) && rest.length === 1) return { kind: "person", user: rest[0]! };
  return { kind: "none" };
}

const bookPath = (...parts: string[]) => withBasePath(`/book/${parts.map(encodeURIComponent).join("/")}`);

function errorMessage(t: T, err: unknown): string {
  const code = err instanceof XenaxioApiError ? (err.issues?.find((i) => /^[a-z_]+$/.test(i.message))?.message ?? err.code) : "internal";
  const text = t(`booking.errors.${code}`);
  return text === `booking.errors.${code}` ? t("booking.errors.internal") : text;
}

function useFormat(lang: Lang, timeZone: string) {
  return useMemo(() => {
    const locale = intlLocale(lang);
    // "понедельник" → "Понедельник"; only the first letter, unlike CSS capitalize.
    const upper = (text: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" });
    const dayShort = new Intl.DateTimeFormat(locale, { timeZone, weekday: "long", day: "numeric", month: "long" });
    const dayMonth = new Intl.DateTimeFormat(locale, { timeZone, day: "numeric", month: "long" });
    const monthShort = new Intl.DateTimeFormat(locale, { timeZone, month: "short" });
    const time = new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit" });
    const day = new Intl.DateTimeFormat(locale, { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return {
      time: (iso: string | Date) => time.format(new Date(iso)),
      day: (iso: string | Date) => day.format(new Date(iso)),
      range: (start: string, end: string) => `${day.format(new Date(start))}, ${time.format(new Date(start))}–${time.format(new Date(end))}`,
      hour: (iso: string) => Number(hour.format(new Date(iso))),
      dayTitle: (iso: string | Date) => upper(dayShort.format(new Date(iso))),
      dayMonth: (iso: string | Date) => dayMonth.format(new Date(iso)),
      monthShort: (iso: string | Date) => monthShort.format(new Date(iso)).replace(/\.$/, ""),
      hours: (start: string, end: string) => `${time.format(new Date(start))}–${time.format(new Date(end))}`,
      weekdays: Array.from({ length: 7 }, (_, i) => upper(new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 10, 2 + i))))),
    };
  }, [lang, timeZone]);
}

// --- Looks ---------------------------------------------------------------------

// The company's colour is only a surface here (its text colour is chosen to be
// readable on it) or an underline: as text, a light one is unreadable on white.
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";
const buttonBase = `inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 text-base disabled:opacity-50 ${focusRing}`;
const primaryButton = `${buttonBase} bg-primary font-semibold text-primary-foreground hover:bg-primary/90`;
const plainButton = `${buttonBase} border border-muted-foreground/70 font-medium hover:bg-muted`;
const linkButton = `min-h-11 rounded text-left text-[0.9375rem] font-medium underline decoration-primary decoration-2 underline-offset-4 hover:decoration-4 ${focusRing}`;
const input = "h-12 rounded-xl border-muted-foreground/70 px-3.5 text-base";
const textarea = `block w-full rounded-xl border border-muted-foreground/70 bg-background px-3.5 py-3 text-base ${focusRing}`;
const heading = "text-2xl font-semibold leading-tight tracking-tight";
/** Quiet surface in the company's colour; neutral on dark, where a tint turns muddy. */
const tint = "bg-primary/15 dark:bg-muted";

// --- Frame ---------------------------------------------------------------------

/** Whether the page shows dark right now (the html class, which the theme sets). */
function useIsDark(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains("dark"));
    read();
    const obs = new MutationObserver(read);
    obs.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

/**
 * Light or dark as the company (or the embedding website) wants, only on this
 * page: the visitor's own setting in the app is neither changed nor stored.
 * A transparent frame needs the page's colour scheme left "normal": with a
 * scheme other than the website's, browsers paint an opaque frame.
 */
function useForcedTheme(theme: "light" | "dark" | null, transparent: boolean) {
  useEffect(() => {
    if (!theme && !transparent) return;
    const root = document.documentElement;
    const apply = () => {
      if (theme) {
        const other = theme === "dark" ? "light" : "dark";
        if (!root.classList.contains(theme) || root.classList.contains(other)) {
          root.classList.remove(other);
          root.classList.add(theme);
        }
      }
      const scheme = transparent ? "normal" : (theme ?? root.style.colorScheme);
      if (root.style.colorScheme !== scheme) root.style.colorScheme = scheme;
    };
    apply();
    // The app's theme may set its own class and scheme later (system change): this page keeps its choice.
    const obs = new MutationObserver(apply);
    obs.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    return () => obs.disconnect();
  }, [theme, transparent]);
}

/** The accent as CSS variables; null when it would be hard to read on the dark page. */
export function accentStyle(color: string | null | undefined, dark: boolean): CSSProperties | undefined {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  if (dark && contrastRatio(color, "#0a0a0a") < 3) return undefined;
  const fg = contrastRatio(color, "#ffffff") >= contrastRatio(color, "#111111") ? "#ffffff" : "#111111";
  return { "--color-primary": color, "--color-primary-foreground": fg, "--color-ring": color } as CSSProperties;
}

function Shell({
  lang,
  setLang,
  legal,
  embed,
  accent,
  content,
  children,
}: {
  lang: Lang;
  setLang: (l: Lang) => void;
  legal?: Legal | null;
  embed: EmbedOptions;
  accent: string | null;
  content: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const t: T = useCallback((k, v) => translate(lang, k, v), [lang]);
  const portal = usePortal();
  const dark = useIsDark();
  const company = portal?.kind === "tenant" ? portal : null;
  const links = [
    { href: safeHttpUrl(legal?.imprintUrl ?? ""), label: t("booking.imprint") },
    { href: safeHttpUrl(legal?.privacyUrl ?? ""), label: t("booking.privacy") },
  ].filter((l) => l.href);
  // Step 42: the company's default background behind the card; an embedding website sets its own.
  const background = embed.embed ? null : findBackground(company?.background);
  const pageStyle: CSSProperties | undefined = embed.embed
    ? embed.background && embed.background !== "transparent"
      ? { background: embed.background }
      : undefined
    : background
      ? { background: dark ? background.css.dark : background.css.light, backgroundAttachment: "fixed" }
      : undefined;
  const transparent = embed.embed && embed.background === "transparent";
  return (
    <main
      lang={lang}
      // In a transparent frame the form controls still follow the page's light or dark.
      style={{ ...pageStyle, ...accentStyle(embed.color ?? accent, dark), ...(transparent ? { colorScheme: dark ? "dark" : "light" } : {}) }}
      className={`min-h-dvh ${transparent ? "bg-transparent" : pageStyle ? "" : embed.embed ? "bg-background" : "bg-muted dark:bg-background"} ${embed.embed ? "p-1 sm:p-2" : "px-3 py-4 sm:px-6 sm:py-8"}`}
    >
      {/* A transparent frame shows the website behind it. */}
      {transparent && <style>{"html,body{background:transparent!important}"}</style>}
      <div ref={content} className={`mx-auto w-full ${embed.embed ? "" : "max-w-[70rem]"}`}>
        {!embed.embed && (
          <header className="mb-5 flex items-center justify-between gap-3">
            <div className="min-h-8">
              {company?.logoUrl ? (
                <img src={withBasePath(company.logoUrl)} alt={company.name} className="max-h-12 max-w-[180px] w-auto object-contain sm:max-h-16 sm:max-w-[260px]" />
              ) : company ? (
                <span className="inline-block rounded-lg bg-card px-3 py-1.5 text-lg font-semibold text-card-foreground">{company.name}</span>
              ) : null}
            </div>
            <div className="flex shrink-0 rounded-xl bg-card p-1 text-sm font-semibold" role="group" aria-label={t("booking.language")}>
              {GUEST_LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLang(l)}
                  aria-pressed={lang === l}
                  className={`min-h-9 min-w-10 rounded-lg px-2 ${focusRing} ${lang === l ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted"}`}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
          </header>
        )}
        <div className={`@container overflow-hidden rounded-3xl bg-card text-card-foreground ${transparent ? "" : embed.embed ? "border border-border" : "shadow-xl"}`}>{children}</div>
        <footer className={`mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-5 gap-y-1 rounded-lg px-3 py-1.5 text-sm text-muted-foreground${background ? " bg-card" : ""}`}>
          {links.map((l) => (
            <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {l.label}
            </a>
          ))}
          <span>{t("booking.powered")}</span>
        </footer>
      </div>
    </main>
  );
}

function Avatar({ person }: { person: PublicPerson }) {
  const [broken, setBroken] = useState(false);
  const initials = person.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const box = "h-20 w-20 shrink-0 rounded-3xl @3xl:h-32 @3xl:w-32";
  return person.hasAvatar && !broken ? (
    <img src={withBasePath(booking.avatarUrl(person.slug))} alt="" width={128} height={128} onError={() => setBroken(true)} className={`${box} object-cover`} />
  ) : (
    <span className={`${box} flex items-center justify-center bg-primary text-3xl font-semibold text-primary-foreground`} aria-hidden="true">
      {initials}
    </span>
  );
}

function PlaceLine({ t, kind, value, booked = false }: { t: T; kind: PublicType["locationKind"]; value: string; booked?: boolean }) {
  const icon = kind === "video" || kind === "meeting" ? <Video className="h-4 w-4" /> : kind === "phone" ? <Phone className="h-4 w-4" /> : <MapPin className="h-4 w-4" />;
  // Step 78: a booked Xenaxio Meeting shows its own link.
  if (kind === "meeting" && booked && /^https:\/\/\S+\/meet\/[a-z0-9]{10,32}$/.test(value)) {
    return (
      <p className="flex items-start gap-2.5 text-[0.9375rem] text-muted-foreground">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <a href={value} target="_blank" rel="noopener" className="text-foreground underline decoration-primary decoration-2 underline-offset-4">
          {t("booking.place.meeting_booked")}
        </a>
      </p>
    );
  }
  // A booked video meeting shows its link instead of "you get the link with the confirmation".
  const text = kind === "address" && value ? value : booked && kind === "video" ? t("booking.place.video_booked") : t(`booking.place.${kind}`);
  return (
    <p className="flex items-start gap-2.5 text-[0.9375rem] text-muted-foreground">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{text}</span>
    </p>
  );
}

function Message({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      {icon && <div className="mb-3 flex justify-center">{icon}</div>}
      <h1 className={heading}>{title}</h1>
      {children && <div className="mx-auto mt-2 max-w-md space-y-3 text-base text-muted-foreground">{children}</div>}
    </div>
  );
}

/** The booked or chosen time, large. */
function TimeBlock({ hours, day, zone, children }: { hours: string; day: string; zone?: string; children?: ReactNode }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-5 gap-y-1 rounded-2xl px-5 py-4 ${tint}`}>
      <div>
        <p className={`font-semibold leading-tight tracking-tight tabular-nums ${zone ? "text-4xl" : "text-2xl"}`}>{hours}</p>
        <p className="mt-1 text-base">{day}</p>
        {zone && <p className="text-sm text-muted-foreground">{zone.replace(/_/g, " ")}</p>}
      </div>
      {children}
    </div>
  );
}

/** The last step: a check mark in the company's colour and what happens next. */
function Finished({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="max-w-2xl space-y-6" role="status">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="h-7 w-7" />
        </span>
        <h2 className="text-3xl font-semibold leading-tight tracking-tight">{title}</h2>
      </div>
      {children}
    </div>
  );
}

// --- Day and time picker ---------------------------------------------------------

const WEEKS = 4;
/** The Monday of a day's week (both YYYY-MM-DD). */
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/**
 * Four weeks of days in the visitor's zone with the free starts the platform
 * offers, beginning with the week of the first free one: no weeks that are
 * over. Only days with free time can be chosen.
 */
function SlotPicker({
  t,
  lang,
  timeZone,
  setTimeZone,
  horizonDays,
  load,
  onPick,
  onNoFit,
  reloadKey,
}: {
  t: T;
  lang: Lang;
  timeZone: string;
  setTimeZone: (tz: string) => void;
  horizonDays: number;
  load: (from: Date, to: Date) => Promise<string[]>;
  onPick: (start: string) => void;
  /** Ask for another time (only when the type allows requests). */
  onNoFit?: () => void;
  reloadKey?: number;
}) {
  const f = useFormat(lang, timeZone);
  const today = localDate(new Date(), timeZone);
  const lastDay = localDate(new Date(Date.now() + horizonDays * 86_400_000), timeZone);
  // `home`: the first week shown; earlier ones hold no free time.
  const [home, setHome] = useState(() => mondayOf(today));
  const [start, setStart] = useState(home);
  const anchored = useRef(false);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setSlots(null);
    setError(null);
    const from = new Date(Math.max(zonedToUtc(start, timeZone).getTime(), Date.now()));
    const to = zonedToUtc(addDays(start, WEEKS * 7), timeZone);
    load(from, to)
      .then((s) => {
        if (!live) return;
        if (!anchored.current) {
          anchored.current = true;
          const first = s.map((x) => localDate(new Date(x), timeZone)).sort()[0];
          const week = first ? mondayOf(first) : start;
          if (week > start) {
            setHome(week);
            setStart(week);
            return;
          }
        }
        setSlots(s);
      })
      .catch((err: unknown) => live && (setError(errorMessage(t, err)), setSlots([])));
    return () => {
      live = false;
    };
  }, [start, timeZone, load, t, reloadKey]);

  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of slots ?? []) {
      const d = localDate(new Date(s), timeZone);
      m.set(d, [...(m.get(d) ?? []), s]);
    }
    return m;
  }, [slots, timeZone]);

  // Pick the first day with free time once the weeks are loaded.
  useEffect(() => {
    if (!slots) return;
    if (day && byDay.has(day)) return;
    setDay([...byDay.keys()].sort()[0] ?? null);
  }, [slots, byDay, day]);

  const days = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(start, i));
  const noon = (d: string) => zonedToUtc(`${d}T12:00`, timeZone);
  const shift = (weeks: number) => {
    const next = addDays(start, weeks * 7);
    setStart(next < home ? home : next);
    setDay(null);
  };
  // In another zone a free time may fall into an earlier week: look for the first one again.
  const changeZone = (zone: string) => {
    const first = mondayOf(localDate(new Date(), zone));
    anchored.current = false;
    setHome(first);
    setStart(first);
    setDay(null);
    setTimeZone(zone);
  };
  const canBack = start > home;
  const canForward = addDays(start, WEEKS * 7) <= lastDay;
  const times = day ? (byDay.get(day) ?? []) : [];
  const parts = (
    [
      ["morning", 0, 12],
      ["afternoon", 12, 17],
      ["evening", 17, 24],
    ] as const
  )
    .map(([key, from, to]) => ({ key, times: times.filter((s) => f.hour(s) >= from && f.hour(s) < to) }))
    .filter((p) => p.times.length);
  const empty = slots !== null && slots.length === 0 && !error;
  const zones = useMemo(() => timeZones([timeZone, browserTimeZone(), "Europe/Berlin"]), [timeZone]);

  return (
    <div className="@container">
      <div className="grid gap-7 @xl:grid-cols-[minmax(0,1fr)_13rem] @2xl:grid-cols-[minmax(0,1fr)_15rem] @2xl:gap-9">
        <div className="w-full max-w-[30rem]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-base text-muted-foreground" aria-live="polite">
              {f.dayMonth(noon(days[0]!))} – {f.dayMonth(noon(days[days.length - 1]!))}
            </p>
            <div className="flex gap-1">
              <button type="button" onClick={() => shift(-WEEKS)} disabled={!canBack} className={`flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted disabled:opacity-30 ${focusRing}`} aria-label={t("booking.prev_month")}>
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button type="button" onClick={() => shift(WEEKS)} disabled={!canForward} className={`flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted disabled:opacity-30 ${focusRing}`} aria-label={t("booking.next_month")}>
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="mb-1 grid grid-cols-7 gap-1.5 text-center text-sm text-muted-foreground" aria-hidden="true">
            {f.weekdays.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5" aria-busy={slots === null}>
            {days.map((d) => {
              const free = byDay.has(d);
              const selected = d === day;
              return (
                <button
                  key={d}
                  type="button"
                  disabled={!free}
                  onClick={() => setDay(d)}
                  aria-pressed={selected}
                  aria-label={`${f.day(noon(d))}${free ? "" : ` – ${t("booking.no_times_short")}`}`}
                  className={`flex aspect-square w-full min-w-0 flex-col items-center justify-center rounded-xl text-[1.0625rem] leading-tight transition-colors ${focusRing} ${
                    selected ? "bg-primary font-semibold text-primary-foreground ring-1 ring-inset ring-foreground/50" : free ? `${tint} font-semibold hover:ring-2 hover:ring-inset hover:ring-primary` : "text-muted-foreground"
                  }`}
                >
                  {Number(d.slice(8))}
                  {d.endsWith("-01") && <span className="text-xs font-medium">{f.monthShort(noon(d))}</span>}
                </button>
              );
            })}
          </div>
          <label className="mt-4 flex items-center gap-2.5 text-muted-foreground">
            <Globe className="h-[18px] w-[18px] shrink-0" />
            <span className="sr-only">{t("booking.time_zone")}</span>
            <select value={timeZone} onChange={(e) => changeZone(e.target.value)} className={`h-11 min-w-0 max-w-full rounded-lg bg-card px-1.5 text-[0.9375rem] text-foreground ${focusRing}`}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          {error && (
            <div className="mt-3">
              <Notice kind="error">{error}</Notice>
            </div>
          )}
        </div>
        <div>
          {slots === null ? (
            <p className="text-base text-muted-foreground">{t("booking.loading")}</p>
          ) : day ? (
            <>
              <h3 className="mb-4 text-lg font-semibold leading-snug">{f.dayTitle(noon(day))}</h3>
              {parts.map((p) => (
                <div key={p.key} className="mb-4">
                  <p className="mb-2 text-sm text-muted-foreground">{t(`booking.${p.key}`)}</p>
                  <div className={`grid grid-cols-3 gap-2 ${times.length > 16 ? "" : "@xl:grid-cols-2"}`}>
                    {p.times.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => onPick(s)}
                        className={`min-h-12 rounded-xl border border-muted-foreground/70 text-base font-semibold tabular-nums hover:border-primary hover:bg-primary hover:text-primary-foreground ${focusRing}`}
                      >
                        {f.time(s)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </>
          ) : (
            <p className="text-base text-muted-foreground">{empty ? t("booking.no_times_month") : t("booking.pick_day")}</p>
          )}
          {onNoFit && slots !== null && (
            <button type="button" onClick={onNoFit} className={linkButton}>
              {t("booking.ask_other_time")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Visitor's details ------------------------------------------------------------

interface GuestDraft {
  name: string;
  email: string;
  phone: string;
  company: string;
  message: string;
  website: string;
}

function GuestFields({ t, type, draft, setDraft }: { t: T; type: PublicType; draft: GuestDraft; setDraft: (d: GuestDraft) => void }) {
  const field = (key: keyof GuestDraft) => ({ value: draft[key], onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value }) });
  const label = (text: string, required: boolean) => (
    <span className="mb-1.5 block text-[0.9375rem] font-medium">
      {text}
      {required ? " *" : <span className="font-normal text-muted-foreground"> ({t("booking.optional")})</span>}
    </span>
  );
  return (
    <div className="@container space-y-4">
      <div className="grid gap-4 @lg:grid-cols-2">
      <label className="block">
        {label(t("booking.name"), true)}
        <Input className={input} required maxLength={100} autoComplete="name" {...field("name")} />
      </label>
      <label className="block">
        {label(t("booking.email"), true)}
        <Input className={input} required type="email" maxLength={254} autoComplete="email" {...field("email")} />
      </label>
      </div>
      {/* Step 77: the company goes to Salesforce as the lead's company. */}
      {(type.askCompany ?? "off") !== "off" && (
        <label className="block">
          {label(t("booking.company"), type.askCompany === "required")}
          <Input className={input} required={type.askCompany === "required"} maxLength={80} autoComplete="organization" {...field("company")} />
        </label>
      )}
      {type.askPhone !== "off" && (
        <label className="block">
          {label(t("booking.phone"), type.askPhone === "required")}
          <Input className={input} required={type.askPhone === "required"} type="tel" maxLength={40} autoComplete="tel" {...field("phone")} />
          {type.locationKind === "phone" && <span className="mt-1 block text-sm text-muted-foreground">{t("booking.phone_hint")}</span>}
        </label>
      )}
      {type.askMessage !== "off" && (
        <label className="block">
          {label(t("booking.message"), type.askMessage === "required")}
          <textarea
            required={type.askMessage === "required"}
            maxLength={2000}
            rows={3}
            className={textarea}
            {...field("message")}
          />
        </label>
      )}
      {/* Left empty by people; bots fill every field. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" {...field("website")} />
        </label>
      </div>
    </div>
  );
}

const guestOf = (d: GuestDraft) => ({
  name: d.name.trim(),
  email: d.email.trim(),
  ...(d.phone.trim() ? { phone: d.phone.trim() } : {}),
  ...(d.company.trim() ? { company: d.company.trim() } : {}),
  ...(d.message.trim() ? { message: d.message.trim() } : {}),
  ...(d.website ? { website: d.website } : {}),
  // Step 77: the booking page's address with its utm_* parameters (the lead's source).
  page: window.location.href,
});

/**
 * Step 58: keeps the tab title of a booking page ("Demo – Eugen · Acme", as in the
 * link preview). Next puts the app's own <title> back after the page set one, so
 * the title is set again whenever <head> changes (as in hooks/use-document-title).
 */
function useBookingTitle(parts: (string | null | undefined)[] | null) {
  const portal = usePortal();
  const company = portal?.kind === "tenant" ? portal.name : null;
  const title = parts ? [parts.filter(Boolean).join(" – "), company].filter(Boolean).join(" · ") : null;
  useEffect(() => {
    if (!title) return;
    // The browser reads the title back with its spaces collapsed; comparing with
    // that ends the round, otherwise every write would set off the observer again.
    let readBack: string | null = null;
    const apply = () => {
      const current = document.title;
      if (current === title || current === readBack) return;
      document.title = title;
      readBack = document.title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
}

// --- One meeting type ------------------------------------------------------------

type Step = { kind: "pick" } | { kind: "form"; start: string } | { kind: "done"; start: string; end: string; ics: string; manageUrl: string } | { kind: "request" } | { kind: "requested"; proposals: string[] };

interface PageMeta {
  legal: Legal;
  look?: Look;
  /** The meeting type's colour: the accent of its page. */
  color?: string | null;
}

function TypePage({ t, lang, user, typeSlug, details, guest, onMeta }: { t: T; lang: Lang; user: string; typeSlug: string; details: boolean; guest: EmbedGuest | null; onMeta: (m: PageMeta) => void }) {
  const [data, setData] = useState<{ person: PublicPerson; type: PublicType } | null>(null);
  const [missing, setMissing] = useState(false);
  useBookingTitle(data && [data.type.title, data.person.name]);
  const [timeZone, setTimeZone] = useState("Europe/Berlin");
  const [step, setStep] = useState<Step>({ kind: "pick" });
  const [draft, setDraft] = useState<GuestDraft>({ name: "", email: "", phone: "", company: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [proposals, setProposals] = useState<{ date: string; time: string }[]>([{ date: "", time: "" }]);
  const f = useFormat(lang, timeZone);

  useEffect(() => {
    setTimeZone(browserTimeZone());
    booking
      .type(user, typeSlug)
      .then((r) => {
        setData({ person: r.person, type: r.type });
        onMeta({ legal: r.legal, look: r.look, color: r.type.color });
      })
      .catch(() => setMissing(true));
  }, [user, typeSlug, onMeta]);

  // The website already knows the guest: what they typed here themselves stays.
  useEffect(() => {
    if (guest) setDraft((d) => ({ ...d, name: d.name || guest.name, email: d.email || guest.email }));
  }, [guest]);

  // On a phone the next step starts above the button just pressed: show its beginning.
  // Not inside a website's frame, whose page would scroll too.
  const section = useRef<HTMLElement>(null);
  const shown = useRef(step.kind);
  useEffect(() => {
    if (shown.current === step.kind) return;
    shown.current = step.kind;
    const box = section.current;
    if (box && window.parent === window && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: "start" });
  }, [step.kind]);

  const load = useCallback((from: Date, to: Date) => booking.slots(user, typeSlug, from, to).then((r) => r.slots), [user, typeSlug]);

  if (missing) return <Message title={t("booking.not_found_title")}>{t("booking.not_found_text")}</Message>;
  if (!data) return <Message title={t("booking.loading")} />;
  const { person, type } = data;
  const end = (start: string) => new Date(new Date(start).getTime() + type.durationMinutes * 60_000).toISOString();

  const submitBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (step.kind !== "form") return;
    setBusy(true);
    setError(null);
    try {
      const res = await booking.book(user, typeSlug, { start: step.start, ...guestOf(draft), timeZone, locale: mailLocale(lang) ?? "en" });
      setStep({ kind: "done", start: res.start, end: res.end, ics: res.ics, manageUrl: res.manageUrl });
    } catch (err) {
      setError(errorMessage(t, err));
      if (err instanceof XenaxioApiError && err.code === "slot_taken") {
        setStep({ kind: "pick" });
        setReload((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  const submitRequest = async (e: FormEvent) => {
    e.preventDefault();
    const chosen = proposals.filter((p) => p.date && p.time).map((p) => zonedToUtc(`${p.date}T${p.time}`, timeZone).toISOString());
    if (!chosen.length) {
      setError(t("booking.errors.proposals_invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await booking.request(user, typeSlug, { proposals: chosen, ...guestOf(draft), timeZone, locale: mailLocale(lang) ?? "en" });
      setStep({ kind: "requested", proposals: res.proposals.length ? res.proposals : chosen });
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const minDate = localDate(new Date(), timeZone);
  const maxDate = localDate(new Date(Date.now() + type.horizonDays * 86_400_000), timeZone);

  return (
    <div className={details ? "grid @3xl:grid-cols-[17.5rem_minmax(0,1fr)] @5xl:grid-cols-[19rem_minmax(0,1fr)]" : ""}>
      {/* details=0 (embedded): one line with the title instead of the column. */}
      {!details && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-5 py-3 text-base @3xl:px-8">
          <span className="font-semibold">{type.title}</span>
          <span className="text-muted-foreground">{t("booking.minutes", { n: type.durationMinutes })}</span>
        </div>
      )}
      {details && (
        <aside className="bg-primary/5 p-5 dark:bg-muted/40 @3xl:p-8">
          <div className="flex items-center gap-4 @3xl:flex-col @3xl:items-start @3xl:gap-5">
            <Avatar person={person} />
            <div className="min-w-0">
              <p className="text-base text-muted-foreground">{person.name}</p>
              <h1 className="mt-0.5 text-[1.65rem] font-bold leading-tight tracking-tight [overflow-wrap:anywhere] @3xl:text-3xl">{type.title}</h1>
            </div>
          </div>
          {type.description && <p className="mt-4 whitespace-pre-wrap text-base [overflow-wrap:anywhere]">{type.description}</p>}
          <div className="mt-4 space-y-2.5">
            <p className="flex items-center gap-2.5 text-[0.9375rem] text-muted-foreground">
              <Clock className="h-4 w-4 shrink-0" />
              {t("booking.minutes", { n: type.durationMinutes })}
            </p>
            <PlaceLine t={t} kind={type.locationKind} value={type.location} />
          </div>
        </aside>
      )}
      <section ref={section} className="min-w-0 px-4 py-6 @3xl:p-8">
        {error && (
          <div className="mb-4">
            <Notice kind="error">{error}</Notice>
          </div>
        )}
        {step.kind === "pick" && (
          <>
            <h2 className={`mb-3 ${heading}`}>{t("booking.pick_title")}</h2>
            {type.hasHours ? (
              <SlotPicker
                t={t}
                lang={lang}
                timeZone={timeZone}
                setTimeZone={setTimeZone}
                horizonDays={type.horizonDays}
                load={load}
                onPick={(start) => (setStep({ kind: "form", start }), setError(null))}
                onNoFit={type.allowRequests ? () => setStep({ kind: "request" }) : undefined}
                reloadKey={reload}
              />
            ) : type.allowRequests ? (
              <div className="space-y-4 text-base text-muted-foreground">
                <p>{t("booking.no_hours")}</p>
                <button type="button" className={primaryButton} onClick={() => setStep({ kind: "request" })}>
                  {t("booking.ask_time")}
                </button>
              </div>
            ) : (
              <p className="text-base text-muted-foreground">{t("booking.no_times_month")}</p>
            )}
          </>
        )}
        {step.kind === "form" && (
          <form onSubmit={submitBooking} className="relative max-w-2xl space-y-5">
            <h2 className={heading}>{t("booking.details_title")}</h2>
            <TimeBlock hours={f.hours(step.start, end(step.start))} day={f.dayTitle(step.start)}>
              <button type="button" className={linkButton} onClick={() => (setStep({ kind: "pick" }), setError(null))}>
                {t("booking.change_time")}
              </button>
            </TimeBlock>
            <GuestFields t={t} type={type} draft={draft} setDraft={setDraft} />
            <button type="submit" disabled={busy} className={`${primaryButton} w-full sm:w-auto`}>
              {busy ? t("booking.booking") : t("booking.book")}
            </button>
          </form>
        )}
        {step.kind === "request" && (
          <form onSubmit={submitRequest} className="relative max-w-2xl space-y-5">
            <h2 className={heading}>{t("booking.request_title")}</h2>
            <p className="text-base text-muted-foreground">{t("booking.request_text", { name: person.name })}</p>
            <div className="space-y-2">
              {proposals.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    className={input}
                    type="date"
                    aria-label={t("booking.proposal_date", { n: i + 1 })}
                    min={minDate}
                    max={maxDate}
                    required={i === 0}
                    value={p.date}
                    onChange={(e) => setProposals(proposals.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
                  />
                  <Input
                    className={input}
                    type="time"
                    step={900}
                    aria-label={t("booking.proposal_time", { n: i + 1 })}
                    required={i === 0 || !!p.date}
                    value={p.time}
                    onChange={(e) => setProposals(proposals.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
                  />
                </div>
              ))}
              {proposals.length < 3 && (
                <button type="button" onClick={() => setProposals([...proposals, { date: "", time: "" }])} className={linkButton}>
                  {t("booking.add_proposal")}
                </button>
              )}
              <p className="text-sm text-muted-foreground">{t("booking.times_in", { zone: timeZone.replace(/_/g, " ") })}</p>
            </div>
            <GuestFields t={t} type={type} draft={draft} setDraft={setDraft} />
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={busy} className={primaryButton}>
                {busy ? t("booking.booking") : t("booking.send_request")}
              </button>
              <button type="button" className={plainButton} disabled={busy} onClick={() => (setStep({ kind: "pick" }), setError(null))}>
                {t("booking.back")}
              </button>
            </div>
          </form>
        )}
        {step.kind === "done" && (
          <Finished title={t("booking.done_title")}>
            <TimeBlock hours={f.hours(step.start, step.end)} day={f.dayTitle(step.start)} zone={timeZone} />
            {!details && <PlaceLine t={t} kind={type.locationKind} value={type.location} />}
            <p className="text-base text-muted-foreground [overflow-wrap:anywhere]">{t("booking.done_mail", { email: draft.email.trim() })}</p>
            <div className="flex flex-wrap gap-3">
              {step.ics && (
                <button type="button" className={primaryButton} onClick={() => downloadIcs(step.ics, `${type.slug}.ics`)}>
                  <Calendar className="h-5 w-5" />
                  {t("booking.add_to_calendar")}
                </button>
              )}
              {step.manageUrl && (
                <a className={plainButton} href={step.manageUrl}>
                  {t("booking.manage_link")}
                </a>
              )}
            </div>
          </Finished>
        )}
        {step.kind === "requested" && (
          <Finished title={t("booking.requested_title")}>
            <p className="text-base text-muted-foreground">{t("booking.requested_text", { name: person.name })}</p>
            <ul className={`space-y-1 rounded-2xl px-5 py-4 text-base font-medium ${tint}`}>
              {step.proposals.map((p) => (
                <li key={p}>{f.range(p, end(p))}</li>
              ))}
            </ul>
          </Finished>
        )}
      </section>
    </div>
  );
}

// --- The employee's meeting types --------------------------------------------------

function PersonPage({ t, user, onMeta }: { t: T; user: string; onMeta: (m: PageMeta) => void }) {
  const [data, setData] = useState<{ person: PublicPerson; types: PublicType[] } | null>(null);
  const [missing, setMissing] = useState(false);
  useBookingTitle(data && [t("booking.book"), data.person.name]);
  useEffect(() => {
    booking
      .page(user)
      .then((r) => {
        setData(r);
        onMeta({ legal: r.legal, look: r.look });
      })
      .catch(() => setMissing(true));
  }, [user, onMeta]);
  if (missing) return <Message title={t("booking.not_found_title")}>{t("booking.not_found_text")}</Message>;
  if (!data) return <Message title={t("booking.loading")} />;
  return (
    <div className="p-6 sm:p-8">
      <div className="mb-7 flex flex-col items-center gap-2 text-center">
        <Avatar person={data.person} />
        <h1 className="mt-2 text-3xl font-bold leading-tight tracking-tight">{data.person.name}</h1>
        <p className="text-base text-muted-foreground">{t("booking.choose_type")}</p>
      </div>
      {data.types.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">{t("booking.no_types")}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.types.map((type) => (
            <li key={type.slug}>
              <a href={`${bookPath(data.person.slug, type.slug)}${typeof window === "undefined" ? "" : window.location.search}`} className={`block h-full rounded-2xl border border-muted-foreground/50 p-5 hover:border-primary hover:bg-muted/40 ${focusRing}`}>
                <span className="flex items-center gap-2.5 text-lg font-semibold">
                  {type.color && <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: type.color }} aria-hidden="true" />}
                  {type.title}
                </span>
                <span className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock className="h-4 w-4" />
                  {t("booking.minutes", { n: type.durationMinutes })}
                </span>
                {type.description && <span className="mt-2 line-clamp-2 block text-sm text-muted-foreground">{type.description}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- The visitor's link: move or cancel ------------------------------------------------

function ManagePage({ t, lang, token }: { t: T; lang: Lang; token: string }) {
  const [view, setView] = useState<ManageView | null>(null);
  const [missing, setMissing] = useState(false);
  const [mode, setMode] = useState<"view" | "move" | "cancel">("view");
  const [timeZone, setTimeZone] = useState("Europe/Berlin");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const f = useFormat(lang, timeZone);

  useEffect(() => {
    setTimeZone(browserTimeZone());
    booking
      .manage(token)
      .then((r) => setView(r.booking))
      .catch(() => setMissing(true));
  }, [token]);
  const load = useCallback((from: Date, to: Date) => booking.manageSlots(token, from, to).then((r) => r.slots), [token]);

  if (missing) return <Message title={t("booking.link_invalid_title")}>{t("booking.link_invalid_text")}</Message>;
  if (!view) return <Message title={t("booking.loading")} />;

  const run = async (work: () => Promise<{ booking: ManageView }>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      setView((await work()).booking);
      setMode("view");
      setDone(message);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const again = view.person.slug ? bookPath(view.person.slug, ...(view.typeSlug ? [view.typeSlug] : [])) : null;
  const status = t(`booking.status.${view.status}`);
  const meetingEnd = (s: string) => new Date(new Date(s).getTime() + view.durationMinutes * 60_000).toISOString();

  return (
    <div className="p-6 sm:p-8">
      <p className="text-base text-muted-foreground">{view.person.name}</p>
      <h1 className="mt-0.5 text-3xl font-bold leading-tight tracking-tight">{view.title}</h1>
      <p className="mt-2 inline-block rounded-full bg-muted px-3 py-1 text-sm font-medium">{status}</p>
      <div className="mt-4 space-y-2">
        {view.start && view.end ? (
          <div className="max-w-2xl pb-2">
            <TimeBlock hours={f.hours(view.start, view.end)} day={f.dayTitle(view.start)} zone={timeZone} />
          </div>
        ) : (
          view.proposals.map((p) => (
            <p key={p} className="flex items-start gap-2.5 text-base">
              <Calendar className="mt-0.5 h-4 w-4 shrink-0" />
              {f.range(p, meetingEnd(p))}
            </p>
          ))
        )}
        {view.status === "confirmed" && <PlaceLine t={t} kind={view.place.kind} value={view.place.value} booked />}
        {view.status === "confirmed" && view.place.kind === "video" && view.place.value && safeHttpUrl(view.place.value) && (
          <a href={safeHttpUrl(view.place.value)} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center ${linkButton}`}>
            {t("booking.join_call")}
          </a>
        )}
      </div>
      {done && (
        <div className="mt-4">
          <Notice kind="success">{done}</Notice>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {view.canChange && mode === "view" && (
        <div className="mt-6 flex flex-wrap gap-2">
          {view.status === "confirmed" && view.typeSlug && (
            <button type="button" className={primaryButton} onClick={() => (setMode("move"), setDone(null))}>
              {t("booking.move")}
            </button>
          )}
          <button type="button" className={plainButton} onClick={() => (setMode("cancel"), setDone(null))}>
            {view.status === "requested" ? t("booking.withdraw") : t("booking.cancel")}
          </button>
        </div>
      )}
      {mode === "move" && (
        <div className="mt-6">
          <h2 className={`mb-3 ${heading}`}>{t("booking.move_title")}</h2>
          <SlotPicker
            t={t}
            lang={lang}
            timeZone={timeZone}
            setTimeZone={setTimeZone}
            horizonDays={365}
            load={load}
            onPick={(start) => void run(() => booking.reschedule(token, start), t("booking.moved"))}
          />
          <button type="button" className={`${plainButton} mt-4`} onClick={() => setMode("view")} disabled={busy}>
            {t("booking.back")}
          </button>
        </div>
      )}
      {mode === "cancel" && (
        <form
          className="mt-6 max-w-md space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => booking.cancelByGuest(token, reason.trim() || undefined), view.status === "requested" ? t("booking.withdrawn") : t("booking.cancelled"));
          }}
        >
          {view.status === "confirmed" && (
            <label className="block">
              <span className="mb-1.5 block text-[0.9375rem] font-medium">
                {t("booking.reason")} <span className="font-normal text-muted-foreground">({t("booking.optional")})</span>
              </span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className={textarea} />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={`${buttonBase} bg-destructive font-semibold text-destructive-foreground hover:bg-destructive/90`}>
              {view.status === "requested" ? t("booking.withdraw") : t("booking.cancel_confirm")}
            </button>
            <button type="button" className={plainButton} onClick={() => setMode("view")}>
              {t("booking.back")}
            </button>
          </div>
        </form>
      )}
      {!view.canChange && view.status !== "confirmed" && again && (
        <a href={again} className={`${primaryButton} mt-6`}>
          {t("booking.book_again")}
        </a>
      )}
    </div>
  );
}

// --- Page ------------------------------------------------------------------------

export function BookingPage() {
  const [route, setRoute] = useState<Route | null>(null);
  const { lang, setLang, version } = useGuestLang("de");
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [embed, setEmbed] = useState<EmbedOptions>(() => parseEmbed(""));
  const content = useRef<HTMLDivElement>(null);
  const guest = useEmbedMessages(embed.embed, content);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- version: the language's strings arrived
  const t: T = useCallback((k, v) => translate(lang, k, v), [lang, version]);
  const company = meta?.look?.theme;
  useForcedTheme(embed.theme ?? (company === "light" || company === "dark" ? company : null), embed.embed && embed.background === "transparent");

  useEffect(() => {
    const options = parseEmbed(window.location.search);
    setLang(options.lang ?? guestLocale());
    setEmbed(options);
    const read = () => setRoute(parseBookingRoute(window.location.pathname, window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [setLang]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <Shell lang={lang} setLang={setLang} legal={meta?.legal} embed={embed} accent={meta?.color ?? null} content={content}>
      {!route ? (
        <Message title={t("booking.loading")} />
      ) : route.kind === "type" ? (
        <TypePage key={`${route.user}/${route.type}`} t={t} lang={lang} user={route.user} typeSlug={route.type} details={embed.details} guest={guest} onMeta={setMeta} />
      ) : route.kind === "person" ? (
        <PersonPage t={t} user={route.user} onMeta={setMeta} />
      ) : route.kind === "manage" ? (
        <ManagePage t={t} lang={lang} token={route.token} />
      ) : (
        <Message title={t("booking.not_found_title")}>{t("booking.not_found_text")}</Message>
      )}
    </Shell>
  );
}
