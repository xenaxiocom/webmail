import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Step F1.1: the Flows section of an employee — create a flow from a template
// with its own name and language, then give it people of the company.
vi.mock("next-intl", () => ({ useLocale: () => "de" }));
const flows = vi.hoisted(() => ({
  status: vi.fn(),
  overview: vi.fn(),
  install: vi.fn(),
  flow: vi.fn(),
  addPerson: vi.fn(),
  runs: vi.fn(),
  setConnection: vi.fn(),
  removeConnection: vi.fn(),
  tasks: vi.fn(async () => ({ tasks: [] as FlowTask[], count: 0 })),
  answerTask: vi.fn(),
  run: vi.fn(),
  fileUrl: vi.fn((runId: string, n: number) => `/api/flows/runs/${runId}/files/${n}`),
  sendAs: vi.fn(async () => ({ on: false, expiresAt: null })),
  setSendAs: vi.fn(async (on: boolean) => ({ on, expiresAt: on ? "2027-01-28T00:00:00Z" : null })),
  // Stage E4.
  create: vi.fn(),
  versions: vi.fn(async () => ({ versions: [] as FlowVersion[] })),
  activate: vi.fn(),
  discardDraft: vi.fn(),
  duplicate: vi.fn(),
  startRun: vi.fn(),
  templateFileUrl: vi.fn((id: string, version?: number) => `/api/flows/${id}/file${version ? `?version=${version}` : ""}`),
  draft: vi.fn(),
  saveDraft: vi.fn(),
  // Step 159.
  connectors: vi.fn(async () => ({ connectors: [] })),
  connector: vi.fn(),
}));
// Stage E4, part B: the editor's graph is tested on its own (flow-editor.test.tsx).
vi.mock("@/components/xenaxio/flows/editor/flow-graph", () => ({ FlowGraph: () => null, Palette: () => null }));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: { flows, toolPermissions: vi.fn(async () => ({ tools: [], groups: [], externalConfirm: "app" })) },
}));

import { type FlowDetail, type FlowsOverview, type FlowTask, type FlowVersion, XenaxioApiError } from "@/lib/xenaxio/api";
import { FlowsSection } from "../flows/flows-app";

// The editor puts ?flow=…&tab=editor in the address; each test starts without it.
beforeEach(() => window.history.replaceState(null, "", "/"));

const overview = (patch: Partial<FlowsOverview> = {}): FlowsOverview => ({
  enabled: true,
  admin: false,
  templates: [
    {
      flow: "procurement",
      version: 1,
      title: { de: "Einkauf", en: "Procurement" },
      description: { de: "Anfrage per Telegram, Brief an Lieferanten", en: "Request in Telegram" },
      params: {},
      directories: {},
    },
  ],
  installations: [],
  employees: [
    { id: "u1", name: "Olena", email: "olena@bau.ua" },
    { id: "u2", name: "Ivan", email: "ivan@bau.ua" },
  ],
  mailboxes: [{ id: "m1", email: "zakupky@bau.ua" }],
  ...patch,
});

const detail = (patch: Partial<FlowDetail> = {}): FlowDetail => ({
  id: "f1",
  flow: "procurement",
  version: 1,
  title: "Einkauf Sihiv",
  templateTitle: { de: "Einkauf" },
  params: {},
  paramDefs: {
    supplier_mailbox: { type: "mailbox", required: true, label: { de: "Postfach für Lieferanten" } },
    buyer: { type: "person", required: true, label: { de: "Einkäufer" } },
  },
  directories: {},
  language: "uk",
  status: "paused",
  sendsPerHour: 200,
  botName: null,
  hasBot: false,
  createdAt: "2026-10-30T10:00:00Z",
  owners: [{ id: "u1", name: "Olena", email: "olena@bau.ua" }],
  people: [],
  connections: [],
  origin: { kind: "template", flow: "procurement", version: 1 },
  draft: null,
  start: { kind: "message", fields: [] },
  ...patch,
});

describe("Flows section (step F1.1)", () => {
  it("creates a flow with its own name and language and adds people of the company", async () => {
    flows.overview.mockResolvedValueOnce(overview());
    render(<FlowsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Neuer Flow" }));
    fireEvent.change(screen.getByLabelText("Name des Flows"), { target: { value: "Einkauf Sihiv" } });
    fireEvent.change(screen.getByLabelText("Sprache der Texte"), { target: { value: "uk" } });
    flows.install.mockResolvedValueOnce(detail());
    flows.overview.mockResolvedValue(overview({ installations: [detail()] }));
    flows.flow.mockResolvedValue(detail());
    flows.runs.mockResolvedValue({ runs: [] });
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await waitFor(() => expect(flows.install).toHaveBeenCalledWith("procurement", "uk", "Einkauf Sihiv"));
    expect(await screen.findByText(/Angelegt: Einkauf Sihiv/)).toBeTruthy();

    // The new flow is open: its people, its owners; the mailbox list holds only what Olena may send from.
    expect(await screen.findByText("Besitzer")).toBeTruthy();
    expect(screen.getByText("Zuerst Personen zu diesem Flow hinzufügen.")).toBeTruthy();
    const mailbox = screen.getByLabelText("Postfach für Lieferanten *") as HTMLSelectElement;
    expect([...mailbox.options].map((o) => o.textContent)).toEqual(["— wählen —", "zakupky@bau.ua"]);

    flows.addPerson.mockResolvedValueOnce({ id: "p1", name: "Olena", language: "uk", userId: "u1", linked: false });
    flows.flow.mockResolvedValue(detail({ people: [{ id: "p1", name: "Olena", language: "uk", userId: "u1", linked: false }] }));
    fireEvent.change(screen.getByLabelText("Aus Ihrer Firma"), { target: { value: "u1" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Hinzufügen" })[0]!);
    await waitFor(() => expect(flows.addPerson).toHaveBeenCalledWith("f1", { userId: "u1", language: "uk" }));
    expect(await screen.findByText("Noch nicht verbunden")).toBeTruthy();
  });

  it("lets the employee allow letters in their name and take it back (stage E2)", async () => {
    flows.overview.mockResolvedValueOnce(overview());
    render(<FlowsSection />);
    const box = (await screen.findByLabelText(/Flows dürfen in meinem Namen handeln/)) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(flows.setSendAs).toHaveBeenCalledWith(true));
    expect(await screen.findByText("Flows dürfen jetzt in Ihrem Namen handeln.")).toBeTruthy();
    expect(box.checked).toBe(true);
  });

  it("sets a connection's address and key; the key is sent once and never shown (stage E2, B1)", async () => {
    const conn = { name: "crm", label: { de: "CRM" }, note: null, hosts: ["api.crm.example"], kind: "http" as const, auth: "bearer" as const, baseUrl: null, hasSecret: false };
    flows.overview.mockResolvedValueOnce(overview({ installations: [detail()] }));
    flows.flow.mockResolvedValue(detail({ connections: [conn] }));
    flows.runs.mockResolvedValue({ runs: [] });
    flows.setConnection.mockResolvedValueOnce(detail({ connections: [{ ...conn, baseUrl: "https://api.crm.example", hasSecret: true }] }));
    render(<FlowsSection />);
    fireEvent.click(await screen.findByText("Einkauf Sihiv"));
    expect(await screen.findByText("Verbindungen")).toBeTruthy();
    expect(screen.getByText("Noch nicht eingerichtet")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Adresse"), { target: { value: "https://api.crm.example" } });
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "secret-token" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Speichern" }).at(-1)!);
    await waitFor(() => expect(flows.setConnection).toHaveBeenCalledWith("f1", "crm", { baseUrl: "https://api.crm.example", secret: { token: "secret-token" } }));
    expect(await screen.findByText("Eingerichtet")).toBeTruthy();
    expect((screen.getByLabelText("Token") as HTMLInputElement).value).toBe("");
  });

  it("shows decisions waiting for me and answers them like Telegram buttons (stage E2, part C)", async () => {
    const task = (patch: Partial<FlowTask> = {}): FlowTask => ({
      key: "k1",
      flowId: "f9",
      flowTitle: "Einkauf Lviv",
      runId: "r1",
      runNumber: "1-1",
      kind: "decide",
      title: "Entscheidung nötig",
      text: "Rechnung 1187",
      show: { total: 8400 },
      options: [
        { id: "approve", label: "Freigeben", comment: false },
        { id: "question", label: "Rückfrage", comment: true },
      ],
      askedAt: "2026-10-30T10:00:00Z",
      ...patch,
    });
    flows.overview.mockResolvedValueOnce(overview({ working: [{ id: "f9", flow: "procurement", title: "Einkauf Lviv", status: "active" }] }));
    flows.tasks.mockResolvedValueOnce({ tasks: [task(), task({ key: "k2", runNumber: "2-1" })], count: 2 });
    render(<FlowsSection />);
    expect(await screen.findByText("Wartet auf mich (2)")).toBeTruthy();
    expect(screen.getByText("Flows, in denen ich mitarbeite")).toBeTruthy();
    expect(screen.getAllByText("8400")).toHaveLength(2);

    // A question back needs a comment first.
    fireEvent.click(screen.getAllByRole("button", { name: "Rückfrage" })[0]!);
    const send = screen.getByRole("button", { name: "Senden" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Ihr Kommentar"), { target: { value: "Warum teurer?" } });
    flows.answerTask.mockResolvedValueOnce({ ok: true });
    flows.tasks.mockResolvedValueOnce({ tasks: [task({ key: "k2", runNumber: "2-1" })], count: 1 });
    fireEvent.click(send);
    await waitFor(() => expect(flows.answerTask).toHaveBeenCalledWith("k1", "question", "Warum teurer?"));
    expect(await screen.findByText("Beantwortet: Nr. 1-1.")).toBeTruthy();
    expect(await screen.findByText("Wartet auf mich (1)")).toBeTruthy();

    // Someone else answered first: "already decided".
    flows.answerTask.mockRejectedValueOnce(new XenaxioApiError(409, "flow_task_closed"));
    flows.tasks.mockResolvedValueOnce({ tasks: [], count: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Freigeben" }));
    await waitFor(() => expect(flows.answerTask).toHaveBeenCalledWith("k2", "approve", undefined));
    expect(await screen.findByText(/Schon entschieden/)).toBeTruthy();
    expect(await screen.findByText("Nichts wartet auf Ihre Entscheidung.")).toBeTruthy();
  });

  it("starts an empty flow, switches its draft on and starts a case with the form (stage E4)", async () => {
    flows.overview.mockResolvedValueOnce(overview());
    render(<FlowsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Neuer Flow" }));
    fireEvent.click(screen.getByLabelText(/^Leer/));
    fireEvent.change(screen.getByLabelText("Name des Flows"), { target: { value: "Anschaffung" } });
    const empty = detail({ id: "f2", flow: "anschaffung", title: "Anschaffung", version: 0, status: "paused", origin: { kind: "empty" }, draft: { version: 1, updatedAt: "2026-12-18T10:00:00Z", errors: 0 }, start: null, paramDefs: {} });
    flows.create.mockResolvedValueOnce(empty);
    flows.overview.mockResolvedValue(overview({ installations: [empty] }));
    flows.flow.mockResolvedValue(empty);
    flows.runs.mockResolvedValue({ runs: [] });
    flows.versions.mockResolvedValue({ versions: [{ version: 1, state: "draft", createdBy: "Olena", createdAt: "2026-12-18T10:00:00Z", updatedAt: "2026-12-18T10:00:00Z", activatedAt: null }] });
    const tpl = { flow: "anschaffung", version: 1, title: "Anschaffung", trigger: { manual: { fields: [] } }, card: {}, start: "done", steps: { done: { end: "done" } } };
    flows.draft.mockResolvedValue({ active: null, draft: { version: 1, template: tpl, updatedAt: "2026-12-18T10:00:00Z", problems: [] } });
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await waitFor(() => expect(flows.create).toHaveBeenCalledWith({ from: "empty", language: "de", title: "Anschaffung" }));
    // A new empty flow opens in the editor, with the link the tools give.
    expect(await screen.findByRole("tab", { name: "Ablauf" })).toBeTruthy();
    expect(window.location.search).toBe("?flow=f2&tab=editor");
    fireEvent.click(screen.getByRole("button", { name: "Zurück zur Liste" }));
    expect(await screen.findByText(/Dieser Flow ist ein Entwurf/)).toBeTruthy();
    expect(window.location.search).toBe("?flow=f2");
    expect(await screen.findByText("Version 1")).toBeTruthy();

    // Switching the draft on: the flow then starts with a form.
    const on = { ...empty, version: 1, status: "active" as const, draft: null, start: { kind: "manual" as const, fields: [{ name: "item", type: "string" }, { name: "price", type: "number" }, { name: "kind", type: ["small", "big"] }] } };
    flows.activate.mockResolvedValueOnce({ ...on, needs: { params: [], connections: [], telegram: false } });
    flows.flow.mockResolvedValue(on);
    flows.versions.mockResolvedValue({ versions: [{ version: 1, state: "active", createdBy: "Olena", createdAt: "2026-12-18T10:00:00Z", updatedAt: "2026-12-18T10:00:00Z", activatedAt: "2026-12-18T10:05:00Z" }] });
    fireEvent.click(screen.getByRole("button", { name: "Aktivieren" }));
    await waitFor(() => expect(flows.activate).toHaveBeenCalledWith("f2", 1));
    expect(await screen.findByText("Version 1 ist aktiv.")).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "Neuer Vorgang" }));
    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "Laptop" } });
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "1200.50" } });
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "big" } });
    flows.startRun.mockResolvedValueOnce({ id: "r1", number: "1", status: "done" });
    fireEvent.click(screen.getByRole("button", { name: "Vorgang starten" }));
    await waitFor(() => expect(flows.startRun).toHaveBeenCalledWith("f2", { card: { item: "Laptop", price: 1200.5, kind: "big" } }));
    expect(await screen.findByText("Vorgang №1 gestartet.")).toBeTruthy();
  });

  it("creates a flow from a pasted file and refuses what is not a JSON object (stage E4)", async () => {
    flows.overview.mockResolvedValueOnce(overview());
    render(<FlowsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Neuer Flow" }));
    fireEvent.click(screen.getByLabelText(/^Datei einfügen/));
    fireEvent.change(screen.getByLabelText("oder JSON hier einfügen"), { target: { value: "[1, 2]" } });
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(await screen.findByText("Das ist kein gültiges JSON-Objekt.")).toBeTruthy();
    expect(flows.create).not.toHaveBeenCalledWith(expect.objectContaining({ from: "file" }));
    const file = { flow: "trip", version: 1, start: "done", steps: { done: { end: "done" } } };
    fireEvent.change(screen.getByLabelText("oder JSON hier einfügen"), { target: { value: JSON.stringify(file) } });
    flows.create.mockResolvedValueOnce(detail({ id: "f3", title: "Trip", version: 0, draft: { version: 1, updatedAt: "2026-12-18T10:00:00Z", errors: 0 }, start: null }));
    flows.overview.mockResolvedValue(overview());
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await waitFor(() => expect(flows.create).toHaveBeenCalledWith({ from: "file", language: "de", title: undefined, template: file }));
  });

  it("writes a flow from a description and opens it in the editor with what the AI wrote (stage E4, part D)", async () => {
    flows.overview.mockResolvedValueOnce(overview());
    render(<FlowsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Neuer Flow" }));
    fireEvent.click(screen.getByLabelText(/^Mit KI beschreiben/));
    expect(screen.getByRole("button", { name: "Anlegen" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Was soll der Flow tun?"), { target: { value: "Urlaub: die Teamleitung entscheidet" } });
    const tpl = { flow: "urlaub", version: 1, start: "done", steps: { done: { end: "done" } } };
    flows.create.mockResolvedValueOnce({
      ...detail({ id: "f4", title: "Urlaubsantrag", version: 0, draft: { version: 1, updatedAt: "2026-12-18T10:00:00Z", errors: 0 }, start: null }),
      written: { ok: true, attempts: 1, summary: "Urlaubsantrag mit Entscheidung.", errors: [], changes: [{ change: "added", part: "step", name: "done" }] },
    });
    flows.flow.mockResolvedValue(detail({ id: "f4", title: "Urlaubsantrag", version: 0, start: null }));
    flows.draft.mockResolvedValue({ active: null, draft: { version: 1, template: tpl, updatedAt: "2026-12-18T10:00:00Z", problems: [] } });
    flows.overview.mockResolvedValue(overview());
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    await waitFor(() => expect(flows.create).toHaveBeenCalledWith({ from: "ai", language: "de", title: undefined, description: "Urlaub: die Teamleitung entscheidet" }));
    expect(await screen.findByTestId("flow-editor")).toBeTruthy();
    const written = await screen.findByTestId("flow-written");
    expect(written.textContent).toContain("Urlaubsantrag mit Entscheidung.");
    expect(written.textContent).toContain("Schritt „done“ hinzugefügt");
  });

  it("says when the company has no flows", async () => {
    flows.overview.mockRejectedValueOnce(new XenaxioApiError(403, "flows_disabled"));
    render(<FlowsSection />);
    expect(await screen.findByText(/noch nicht freigeschaltet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Neuer Flow" })).toBeNull();
  });
});

describe("Connectors tab of the section (step 159)", () => {
  it("switches to Connectors, keeps the tab with the person's settings and opens it from the tools' link", async () => {
    const { useSettingsStore } = await import("@/stores/settings-store");
    useSettingsStore.setState({ xenaxioViews: {} });
    flows.overview.mockResolvedValue(overview());
    flows.connectors.mockResolvedValue({ connectors: [] });
    const { unmount } = render(<FlowsSection />);
    fireEvent.click(await screen.findByRole("tab", { name: "Konnektoren" }));
    expect(await screen.findByRole("heading", { name: "Konnektoren Ihrer Firma" })).toBeTruthy();
    expect(useSettingsStore.getState().xenaxioViews?.["flows.section"]).toEqual({ tab: "connectors" });
    expect(window.location.search).toBe("?tab=connectors");
    expect(screen.queryByRole("button", { name: "Neuer Flow" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Flows" }));
    expect(useSettingsStore.getState().xenaxioViews?.["flows.section"]).toEqual({ tab: "flows" });
    unmount();

    window.history.replaceState(null, "", "/flows/?tab=connectors");
    render(<FlowsSection />);
    expect(await screen.findByRole("tab", { name: "Konnektoren", selected: true })).toBeTruthy();
  });

  it("tells the owner the OAuth2 sign-in worked and takes the mark out of the address", async () => {
    window.history.replaceState(null, "", "/flows/?flow=f1&signed_in=1");
    flows.overview.mockResolvedValue(overview({ installations: [detail()] }));
    flows.flow.mockResolvedValue(detail());
    flows.runs.mockResolvedValue({ runs: [] });
    render(<FlowsSection />);
    expect(await screen.findByText(/Angemeldet\. Der Flow ruft den Dienst/)).toBeTruthy();
    expect(window.location.search).toBe("?flow=f1");
  });
});
