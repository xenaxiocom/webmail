// Step 140: a translation under the original, "Hide", the menu action, the
// person's settings and the company switch.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ setTranslation: vi.fn(), aiAdmin: vi.fn(), setChatTranslatePrefs: vi.fn(), chatTranslatePrefs: vi.fn() }));
vi.mock("@/lib/xenaxio/api", () => ({ xenaxio: api }));
vi.mock("next-intl", () => ({ useLocale: () => "de" }));

import type { Message } from "@/lib/xenaxio/chat/client";
import { setDetector, useTranslations } from "@/lib/xenaxio/chat/translate";
import { MessageTranslation, TranslateSettingsDialog, useTranslateAction } from "../chat/translation";
import { TranslationSettings } from "../translation-settings";

const PL = "Jutro zaczynamy o szóstej na budowie przy dworcu.";
const msg = (over: Partial<Message> = {}): Message => ({ id: "$1", roomId: "!r", sender: "@p:acme.de", ts: Date.now(), type: "m.room.message", content: { msgtype: "m.text", body: PL }, edited: false, redacted: false, reactions: {}, ...over }) as Message;

function Action({ message }: { message: Message }) {
  const a = useTranslateAction(message);
  return a ? <button onClick={a.run}>{a.label}</button> : <span>none</span>;
}

describe("translation in Rooms (step 140)", () => {
  const translate = vi.fn(async () => {});
  const want = vi.fn();
  beforeEach(() => {
    translate.mockClear();
    want.mockClear();
    for (const f of Object.values(api)) f.mockReset();
    setDetector((t) => (/jutro/i.test(t) ? "pl" : "de"));
    useTranslations.setState({ prefs: { auto: false, languages: null }, available: true, reason: null, known: true, byKey: {}, busy: {}, errors: {}, hidden: {}, asked: {}, translate, want });
  });

  it("shows the translation under the original with its language, and hides it", () => {
    useTranslations.setState({ byKey: { "!r $1": { state: "done", source: "pl", text: "Morgen fangen wir um sechs an.", version: "$1" } } });
    render(<MessageTranslation message={msg()} />);
    expect(want).toHaveBeenCalledWith(expect.objectContaining({ roomId: "!r", eventId: "$1", text: PL }), "de");
    expect(screen.getByText("Morgen fangen wir um sechs an.")).toBeTruthy();
    expect(screen.getByText("Übersetzt aus: Polnisch")).toBeTruthy();
    fireEvent.click(screen.getByText("Übersetzung ausblenden"));
    expect(screen.queryByText("Morgen fangen wir um sechs an.")).toBeNull();
  });

  it("shows nothing for a translation of an older version or the same language, and says why it failed", () => {
    useTranslations.setState({ byKey: { "!r $1": { state: "done", source: "pl", text: "Alt", version: "$1" } } });
    const { unmount } = render(<MessageTranslation message={msg({ editId: "$1e" })} />);
    expect(screen.queryByText("Alt")).toBeNull();
    unmount();
    useTranslations.setState({ byKey: { "!r $1": { state: "same_language", source: "de", version: "$1" } } });
    const second = render(<MessageTranslation message={msg()} />);
    expect(second.container.textContent).toBe("");
    second.unmount();
    useTranslations.setState({ byKey: {}, errors: { "!r $1": "message_too_long" } });
    render(<MessageTranslation message={msg()} />);
    expect(screen.getByText("Die Nachricht ist zu lang zum Übersetzen.")).toBeTruthy();
  });

  it("offers Translate in the menu for a foreign message only, and Hide once it is shown", () => {
    const { unmount } = render(<Action message={msg()} />);
    fireEvent.click(screen.getByText("Übersetzen"));
    expect(translate).toHaveBeenCalledWith(expect.objectContaining({ eventId: "$1" }), "de");
    unmount();
    const own = render(<Action message={msg({ content: { msgtype: "m.text", body: "Morgen fangen wir um sechs auf der Baustelle an." } })} />);
    expect(screen.getByText("none")).toBeTruthy();
    own.unmount();
    useTranslations.setState({ byKey: { "!r $1": { state: "done", source: "pl", text: "Morgen", version: "$1" } } });
    const shown = render(<Action message={msg()} />);
    fireEvent.click(screen.getByText("Übersetzung ausblenden"));
    expect(useTranslations.getState().hidden["!r $1"]).toBe(true);
    shown.unmount();
    // Switched off by the company: no button at all.
    useTranslations.setState({ available: false, reason: "translation_off", byKey: {} });
    render(<Action message={msg()} />);
    expect(screen.getByText("none")).toBeTruthy();
  });

  it("the person's settings: automatic translation and the languages they understand", async () => {
    api.setChatTranslatePrefs.mockImplementation(async (c) => ({ ...useTranslations.getState().prefs, ...c }));
    render(<TranslateSettingsDialog onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText(/Nachrichten automatisch übersetzen in: Deutsch/));
    await waitFor(() => expect(api.setChatTranslatePrefs).toHaveBeenCalledWith({ auto: true }));
    await waitFor(() => expect(screen.getByText("+ Polnisch").closest("button")?.disabled).toBe(false));
    fireEvent.click(screen.getByText("+ Polnisch"));
    await waitFor(() => expect(api.setChatTranslatePrefs).toHaveBeenLastCalledWith({ languages: ["de", "pl"] }));
    fireEvent.change(screen.getByLabelText(/Sprache oder Code/), { target: { value: "ka" } });
    expect(screen.getByText(/^\+ Georgisch/)).toBeTruthy();
  });

  it("the company switch is saved and shows the Free allowance", async () => {
    api.setTranslation.mockResolvedValue({});
    const onSaved = vi.fn();
    render(<TranslationSettings value={{ enabled: false, freeChars: 100_000, usedChars: 2500 }} onSaved={onSaved} />);
    expect(screen.getByText(/Diesen Monat übersetzt: 2.500 von 100.000 Zeichen/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Übersetzen für die Firma einschalten"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.setTranslation).toHaveBeenCalledWith(true);
  });
});
