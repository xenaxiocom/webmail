import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "de" }));
const portal = vi.hoisted(() => ({ current: { kind: "tenant", name: "Acme", logoUrl: null, background: null as string | null } }));
vi.mock("@/lib/xenaxio/portal", async (orig) => ({ ...(await orig<typeof import("@/lib/xenaxio/portal")>()), usePortal: () => portal.current }));

const api = vi.hoisted(() => ({
  type: vi.fn(),
  slots: vi.fn(),
  book: vi.fn(),
  request: vi.fn(),
  page: vi.fn(),
  manage: vi.fn(),
  manageSlots: vi.fn(),
  reschedule: vi.fn(),
  cancelByGuest: vi.fn(),
  avatarUrl: (u: string) => `/api/public/book/${u}/avatar`,
}));
vi.mock("@/lib/xenaxio/booking", async (orig) => ({ ...(await orig<typeof import("@/lib/xenaxio/booking")>()), booking: api }));

import { XenaxioApiError } from "@/lib/xenaxio/api";
import { addDays, embedUrl, localDate, parseEmbed, zonedToUtc } from "@/lib/xenaxio/booking";
import { guestOfMessage } from "@/lib/xenaxio/booking-embed";
import { accentStyle, BookingPage, parseBookingRoute } from "../booking-page";
import { embedCode, slugify } from "../booking-settings";

const TOKEN = "a".repeat(43);
const type = {
  slug: "demo",
  title: "Demo",
  description: "Wir zeigen Xenaxio.",
  color: null,
  durationMinutes: 30,
  locationKind: "video" as const,
  location: "",
  askPhone: "off" as const,
  askMessage: "optional" as const,
  askCompany: "off" as const,
  allowRequests: true,
  hasHours: true,
  horizonDays: 60,
  minNoticeMinutes: 60,
};
const person = { slug: "eugen", name: "Eugen Schmidt", hasAvatar: false, timeZone: "Europe/Berlin" };
const hhmm = (d: Date) => new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" }).format(d);

function at(path: string, hash = "") {
  window.history.replaceState(null, "", `${path}${hash}`);
}

describe("step 56: booking helpers", () => {
  it("reads the address of the page", () => {
    expect(parseBookingRoute("/book/eugen/demo", "")).toEqual({ kind: "type", user: "eugen", type: "demo" });
    expect(parseBookingRoute("/book/eugen/", "")).toEqual({ kind: "person", user: "eugen" });
    expect(parseBookingRoute("/book/manage/", `#${TOKEN}`)).toEqual({ kind: "manage", token: TOKEN });
    expect(parseBookingRoute("/book/manage/", "#short")).toEqual({ kind: "none" });
    expect(parseBookingRoute("/book/Eugen/<x>", "")).toEqual({ kind: "none" });
    expect(parseBookingRoute("/en/book/", "")).toEqual({ kind: "none" });
  });

  it("converts wall-clock times of a zone, across the change to winter time", () => {
    expect(zonedToUtc("2026-10-24T09:00", "Europe/Berlin").toISOString()).toBe("2026-10-24T07:00:00.000Z");
    expect(zonedToUtc("2026-10-26T09:00", "Europe/Berlin").toISOString()).toBe("2026-10-26T08:00:00.000Z");
    expect(zonedToUtc("2026-11-02", "Asia/Tokyo").toISOString()).toBe("2026-11-01T15:00:00.000Z");
    expect(localDate(new Date("2026-11-01T23:30:00Z"), "Europe/Berlin")).toBe("2026-11-02");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("makes link parts and the code for a website", () => {
    expect(slugify("Erstgespräch Steuer & Buchhaltung!")).toBe("erstgespraech-steuer-buchhaltung");
    expect(slugify("  Demo  ")).toBe("demo");
    const code = embedCode('https://acme.xenaxio.com/book/eugen/demo"><script>', "Demo", "Termin buchen");
    expect(code.frame).toBe('<iframe src="https://acme.xenaxio.com/book/eugen/demoscript" title="Demo" style="width:100%;min-height:760px;border:0" loading="lazy"></iframe>');
    expect(code.link).not.toContain("<script>");
  });
});

describe("step 56: public booking page", () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) if (typeof fn === "function" && "mockReset" in fn) fn.mockReset();
    Object.defineProperty(navigator, "languages", { value: ["de-DE"], configurable: true });
  });

  it("shows the free times of a day, books one and confirms", async () => {
    at("/book/eugen/demo");
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCHours(9, 0, 0, 0);
    api.type.mockResolvedValue({ person, type, legal: { imprintUrl: null, privacyUrl: "https://acme.de/datenschutz" } });
    api.slots.mockResolvedValue({ slots: [start.toISOString()] });
    api.book.mockResolvedValue({ status: "confirmed", start: start.toISOString(), end: new Date(start.getTime() + 1_800_000).toISOString(), title: "Demo", ics: "BEGIN:VCALENDAR", manageUrl: `https://acme.test/book/manage/#${TOKEN}` });
    render(<BookingPage />);

    expect(await screen.findByRole("heading", { name: "Demo" })).toBeTruthy();
    expect(screen.getByText("Datenschutz").getAttribute("href")).toBe("https://acme.de/datenschutz");
    // Step 58: the tab title as in the link preview, kept when Next puts its own back.
    await waitFor(() => expect(document.title).toBe("Demo – Eugen Schmidt · Acme"));
    const appTitle = document.createElement("title");
    appTitle.textContent = "Webmail";
    document.head.prepend(appTitle);
    await waitFor(() => expect(document.title).toBe("Demo – Eugen Schmidt · Acme"));
    appTitle.remove();
    // The slot may fall into next month for the calendar: open the month that holds it.
    const time = await screen.findByRole("button", { name: hhmm(start) }).catch(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nächste vier Wochen" }));
      return screen.findByRole("button", { name: hhmm(start) });
    });
    fireEvent.click(time);
    // Step 77: no company field when the type does not ask for it.
    expect(screen.queryByLabelText(/^Firma/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^(Vor- und Nachname|First and last name)/), { target: { value: "Max Muster" } });
    fireEvent.change(screen.getByLabelText(/^E-Mail/), { target: { value: "max@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Termin buchen" }));

    expect(await screen.findByText("Termin gebucht")).toBeTruthy();
    expect(api.book).toHaveBeenCalledWith("eugen", "demo", expect.objectContaining({ start: start.toISOString(), name: "Max Muster", email: "max@example.com", locale: "de" }));
    expect(api.book.mock.calls[0]![2]).not.toHaveProperty("company");
    expect(screen.getByText("Eine Bestätigung mit Kalendereinladung ist an max@example.com unterwegs.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Verschieben oder absagen" }).getAttribute("href")).toContain("/book/manage/#");
  });

  it("step 157: a Russian browser gets the page in Russian, emails in English; the switch offers four languages", async () => {
    Object.defineProperty(navigator, "languages", { value: ["ru-RU", "de-DE"], configurable: true });
    at("/book/eugen/demo");
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCHours(9, 0, 0, 0);
    api.type.mockResolvedValue({ person, type, legal: { imprintUrl: null, privacyUrl: null } });
    api.slots.mockResolvedValue({ slots: [start.toISOString()] });
    api.book.mockResolvedValue({ status: "confirmed", start: start.toISOString(), end: new Date(start.getTime() + 1_800_000).toISOString(), title: "Demo", ics: "BEGIN:VCALENDAR", manageUrl: `https://acme.test/book/manage/#${TOKEN}` });
    render(<BookingPage />);

    expect(await screen.findByText("Выберите день и время")).toBeTruthy();
    await waitFor(() => expect(document.documentElement.lang).toBe("ru"));
    const switcher = screen.getByRole("group", { name: "Язык" });
    expect([...switcher.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["DE", "EN", "RU", "UK"]);
    // Times in the page's language.
    const ru = (d: Date) => new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(d);
    const time = await screen.findByRole("button", { name: ru(start) }).catch(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Следующие четыре недели" }));
      return screen.findByRole("button", { name: ru(start) });
    });
    fireEvent.click(time);
    fireEvent.change(screen.getByLabelText(/^Имя и фамилия/), { target: { value: "Иван Петров" } });
    fireEvent.change(screen.getByLabelText(/^Эл. почта/), { target: { value: "ivan@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Записаться" }));
    expect(await screen.findByText("Вы записаны")).toBeTruthy();
    // The platform writes German or English until step 157 part D.
    expect(api.book).toHaveBeenCalledWith("eugen", "demo", expect.objectContaining({ locale: "en" }));

    fireEvent.click(screen.getByRole("button", { name: "UK" }));
    expect(await screen.findByText("Вас записано")).toBeTruthy();
  });

  it("step 77: asks for the company when required and sends it with the page address", async () => {
    at("/book/eugen/demo?utm_source=newsletter&utm_campaign=herbst");
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCHours(11, 0, 0, 0);
    api.type.mockResolvedValue({ person, type: { ...type, askCompany: "required" }, legal: { imprintUrl: null, privacyUrl: null } });
    api.slots.mockResolvedValue({ slots: [start.toISOString()] });
    api.book.mockResolvedValue({ status: "confirmed", start: start.toISOString(), end: new Date(start.getTime() + 1_800_000).toISOString(), title: "Demo", ics: "BEGIN:VCALENDAR", manageUrl: `https://acme.test/book/manage/#${TOKEN}` });
    render(<BookingPage />);
    const time = await screen.findByRole("button", { name: hhmm(start) }).catch(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nächste vier Wochen" }));
      return screen.findByRole("button", { name: hhmm(start) });
    });
    fireEvent.click(time);
    const company = screen.getByLabelText(/^Firma/) as HTMLInputElement;
    expect(company.required).toBe(true);
    expect(company.maxLength).toBe(80);
    fireEvent.change(screen.getByLabelText(/^(Vor- und Nachname|First and last name)/), { target: { value: "Max Muster" } });
    fireEvent.change(screen.getByLabelText(/^E-Mail/), { target: { value: "max@example.com" } });
    fireEvent.change(company, { target: { value: "  Muster GmbH " } });
    fireEvent.click(screen.getByRole("button", { name: "Termin buchen" }));
    expect(await screen.findByText("Termin gebucht")).toBeTruthy();
    expect(api.book).toHaveBeenCalledWith(
      "eugen",
      "demo",
      expect.objectContaining({ company: "Muster GmbH", page: `${window.location.origin}/book/eugen/demo?utm_source=newsletter&utm_campaign=herbst` }),
    );
  });

  it("step 77: an optional company field; the server's company_missing is explained", async () => {
    at("/book/eugen/demo");
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCHours(12, 0, 0, 0);
    api.type.mockResolvedValue({ person, type: { ...type, askCompany: "optional" }, legal: { imprintUrl: null, privacyUrl: null } });
    api.slots.mockResolvedValue({ slots: [start.toISOString()] });
    api.book.mockRejectedValue(new XenaxioApiError(400, "company_missing"));
    render(<BookingPage />);
    const time = await screen.findByRole("button", { name: hhmm(start) }).catch(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nächste vier Wochen" }));
      return screen.findByRole("button", { name: hhmm(start) });
    });
    fireEvent.click(time);
    expect((screen.getByLabelText(/^Firma/) as HTMLInputElement).required).toBe(false);
    fireEvent.change(screen.getByLabelText(/^(Vor- und Nachname|First and last name)/), { target: { value: "Max" } });
    fireEvent.change(screen.getByLabelText(/^E-Mail/), { target: { value: "max@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Termin buchen" }));
    expect(await screen.findByText("Bitte geben Sie Ihre Firma an.")).toBeTruthy();
  });

  it("goes back to the times when the slot was just taken", async () => {
    at("/book/eugen/demo");
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCHours(10, 0, 0, 0);
    api.type.mockResolvedValue({ person, type, legal: { imprintUrl: null, privacyUrl: null } });
    api.slots.mockResolvedValue({ slots: [start.toISOString()] });
    api.book.mockRejectedValue(new XenaxioApiError(409, "slot_taken"));
    render(<BookingPage />);
    const time = await screen.findByRole("button", { name: hhmm(start) }).catch(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nächste vier Wochen" }));
      return screen.findByRole("button", { name: hhmm(start) });
    });
    fireEvent.click(time);
    fireEvent.change(screen.getByLabelText(/^(Vor- und Nachname|First and last name)/), { target: { value: "Max" } });
    fireEvent.change(screen.getByLabelText(/^E-Mail/), { target: { value: "max@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Termin buchen" }));
    expect(await screen.findByText("Diese Zeit wurde gerade vergeben. Bitte wählen Sie eine andere.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tag und Uhrzeit wählen" })).toBeTruthy();
  });

  it("begins with the week of the first free time and skips to it once", async () => {
    at("/book/eugen/demo");
    const start = new Date(Date.now() + 16 * 86_400_000);
    start.setUTCHours(10, 0, 0, 0);
    api.type.mockResolvedValue({ person, type, legal: { imprintUrl: null, privacyUrl: null } });
    api.slots.mockResolvedValue({ slots: [start.toISOString()] });
    render(<BookingPage />);
    expect(await screen.findByRole("button", { name: hhmm(start) })).toBeTruthy();
    expect(api.slots).toHaveBeenCalledTimes(2);
    const days = screen.getAllByRole("button", { name: /^(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag), / });
    expect(days).toHaveLength(28);
    // The free day is in the first row; the others cannot be chosen.
    const free = days.filter((d) => !(d as HTMLButtonElement).disabled);
    expect(free).toHaveLength(1);
    expect(days.indexOf(free[0]!)).toBeLessThan(7);
    expect((screen.getByRole("button", { name: "Vorherige vier Wochen" }) as HTMLButtonElement).disabled).toBe(true);
    // Asking for another time is always offered when the type allows it.
    fireEvent.click(screen.getByRole("button", { name: "Kein passender Termin? Wunschtermin anfragen" }));
    expect(screen.getByRole("heading", { name: "Wunschtermin anfragen" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zurück" }));
    expect(await screen.findByRole("button", { name: hhmm(start) })).toBeTruthy();
  });

  it("no free time at all: says so and can look further ahead", async () => {
    at("/book/eugen/demo");
    api.type.mockResolvedValue({ person, type: { ...type, allowRequests: false }, legal: { imprintUrl: null, privacyUrl: null } });
    api.slots.mockResolvedValue({ slots: [] });
    render(<BookingPage />);
    expect(await screen.findByText("In diesem Zeitraum gibt es keine freien Zeiten.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Wunschtermin/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nächste vier Wochen" }));
    await waitFor(() => expect(api.slots).toHaveBeenCalledTimes(2));
    expect((screen.getByRole("button", { name: "Vorherige vier Wochen" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("without free time: asks for a time", async () => {
    at("/book/eugen/demo");
    api.type.mockResolvedValue({ person, type: { ...type, hasHours: false, askCompany: "optional" }, legal: { imprintUrl: null, privacyUrl: null } });
    api.request.mockResolvedValue({ status: "requested", proposals: ["2026-12-01T09:00:00.000Z"] });
    render(<BookingPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Wunschtermin anfragen" }));
    // A day ahead of today: a proposal in the past is not taken.
    const day = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    fireEvent.change(screen.getByLabelText("Datum, Vorschlag 1"), { target: { value: day } });
    fireEvent.change(screen.getByLabelText("Uhrzeit, Vorschlag 1"), { target: { value: "10:00" } });
    fireEvent.change(screen.getByLabelText(/^(Vor- und Nachname|First and last name)/), { target: { value: "Max" } });
    fireEvent.change(screen.getByLabelText(/^E-Mail/), { target: { value: "max@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Firma/), { target: { value: "Muster GmbH" } });
    fireEvent.click(screen.getByRole("button", { name: "Anfrage senden" }));
    expect(await screen.findByText("Anfrage gesendet")).toBeTruthy();
    expect(api.request).toHaveBeenCalledWith(
      "eugen",
      "demo",
      expect.objectContaining({ proposals: [expect.any(String)], name: "Max", company: "Muster GmbH", page: `${window.location.origin}/book/eugen/demo` }),
    );
  });

  it("the visitor's link: shows the meeting and cancels it", async () => {
    at("/book/manage/", `#${TOKEN}`);
    const view = {
      status: "confirmed" as const,
      title: "Demo",
      start: "2026-12-01T09:00:00.000Z",
      end: "2026-12-01T09:30:00.000Z",
      proposals: [],
      durationMinutes: 30,
      place: { kind: "video" as const, value: "https://meet.example/eugen" },
      person: { slug: "eugen", name: "Eugen Schmidt" },
      typeSlug: "demo",
      canChange: true,
      timeZone: "Europe/Berlin",
      locale: "de" as const,
    };
    api.manage.mockResolvedValue({ booking: view });
    api.cancelByGuest.mockResolvedValue({ booking: { ...view, status: "cancelled", canChange: false } });
    render(<BookingPage />);
    expect(await screen.findByText("Gebucht")).toBeTruthy();
    expect(api.manage).toHaveBeenCalledWith(TOKEN);
    expect(screen.getByText("Videoanruf")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Zum Videoanruf" }).getAttribute("href")).toBe("https://meet.example/eugen");
    fireEvent.click(screen.getByRole("button", { name: "Absagen" }));
    fireEvent.change(screen.getByLabelText(/Grund/), { target: { value: "krank" } });
    fireEvent.click(screen.getByRole("button", { name: "Termin absagen" }));
    await waitFor(() => expect(api.cancelByGuest).toHaveBeenCalledWith(TOKEN, "krank"));
    expect(await screen.findByText("Der Termin ist abgesagt.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Neuen Termin buchen" }).getAttribute("href")).toBe("/book/eugen/demo");
  });

  it("an unknown page says so", async () => {
    at("/book/eugen/nope");
    api.type.mockRejectedValue(new XenaxioApiError(404, "booking_not_found"));
    render(<BookingPage />);
    expect(await screen.findByText("Termin nicht verfügbar")).toBeTruthy();
  });
});

describe("step 56: look of the booking page", () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) if (typeof fn === "function" && "mockReset" in fn) fn.mockReset();
    Object.defineProperty(navigator, "languages", { value: ["de-DE"], configurable: true });
    document.documentElement.className = "";
    portal.current = { kind: "tenant", name: "Acme", logoUrl: null, background: null };
    api.slots.mockResolvedValue({ slots: [] });
  });

  it("reads and builds the embedding parameters", () => {
    expect(parseEmbed("?embed=1&theme=dark&bg=transparent&color=0F766E&details=0")).toEqual({ embed: true, theme: "dark", background: "transparent", color: "#0f766e", details: false, lang: null });
    expect(parseEmbed("?theme=blue&bg=red&color=javascript:x&lang=fr")).toEqual({ embed: false, theme: null, background: null, color: null, details: true, lang: null });
    expect(parseEmbed("?embed=1&lang=de").lang).toBe("de");
    expect(embedUrl("https://a.test/book/eugen/demo", { theme: "light", transparent: true, details: false })).toBe("https://a.test/book/eugen/demo?embed=1&theme=light&bg=transparent&details=0");
    expect(embedUrl("https://a.test/book/eugen/demo", {})).toBe("https://a.test/book/eugen/demo?embed=1");
  });

  it("makes the accent readable or leaves it out", () => {
    expect(accentStyle("#0f766e", false)).toEqual({ "--color-primary": "#0f766e", "--color-primary-foreground": "#ffffff", "--color-ring": "#0f766e" });
    expect(accentStyle("#fde047", false)).toMatchObject({ "--color-primary-foreground": "#111111" });
    // Dark navy on the dark page: unreadable, the company colour stays.
    expect(accentStyle("#0b1020", true)).toBeUndefined();
    expect(accentStyle(null, false)).toBeUndefined();
  });

  it("the company's dark theme, its background and the type's colour", async () => {
    at("/book/eugen/demo");
    portal.current = { ...portal.current, background: "img-aurora" };
    api.type.mockResolvedValue({ person, type: { ...type, color: "#0f766e" }, legal: { imprintUrl: null, privacyUrl: null }, look: { theme: "dark" } });
    const { container } = render(<BookingPage />);
    expect(await screen.findByRole("heading", { name: "Demo" })).toBeTruthy();
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
    const main = container.querySelector("main")!;
    expect(main.style.getPropertyValue("--color-primary")).toBe("#0f766e");
    expect(main.style.background).toContain("aurora");
    // The logo row stays outside a frame.
    expect(screen.getByRole("group", { name: "Sprache" })).toBeTruthy();
  });

  it("embedded: no header, no description column, transparent, the website's colour", async () => {
    at("/book/eugen/demo?embed=1&bg=transparent&details=0&color=dc2626&theme=light");
    api.type.mockResolvedValue({ person, type: { ...type, color: "#0f766e" }, legal: { imprintUrl: null, privacyUrl: "https://acme.de/datenschutz" }, look: { theme: "dark" } });
    const { container } = render(<BookingPage />);
    expect(await screen.findByText("Demo")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Sprache" })).toBeNull();
    expect(screen.queryByText("Wir zeigen Xenaxio.")).toBeNull();
    // The legal links stay.
    expect(screen.getByText("Datenschutz")).toBeTruthy();
    await waitFor(() => expect(document.documentElement.classList.contains("light")).toBe(true));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(container.querySelector("main")!.style.getPropertyValue("--color-primary")).toBe("#dc2626");
    expect(container.querySelector("style")?.textContent).toContain("background:transparent");
    expect(document.documentElement.style.colorScheme).toBe("normal");
  });

  it("?lang= decides the language, not the browser", async () => {
    at("/book/eugen/demo?lang=en");
    api.type.mockResolvedValue({ person, type, legal: { imprintUrl: null, privacyUrl: null } });
    render(<BookingPage />);
    expect(await screen.findByText("Choose a day and time")).toBeTruthy();
    await waitFor(() => expect(document.documentElement.lang).toBe("en"));
  });

  it("takes only the guest out of a website's message", () => {
    expect(guestOfMessage({ xenaxio: "booking", guest: { name: " Anna ", email: "anna@example.com", x: 1 } })).toEqual({ name: "Anna", email: "anna@example.com" });
    for (const other of [null, "x", { guest: { name: "Anna" } }, { xenaxio: "booking" }, { xenaxio: "booking", guest: null }, { xenaxio: "booking", guest: { name: 1 } }]) expect(guestOfMessage(other)).toBeNull();
  });

  it("embedded: says it is ready and fills in the guest the website names, nobody else's", async () => {
    at("/book/eugen/demo?embed=1");
    const website = { postMessage: vi.fn() };
    const parent = vi.spyOn(window, "parent", "get").mockReturnValue(website as unknown as Window);
    try {
      const start = new Date(Date.now() + 2 * 86_400_000);
      start.setUTCHours(9, 0, 0, 0);
      api.type.mockResolvedValue({ person, type, legal: { imprintUrl: null, privacyUrl: null } });
      api.slots.mockResolvedValue({ slots: [start.toISOString()] });
      render(<BookingPage />);
      await waitFor(() => expect(website.postMessage).toHaveBeenCalledWith({ xenaxio: "booking", event: "ready" }, "*"));
      const say = (source: unknown, name: string) => {
        const e = new MessageEvent("message", { data: { xenaxio: "booking", guest: { name, email: "anna@example.com" } } });
        Object.defineProperty(e, "source", { value: source });
        fireEvent(window, e);
      };
      say(website, "Anna Muster");
      say({}, "Mallory");
      const time = await screen.findByRole("button", { name: hhmm(start) }).catch(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Nächste vier Wochen" }));
        return screen.findByRole("button", { name: hhmm(start) });
      });
      fireEvent.click(time);
      expect((screen.getByLabelText(/^Vor- und Nachname/) as HTMLInputElement).value).toBe("Anna Muster");
      expect((screen.getByLabelText(/^E-Mail/) as HTMLInputElement).value).toBe("anna@example.com");
    } finally {
      parent.mockRestore();
    }
  });
});

