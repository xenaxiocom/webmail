import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiKey, EmailApiOverview } from "@/lib/xenaxio/api";

const mocks = vi.hoisted(() => ({
  emailApi: vi.fn(),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn(),
  suppressions: vi.fn(),
  addSuppression: vi.fn(),
  removeSuppression: vi.fn(),
  saved: [] as Record<string, unknown>[],
  stored: {} as Record<string, unknown>,
}));

vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => (key: string) => key }));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: {
    emailApi: mocks.emailApi,
    createApiKey: mocks.createApiKey,
    revokeApiKey: mocks.revokeApiKey,
    suppressions: mocks.suppressions,
    addSuppression: mocks.addSuppression,
    removeSuppression: mocks.removeSuppression,
  },
}));
// The open tab is kept on the platform (rule 10): here, what the page saves is recorded.
vi.mock("@/lib/xenaxio/view-prefs", () => ({
  useViewPrefs: <T,>(_place: string, parse: (raw: Record<string, unknown>) => T) => {
    const [raw, setRaw] = useState<Record<string, unknown>>(mocks.stored);
    return [
      parse(raw),
      (change: Record<string, unknown>) => {
        mocks.saved.push(change);
        setRaw((r) => ({ ...r, ...change }));
      },
    ] as const;
  },
}));

import { EmailApiView } from "../email-api";

const website: ApiKey = {
  id: "k1",
  name: "Website",
  hint: "…abcd",
  sender: { kind: "shared", id: "s1", email: "info@acme.de", name: "Info" },
  canRead: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  expiresAt: null,
  lastUsedAt: null,
};
const overview: EmailApiOverview = {
  keys: [website],
  senders: [
    { kind: "shared", id: "s1", email: "info@acme.de", name: "Info", aliases: ["noreply@acme.de"], allowed: true },
    { kind: "user", id: "u1", email: "lea@acme.de", name: "Lea", aliases: [], allowed: false },
  ],
  usage: { today: 12, dailyLimit: 1000 },
};

describe("EmailApiView (step 154)", () => {
  beforeEach(() => {
    mocks.saved.length = 0;
    mocks.stored = {};
    mocks.emailApi.mockReset().mockResolvedValue(overview);
    mocks.createApiKey.mockReset();
    mocks.revokeApiKey.mockReset().mockResolvedValue(undefined);
    mocks.suppressions.mockReset().mockResolvedValue({ entries: [{ address: "gone@example.com", reason: "no_mailbox", reply: "550 5.1.1 User unknown", createdAt: "2026-12-02T09:00:00.000Z" }], next: null });
    mocks.addSuppression.mockReset().mockResolvedValue({});
    mocks.removeSuppression.mockReset().mockResolvedValue(undefined);
  });

  it("lists the keys and today's usage; an employee without consent cannot be picked", async () => {
    render(<EmailApiView />);
    expect(await screen.findByText("Website")).toBeTruthy();
    expect(screen.getByText("xen_api_…abcd")).toBeTruthy();
    expect(screen.getByTestId("email-api-usage").textContent).toBe("Heute 12 von 1000 E-Mails über die API.");
    expect(screen.getByText("Nur senden")).toBeTruthy();
    const lea = screen.getByText(/lea@acme\.de \(Lea\) – hat das Senden/) as HTMLOptionElement;
    expect(lea.disabled).toBe(true);
    expect(screen.getByText(/info@acme\.de \(gemeinsames Postfach\) \(\+noreply@acme\.de\)/)).toBeTruthy();
  });

  it("creates a key and shows it once", async () => {
    mocks.createApiKey.mockResolvedValue({ key: "xen_api_SECRETSECRETSECRET", info: { ...website, id: "k2", name: "Shop", canRead: true } });
    render(<EmailApiView />);
    await screen.findByText("Website");
    fireEvent.change(screen.getByPlaceholderText("z. B. Website"), { target: { value: " Shop " } });
    fireEvent.change(screen.getByLabelText("Sendet aus"), { target: { value: "shared:s1" } });
    fireEvent.change(screen.getByLabelText("Gültig"), { target: { value: "90" } });
    fireEvent.click(screen.getByLabelText("Darf auch Status und Sperrliste lesen"));
    fireEvent.click(screen.getByText("Schlüssel erstellen"));
    await waitFor(() => expect(mocks.createApiKey).toHaveBeenCalledWith({ name: "Shop", sharedMailboxId: "s1", canRead: true, days: 90 }));
    expect((await screen.findByTestId("email-api-new-key")).textContent).toContain("xen_api_SECRETSECRETSECRET");
    expect(screen.getByText(/nur einmal angezeigt/)).toBeTruthy();
    fireEvent.click(screen.getByText("Fertig"));
    expect(screen.queryByText(/SECRETSECRET/)).toBeNull();
  });

  it("revokes a key after a confirmation", async () => {
    render(<EmailApiView />);
    await screen.findByText("Website");
    fireEvent.click(screen.getAllByText("Widerrufen")[0]!);
    expect(screen.getByText(/Schlüssel „Website“ widerrufen\?/)).toBeTruthy();
    fireEvent.click(screen.getAllByText("Widerrufen").at(-1)!);
    await waitFor(() => expect(mocks.revokeApiKey).toHaveBeenCalledWith("k1"));
  });

  it("keeps the open tab on the platform; the suppression list: reason, add, remove", async () => {
    render(<EmailApiView />);
    await screen.findByText("Website");
    fireEvent.click(screen.getByRole("tab", { name: "Sperrliste" }));
    expect(mocks.saved).toEqual([{ tab: "suppressions" }]);
    expect(await screen.findByText("gone@example.com")).toBeTruthy();
    expect(screen.getByText("Postfach gibt es nicht")).toBeTruthy();
    expect(screen.getByText("550 5.1.1 User unknown")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("name@example.com"), { target: { value: "spam@example.com" } });
    fireEvent.click(screen.getByText("Eintragen"));
    await waitFor(() => expect(mocks.addSuppression).toHaveBeenCalledWith("spam@example.com"));
    fireEvent.click(screen.getAllByText("Von der Liste nehmen")[0]!);
    expect(screen.getByText("Wieder an gone@example.com senden?")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Von der Liste nehmen").at(-1)!);
    await waitFor(() => expect(mocks.removeSuppression).toHaveBeenCalledWith("gone@example.com"));
    expect(screen.getByText("Als CSV herunterladen").getAttribute("href")).toContain("/api/admin/email-api/suppressions.csv");
  });

  it("shows the SMTP settings when the platform offers them (step 155)", async () => {
    mocks.emailApi.mockResolvedValue({ ...overview, smtp: { host: "mail.xenaxio.com", portTls: 2465, portStarttls: 2587, login: "api" } });
    mocks.createApiKey.mockResolvedValue({ key: "xen_api_SECRET", info: website });
    render(<EmailApiView />);
    const box = await screen.findByTestId("email-api-smtp");
    expect(box.textContent).toContain("mail.xenaxio.com");
    expect(box.textContent).toContain("Port (SSL/TLS)2465");
    expect(box.textContent).toContain("Port (STARTTLS)2587");
    expect(box.textContent).toContain("Benutzernameapi");
    expect(box.textContent).toContain("PasswortIhr API-Schlüssel");
    fireEvent.change(screen.getByPlaceholderText("z. B. Website"), { target: { value: "WP" } });
    fireEvent.change(screen.getByLabelText("Sendet aus"), { target: { value: "shared:s1" } });
    fireEvent.click(screen.getByText("Schlüssel erstellen"));
    expect((await screen.findByTestId("email-api-new-key")).textContent).toContain("Für SMTP: Benutzername „api“, dieser Schlüssel als Passwort.");
  });

  it("without SMTP on the platform there is no SMTP block", async () => {
    render(<EmailApiView />);
    await screen.findByText("Website");
    expect(screen.queryByTestId("email-api-smtp")).toBeNull();
  });

  it("opens on the tab saved before", async () => {
    mocks.stored = { tab: "suppressions" };
    render(<EmailApiView />);
    expect(await screen.findByText("gone@example.com")).toBeTruthy();
    expect(mocks.emailApi).not.toHaveBeenCalled();
  });
});
