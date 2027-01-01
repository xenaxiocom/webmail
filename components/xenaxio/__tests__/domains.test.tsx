import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DnsRecord, DnsReport, DnsState, DomainInfo } from "@/lib/xenaxio/api";
import { useSettingsStore } from "@/stores/settings-store";

// Platform step 167, part D: a domain that works is one line, a new one is three steps.
const api = vi.hoisted(() => ({ domains: vi.fn(), domain: vi.fn(), addDomain: vi.fn(), deleteDomain: vi.fn(), checkDomain: vi.fn() }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/components/xenaxio/catch-all", () => ({ CatchAllSettings: () => <div>catch-all</div> }));
vi.mock("@/lib/xenaxio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/xenaxio/api")>();
  return { ...real, xenaxio: { ...real.xenaxio, ...api } };
});

const { domainHealth, DomainsView, parseDomainsView } = await import("../domains");

const records = (domain: string): DnsRecord[] => [
  { purpose: "mx", type: "MX", name: domain, value: "mail.example.net", priority: 10 },
  { purpose: "spf", type: "TXT", name: domain, value: "v=spf1 mx -all" },
  { purpose: "dkim", type: "TXT", name: `x._domainkey.${domain}`, value: "v=DKIM1; p=abc" },
  { purpose: "autodiscover", type: "CNAME", name: `autodiscover.${domain}`, value: "mail.example.net" },
];
const report = (domain: string, states: Partial<Record<DnsRecord["purpose"], DnsState>> = {}, mailReady = true): DnsReport => ({
  checkedAt: "2026-12-30T10:00:00Z", mailReady, records: records(domain).map(({ value, ...r }) => ({ ...r, expected: value, state: states[r.purpose] ?? "ok", found: [] })),
});
const works = { id: "d1", name: "acme.de", status: "active" as const, primary: true, mailboxes: 4 };
const waits = { id: "d2", name: "shop.de", status: "pending" as const, primary: false, mailboxes: 0 };
let infos: Record<string, DomainInfo>;

beforeEach(() => {
  vi.clearAllMocks();
  useSettingsStore.setState({ xenaxioViews: {} });
  infos = {
    d1: { domain: works, records: records("acme.de"), lastCheck: report("acme.de"), context: null },
    d2: { domain: waits, records: records("shop.de"), lastCheck: null, context: { nameservers: ["ns1.ionos.de"], provider: "IONOS", currentMx: ["mx.old.de"], otherMail: true } },
  };
  api.domains.mockResolvedValue({ domains: [works, waits], limits: { maxDomains: 5 } });
  api.domain.mockImplementation(async (id: string) => infos[id]);
});
const card = async (name: string) => within(await screen.findByRole("region", { name }));

describe("step 167 D: domains", () => {
  it("a domain that works is one line, its entries come on demand and stay open", async () => {
    render(<DomainsView />);
    const c = await card("acme.de");
    expect(await c.findByText("Email works. Nothing to do.")).toBeTruthy();
    expect(c.queryByText(/Receives your mail/)).toBeNull();
    fireEvent.click(c.getByRole("button", { name: "Show details" }));
    expect(c.getByText(/Receives your mail/)).toBeTruthy();
    expect(c.queryByText("mail.example.net")).toBeNull();
    fireEvent.click(c.getByRole("button", { name: "Show names and values" }));
    expect(c.getAllByText("mail.example.net").length).toBeGreaterThan(0);
    // The main domain cannot be removed.
    expect(c.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(useSettingsStore.getState().xenaxioViews?.["workspace.domains"]).toEqual({ open: { "d1-active": true } });
  });

  it("says when a connected domain needs a look", async () => {
    expect(domainHealth(null)).toEqual({ kind: "ok" });
    expect(domainHealth(report("a.de", { autodiscover: "missing", dkim: "error" }))).toEqual({ kind: "ok" });
    expect(domainHealth(report("a.de", { dkim: "missing" }))).toEqual({ kind: "look", count: 1 });
    expect(domainHealth(report("a.de", { mx: "mismatch" }, false))).toEqual({ kind: "broken" });
    infos.d1.lastCheck = report("acme.de", { dkim: "missing" });
    render(<DomainsView />);
    const c = await card("acme.de");
    expect(await c.findByText(/1 DNS entry needs a look/)).toBeTruthy();
    // The entry that is missing shows its value at once.
    fireEvent.click(c.getByRole("button", { name: "Show details" }));
    expect(c.getByText("v=DKIM1; p=abc")).toBeTruthy();
  });

  it("a new domain shows three steps, where to go and that mail lives elsewhere today", async () => {
    render(<DomainsView />);
    const c = await card("shop.de");
    expect((await c.findAllByRole("heading", { level: 3 })).slice(0, 3).map((h) => h.textContent)).toEqual(["1. Sign in at IONOS", "2. Add these entries", "3. Wait for our email"]);
    expect(c.getByRole("alert").textContent).toContain("mx.old.de");
    expect(c.getByText("v=spf1 mx -all")).toBeTruthy();
  });

  it("turns into the one line once the check finds everything", async () => {
    render(<DomainsView />);
    const c = await card("shop.de");
    const active = { ...waits, status: "active" as const };
    api.checkDomain.mockResolvedValue({ domain: active, report: report("shop.de") });
    api.domains.mockResolvedValue({ domains: [works, active], limits: { maxDomains: 5 } });
    infos.d2 = { ...infos.d2, domain: active, lastCheck: report("shop.de"), context: null };
    fireEvent.click(await c.findByRole("button", { name: "Check DNS" }));
    await waitFor(() => expect(screen.getAllByText("Email works. Nothing to do.")).toHaveLength(2));
    expect(screen.queryByText("3. Wait for our email")).toBeNull();
  });

  it("adds a domain and asks before removing one", async () => {
    api.addDomain.mockResolvedValue({ id: "d3", name: "new.de", status: "pending" });
    render(<DomainsView />);
    fireEvent.click(await screen.findByRole("button", { name: "Add domain" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New domain" }), { target: { value: " New.de " } });
    fireEvent.click(screen.getByRole("button", { name: "Add domain" }));
    await waitFor(() => expect(api.addDomain).toHaveBeenCalledWith("new.de"));
    fireEvent.click(await (await card("shop.de")).findByRole("button", { name: "Remove" }));
    expect(api.deleteDomain).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.deleteDomain).toHaveBeenCalledWith("d2"));
  });

  it("offers no more domains than the plan has, and drops an unknown stored view", async () => {
    api.domains.mockResolvedValue({ domains: [works, waits], limits: { maxDomains: 2 } });
    render(<DomainsView />);
    expect(await screen.findByText(/all 2 domains/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add domain" })).toBeNull();
    expect(parseDomainsView({ open: { a: true, b: "x" } })).toEqual({ open: { a: true } });
    expect(parseDomainsView({ open: [1] })).toEqual({ open: {} });
  });
});
