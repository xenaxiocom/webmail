// Step 140: the language is guessed in the browser; messages on screen ask
// for stored translations in one batch per room; "translate automatically"
// takes only recent messages in a language the person does not understand.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  chatTranslatePrefs: vi.fn(),
  setChatTranslatePrefs: vi.fn(),
  lookupTranslations: vi.fn(),
  translateMessages: vi.fn(),
}));
vi.mock("@/lib/xenaxio/api", () => ({ xenaxio: api }));
const detect = vi.hoisted(() => (t: string) => (/dzień|jutro|budowie/i.test(t) ? "pl" : /morgen|baustelle/i.test(t) ? "de" : "en"));
vi.mock("tinyld/light", () => ({ detect }));

import { autoFor, guessLanguage, loadDetector, offerFor, setDetector, translationOf, understoodOf, useTranslations, AUTO_MS } from "../translate";

const PL = "Jutro zaczynamy o szóstej na budowie przy dworcu.";
const DE = "Morgen fangen wir um sechs auf der Baustelle am Bahnhof an.";

function reset(auto = false) {
  useTranslations.setState({ prefs: { auto, languages: null }, available: true, reason: null, known: true, byKey: {}, busy: {}, errors: {}, hidden: {}, asked: {} });
}

describe("translating messages in Rooms (step 140)", () => {
  beforeEach(async () => {
    for (const f of Object.values(api)) f.mockReset();
    await loadDetector();
    setDetector(detect);
    reset();
  });
  afterEach(() => vi.useRealTimers());

  it("guesses the language only from enough plain text, Ukrainian by its own letters", () => {
    expect(guessLanguage(PL)).toBe("pl");
    expect(guessLanguage("ok, danke")).toBeNull();
    expect(guessLanguage("@anna https://example.com/x `code` #bau ok")).toBeNull();
    expect(guessLanguage("Завтра починаємо о шостій на будівництві біля вокзалу.")).toBe("uk");
    setDetector(null);
    expect(guessLanguage(PL)).toBeNull();
  });

  it("offers the button unless the message is in a language the person understands", () => {
    expect(understoodOf({ auto: false, languages: null }, "de")).toEqual(["de"]);
    expect(understoodOf({ auto: false, languages: ["de", "pl"] }, "de")).toEqual(["de", "pl"]);
    expect(offerFor(PL, ["de"])).toBe(true);
    expect(offerFor(DE, ["de"])).toBe(false);
    expect(offerFor(PL, ["de", "pl"])).toBe(false);
    // Too short to guess: the button stays, automatic translation leaves it.
    expect(offerFor("jutro", ["de"])).toBe(true);
    expect(autoFor("jutro", Date.now(), ["de"])).toBe(false);
    expect(autoFor(PL, Date.now(), ["de"])).toBe(true);
    expect(autoFor(PL, Date.now() - AUTO_MS - 1000, ["de"])).toBe(false);
  });

  it("asks once per room for the stored translations of what is on screen", async () => {
    vi.useFakeTimers();
    api.lookupTranslations.mockResolvedValue({ translations: { $1: { state: "done", source: "pl", text: DE, version: "$1" } } });
    const { want } = useTranslations.getState();
    const now = Date.now();
    want({ roomId: "!r", eventId: "$1", text: PL, ts: now }, "de");
    want({ roomId: "!r", eventId: "$2", editId: "$2e", text: PL, ts: now }, "de");
    want({ roomId: "!r", eventId: "$1", text: PL, ts: now }, "de");
    await vi.advanceTimersByTimeAsync(100);
    expect(api.lookupTranslations).toHaveBeenCalledTimes(1);
    expect(api.lookupTranslations).toHaveBeenCalledWith({ roomId: "!r", target: "de", items: [{ eventId: "$1" }, { eventId: "$2", editId: "$2e" }] });
    expect(api.translateMessages).not.toHaveBeenCalled();
    const s = useTranslations.getState();
    expect(translationOf(s, { roomId: "!r", eventId: "$1" })?.text).toBe(DE);
    // A translation of an older version is not shown.
    expect(translationOf(s, { roomId: "!r", eventId: "$1", editId: "$1e" })).toBeNull();
  });

  it("translates recent foreign messages automatically when the person wants it, quietly on failure", async () => {
    vi.useFakeTimers();
    reset(true);
    api.lookupTranslations.mockResolvedValue({ translations: {} });
    api.translateMessages.mockResolvedValue({ results: [{ eventId: "$1", translation: { state: "done", source: "pl", text: DE, version: "$1" } }, { eventId: "$4", error: "translation_failed" }] });
    const now = Date.now();
    const { want } = useTranslations.getState();
    want({ roomId: "!r", eventId: "$1", text: PL, ts: now }, "de");
    want({ roomId: "!r", eventId: "$2", text: DE, ts: now }, "de");
    want({ roomId: "!r", eventId: "$3", text: PL, ts: now - AUTO_MS - 60_000 }, "de");
    want({ roomId: "!r", eventId: "$4", text: PL, ts: now }, "de");
    await vi.advanceTimersByTimeAsync(100);
    expect(api.translateMessages).toHaveBeenCalledTimes(1);
    expect(api.translateMessages).toHaveBeenCalledWith({ roomId: "!r", target: "de", items: [{ eventId: "$1" }, { eventId: "$4" }], auto: true });
    const s = useTranslations.getState();
    expect(s.byKey["!r $1"]?.text).toBe(DE);
    expect(s.errors["!r $4"]).toBeFalsy();
  });

  it("the button: translates, shows the error, and stops offering when the company switched it off", async () => {
    api.translateMessages.mockResolvedValueOnce({ results: [{ eventId: "$1", error: "message_too_long" }] });
    const m = { roomId: "!r", eventId: "$1", text: PL, ts: 1 };
    await useTranslations.getState().translate(m, "de");
    expect(useTranslations.getState().errors["!r $1"]).toBe("message_too_long");
    api.translateMessages.mockRejectedValueOnce(Object.assign(new Error("off"), { code: "translation_off" }));
    await useTranslations.getState().translate(m, "de");
    expect(useTranslations.getState()).toMatchObject({ available: false, reason: "translation_off" });
    expect(useTranslations.getState().errors["!r $1"]).toBe("translation_off");
    expect(useTranslations.getState().busy["!r $1"]).toBe(false);
  });

  it("keeps the person's settings on the platform and takes them back on failure", async () => {
    api.chatTranslatePrefs.mockResolvedValue({ auto: true, languages: ["de", "uk"], available: true });
    await useTranslations.getState().load();
    expect(useTranslations.getState()).toMatchObject({ prefs: { auto: true, languages: ["de", "uk"] }, available: true, known: true });
    api.setChatTranslatePrefs.mockRejectedValueOnce(new Error("x"));
    await expect(useTranslations.getState().savePrefs({ auto: false })).rejects.toThrow();
    expect(useTranslations.getState().prefs.auto).toBe(true);
    api.setChatTranslatePrefs.mockResolvedValueOnce({ auto: false, languages: ["de", "uk"] });
    await useTranslations.getState().savePrefs({ auto: false });
    expect(useTranslations.getState().prefs).toEqual({ auto: false, languages: ["de", "uk"] });
    expect(api.setChatTranslatePrefs).toHaveBeenLastCalledWith({ auto: false });
  });
});
