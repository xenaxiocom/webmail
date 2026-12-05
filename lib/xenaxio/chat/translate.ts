// Step 140: messages in the interface language. The language of a message is
// guessed in the browser (no cost, no text sent); a message in a language the
// person understands gets no button. The platform translates (reading the
// message as the person) and keeps the text for everyone in the room; the
// person's own "translate automatically" (off by default) asks for the recent
// messages on screen in batches. Their settings live on the platform (rule 10).
import { create } from "zustand";
import { xenaxio, type ChatTranslatePrefs, type ChatTranslation, type TranslateUnavailable } from "@/lib/xenaxio/api";

/** "Translate automatically" covers messages up to this age (as on the platform). */
export const AUTO_MS = 7 * 24 * 3600_000;
/** Shorter texts are not guessed: the button stays, automatic translation leaves them. */
export const MIN_GUESS_CHARS = 20;
/** Messages per translate request (as on the platform). */
const MAX_ITEMS = 20;

export type Target = "de" | "en";

/** What the person sees of a message: where to find it and its text. */
export interface TranslatableMessage {
  roomId: string;
  eventId: string;
  /** Its latest edit, if any. */
  editId?: string;
  text: string;
  ts: number;
}

type Detector = (text: string) => string;
let detector: Detector | null = null;
let loading: Promise<void> | null = null;

/** Loads the language guesser once (about 70 KB, only when translating is possible). */
export function loadDetector(): Promise<void> {
  if (detector) return Promise.resolve();
  loading ??= import("tinyld/light")
    .then((m) => {
      detector = m.detect;
      useTranslations.setState((s) => ({ detectorReady: s.detectorReady + 1 }));
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

/** For tests: a guesser of their own. */
export function setDetector(d: Detector | null): void {
  detector = d;
}

/**
 * The language of a text (ISO 639-1), or null when too short or unclear.
 * The light guesser takes Ukrainian for Russian in short texts: letters only
 * Ukrainian has decide it.
 */
export function guessLanguage(text: string): string | null {
  const plain = text
    .replace(/```[\s\S]*?```|`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/(^|\s)[@#][^\s]+/g, " ")
    .trim();
  if (plain.replace(/[\s\p{P}\p{S}\d]/gu, "").length < MIN_GUESS_CHARS - 5 || plain.length < MIN_GUESS_CHARS) return null;
  if (/[іїєґІЇЄҐ]/.test(plain)) return "uk";
  if (!detector) return null;
  const lang = detector(plain);
  return /^[a-z]{2}$/.test(lang) ? lang : null;
}

/** Whether the button makes sense: not for a language the person understands. */
export function offerFor(text: string, understood: string[]): boolean {
  if (!text.trim()) return false;
  const lang = guessLanguage(text);
  return lang === null || !understood.includes(lang);
}

/** Whether "translate automatically" takes this message. */
export function autoFor(text: string, ts: number, understood: string[], now = Date.now()): boolean {
  if (now - ts > AUTO_MS) return false;
  const lang = guessLanguage(text);
  return lang !== null && !understood.includes(lang);
}

const keyOf = (roomId: string, eventId: string) => `${roomId} ${eventId}`;
const codeOf = (err: unknown) => (err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "internal");

interface TranslateState {
  prefs: ChatTranslatePrefs;
  available: boolean;
  reason: TranslateUnavailable | null;
  /** The platform answered the settings. */
  known: boolean;
  /** Bumped when the language guesser has loaded (messages guess again). */
  detectorReady: number;
  /** By room and message. */
  byKey: Record<string, ChatTranslation>;
  busy: Record<string, boolean>;
  errors: Record<string, string>;
  /** Translations the person hid ("Hide"): until the page reloads. */
  hidden: Record<string, boolean>;
  /** Asked for once (stored lookup). */
  asked: Record<string, boolean>;
  load: () => Promise<void>;
  savePrefs: (change: Partial<ChatTranslatePrefs>) => Promise<void>;
  /** A message on screen: its stored translation, and an automatic one when the person wants that. */
  want: (m: TranslatableMessage, target: Target) => void;
  /** The button. */
  translate: (m: TranslatableMessage, target: Target) => Promise<void>;
  setHidden: (roomId: string, eventId: string, hidden: boolean) => void;
}

/** The languages the person understands: their list, else the interface language. */
export function understoodOf(prefs: ChatTranslatePrefs, target: Target): string[] {
  return prefs.languages?.length ? prefs.languages : [target];
}

const lookups = new Map<string, { target: Target; items: Map<string, TranslatableMessage> }>();
const autos = new Map<string, { target: Target; items: Map<string, TranslatableMessage> }>();
let flushing: ReturnType<typeof setTimeout> | null = null;

export const useTranslations = create<TranslateState>((set, get) => {
  const version = (m: TranslatableMessage) => m.editId ?? m.eventId;

  async function request(roomId: string, target: Target, items: TranslatableMessage[], auto: boolean) {
    const keys = items.map((m) => keyOf(roomId, m.eventId));
    set((s) => ({ busy: { ...s.busy, ...Object.fromEntries(keys.map((k) => [k, true])) }, errors: { ...s.errors, ...Object.fromEntries(keys.map((k) => [k, ""])) } }));
    try {
      const res = await xenaxio.translateMessages({ roomId, target, items: items.map((m) => ({ eventId: m.eventId, ...(m.editId ? { editId: m.editId } : {}) })), ...(auto ? { auto: true } : {}) });
      const found: Record<string, ChatTranslation> = {};
      const failed: Record<string, string> = {};
      for (const r of res.results) {
        if ("translation" in r) found[keyOf(roomId, r.eventId)] = r.translation;
        // Automatic ones fail quietly (the button shows why).
        else if (!auto) failed[keyOf(roomId, r.eventId)] = r.error;
      }
      set((s) => ({ byKey: { ...s.byKey, ...found }, errors: { ...s.errors, ...failed } }));
    } catch (err) {
      const code = codeOf(err);
      if (code === "translation_off" || code === "ai_disabled" || code === "ai_limit_reached" || code === "free_limit_reached" || code === "ai_not_configured" || code === "custom_model_missing")
        set({ available: false, reason: code });
      if (!auto) set((s) => ({ errors: { ...s.errors, ...Object.fromEntries(keys.map((k) => [k, code])) } }));
    } finally {
      set((s) => ({ busy: { ...s.busy, ...Object.fromEntries(keys.map((k) => [k, false])) } }));
    }
  }

  async function flush() {
    flushing = null;
    // Automatic translation needs the language guesser.
    if (get().prefs.auto) await loadDetector();
    const rooms = [...lookups];
    lookups.clear();
    for (const [roomId, { target, items }] of rooms) {
      const list = [...items.values()];
      for (let i = 0; i < list.length; i += 200) {
        const part = list.slice(i, i + 200);
        let found: Record<string, ChatTranslation> = {};
        try {
          found = (await xenaxio.lookupTranslations({ roomId, target, items: part.map((m) => ({ eventId: m.eventId, ...(m.editId ? { editId: m.editId } : {}) })) })).translations;
        } catch {
          // Without an answer nothing shows; the next screen asks again.
          set((s) => ({ asked: { ...s.asked, ...Object.fromEntries(part.map((m) => [keyOf(roomId, m.eventId) + version(m), false])) } }));
          continue;
        }
        set((s) => ({ byKey: { ...s.byKey, ...Object.fromEntries(Object.entries(found).map(([id, t]) => [keyOf(roomId, id), t])) } }));
        const { prefs, available } = get();
        if (!prefs.auto || !available) continue;
        const understood = understoodOf(prefs, target);
        const missing = part.filter((m) => !found[m.eventId] && autoFor(m.text, m.ts, understood));
        if (missing.length === 0) continue;
        const entry = autos.get(roomId) ?? { target, items: new Map() };
        for (const m of missing) entry.items.set(m.eventId, m);
        autos.set(roomId, entry);
      }
    }
    for (const [roomId, { target, items }] of [...autos]) {
      autos.delete(roomId);
      const list = [...items.values()];
      for (let i = 0; i < list.length; i += MAX_ITEMS) await request(roomId, target, list.slice(i, i + MAX_ITEMS), true);
    }
    if (lookups.size) schedule();
  }

  function schedule() {
    if (!flushing) flushing = setTimeout(() => void flush(), 80);
  }

  return {
    prefs: { auto: false, languages: null },
    available: false,
    reason: null,
    known: false,
    detectorReady: 0,
    byKey: {},
    busy: {},
    errors: {},
    hidden: {},
    asked: {},
    load: async () => {
      try {
        const res = await xenaxio.chatTranslatePrefs();
        set({ prefs: { auto: res.auto, languages: res.languages }, available: res.available, reason: res.reason ?? null, known: true });
        if (res.available) void loadDetector();
      } catch {
        set({ known: true, available: false });
      }
    },
    savePrefs: async (change) => {
      const before = get().prefs;
      set({ prefs: { ...before, ...change } });
      try {
        set({ prefs: await xenaxio.setChatTranslatePrefs(change) });
      } catch (err) {
        set({ prefs: before });
        throw err;
      }
    },
    want: (m, target) => {
      const { available, asked } = get();
      const tag = keyOf(m.roomId, m.eventId) + version(m);
      if (!available || asked[tag]) return;
      set((s) => ({ asked: { ...s.asked, [tag]: true } }));
      const entry = lookups.get(m.roomId) ?? { target, items: new Map() };
      entry.items.set(m.eventId, m);
      lookups.set(m.roomId, entry);
      schedule();
    },
    translate: async (m, target) => {
      const key = keyOf(m.roomId, m.eventId);
      if (get().busy[key]) return;
      set((s) => ({ hidden: { ...s.hidden, [key]: false } }));
      const stored = get().byKey[key];
      if (stored && stored.version === version(m)) return;
      await request(m.roomId, target, [m], false);
    },
    setHidden: (roomId, eventId, hidden) => set((s) => ({ hidden: { ...s.hidden, [keyOf(roomId, eventId)]: hidden } })),
  };
});

/** The stored translation of this message's current version, if any. */
export function translationOf(state: Pick<TranslateState, "byKey">, m: { roomId: string; eventId: string; editId?: string }): ChatTranslation | null {
  const t = state.byKey[keyOf(m.roomId, m.eventId)];
  return t && t.version === (m.editId ?? m.eventId) ? t : null;
}

export { keyOf as translationKey };
