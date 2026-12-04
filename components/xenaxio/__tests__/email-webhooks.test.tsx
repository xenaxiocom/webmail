import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailWebhook, WebhookDelivery } from "@/lib/xenaxio/api";

const mocks = vi.hoisted(() => ({
  webhooks: vi.fn(),
  createWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  removeWebhook: vi.fn(),
  testWebhook: vi.fn(),
  webhookDeliveries: vi.fn(),
  retryWebhookDelivery: vi.fn(),
}));

vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => (key: string) => key }));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: mocks,
}));

import { Webhooks } from "../email-webhooks";

const hook: EmailWebhook = {
  id: "w1",
  url: "https://crm.example.com/hooks",
  events: ["email.delivered", "email.bounced"],
  allMail: false,
  secretHint: "…AbCd",
  createdAt: "2026-12-04T10:00:00.000Z",
  failingSince: null,
  disabledAt: null,
  disabledReason: null,
  recent: { delivered: 7, failed: 1, pending: 0 },
};
const failed: WebhookDelivery = {
  id: "d1",
  type: "email.delivered",
  status: "failed",
  attempts: 7,
  createdAt: "2026-12-04T10:00:00.000Z",
  lastAt: "2026-12-05T10:00:00.000Z",
  nextAt: null,
  lastStatus: 503,
  lastError: "HTTP 503",
  body: { type: "email.delivered", data: { recipient: "kunde@example.com" } },
};

describe("Webhooks (step 154, part C)", () => {
  beforeEach(() => {
    for (const m of Object.values(mocks)) m.mockReset();
    mocks.webhooks.mockResolvedValue({ webhooks: [hook] });
    mocks.webhookDeliveries.mockResolvedValue({ entries: [failed], next: null });
  });

  it("lists the addresses with their events and the last 24 hours", async () => {
    render(<Webhooks />);
    const item = await screen.findByTestId("webhook");
    expect(item.textContent).toContain("https://crm.example.com/hooks");
    expect(item.textContent).toContain("Geheimnis …AbCd · letzte 24 Std.: 7 zugestellt, 1 fehlgeschlagen, 0 wartend");
    const delivered = within(item).getByLabelText("email.delivered") as HTMLInputElement;
    expect(delivered.checked).toBe(true);
    expect((within(item).getByLabelText("email.sent") as HTMLInputElement).checked).toBe(false);
  });

  it("adds an address and shows its secret once; https only is checked by the platform", async () => {
    mocks.createWebhook.mockResolvedValue({ secret: "whsec_SECRETSECRET", webhook: { ...hook, id: "w2", url: "https://shop.example.com/x" } });
    render(<Webhooks />);
    await screen.findByTestId("webhook");
    fireEvent.change(screen.getByPlaceholderText("https://example.com/xenaxio-events"), { target: { value: " https://shop.example.com/x " } });
    const form = screen.getByText("Adresse hinzufügen").closest("form") as HTMLFormElement;
    fireEvent.click(within(form).getByLabelText("email.sent"));
    fireEvent.click(within(form).getByLabelText("Alle ausgehenden E-Mails der Firma (nicht nur Nachrichten über die API)"));
    fireEvent.click(screen.getByText("Adresse hinzufügen"));
    await waitFor(() =>
      expect(mocks.createWebhook).toHaveBeenCalledWith({ url: "https://shop.example.com/x", events: ["email.delivered", "email.bounced", "email.suppressed", "email.sent"], allMail: true }),
    );
    expect((await screen.findByTestId("webhook-secret")).textContent).toContain("whsec_SECRETSECRET");
    fireEvent.click(screen.getByText("Fertig"));
    expect(screen.queryByText(/whsec_SECRET/)).toBeNull();
  });

  it("changes events, switches off and on, shows why it was switched off", async () => {
    mocks.webhooks.mockResolvedValue({ webhooks: [{ ...hook, disabledAt: "2026-12-07T10:00:00.000Z", disabledReason: "failing" }] });
    mocks.updateWebhook.mockImplementation(async (_id: string, c: object) => ({ ...hook, ...c }));
    render(<Webhooks />);
    const item = await screen.findByTestId("webhook");
    expect(item.textContent).toContain("Abgeschaltet: Die Adresse hat drei Tage lang nicht geantwortet.");
    fireEvent.click(within(item).getByText("Einschalten"));
    await waitFor(() => expect(mocks.updateWebhook).toHaveBeenCalledWith("w1", { enabled: true }));
    fireEvent.click(within(screen.getByTestId("webhook")).getByLabelText("email.deferred"));
    await waitFor(() => expect(mocks.updateWebhook).toHaveBeenCalledWith("w1", { events: ["email.delivered", "email.bounced", "email.deferred"] }));
  });

  it("the log: a test event, the content of an attempt, send again", async () => {
    mocks.testWebhook.mockResolvedValue({ ...failed, id: "d2", type: "webhook.test", status: "delivered", attempts: 1, lastStatus: 200, lastError: null });
    mocks.retryWebhookDelivery.mockResolvedValue({ ...failed, status: "delivered", attempts: 1, lastStatus: 204, lastError: null });
    render(<Webhooks />);
    fireEvent.click(within(await screen.findByTestId("webhook")).getByText("Protokoll"));
    const log = await screen.findByTestId("webhook-log");
    expect(await within(log).findByText("fehlgeschlagen")).toBeTruthy();
    expect(log.textContent).toContain("7 Versuche · HTTP 503");
    fireEvent.click(within(log).getByText("Inhalt"));
    expect(log.textContent).toContain("kunde@example.com");
    fireEvent.click(within(log).getByText("Erneut senden"));
    await waitFor(() => expect(mocks.retryWebhookDelivery).toHaveBeenCalledWith("w1", "d1"));
    expect(await within(log).findByText("zugestellt")).toBeTruthy();
    fireEvent.click(within(log).getByText("Testereignis senden"));
    expect(await within(log).findByText("webhook.test")).toBeTruthy();
  });

  it("removes an address after a confirmation", async () => {
    mocks.removeWebhook.mockResolvedValue(undefined);
    render(<Webhooks />);
    fireEvent.click(within(await screen.findByTestId("webhook")).getByText("Entfernen"));
    expect(screen.getByText("https://crm.example.com/hooks entfernen? Ihr Programm erhält dort keine Ereignisse mehr.")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Entfernen").at(-1)!);
    await waitFor(() => expect(mocks.removeWebhook).toHaveBeenCalledWith("w1"));
    expect(screen.queryByTestId("webhook")).toBeNull();
  });
});
