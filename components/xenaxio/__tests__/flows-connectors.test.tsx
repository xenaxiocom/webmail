import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Step 160: the Connectors tab of Flows (a new connector from an OpenAPI
// description, a test call, the admin's switch) and a flow's connection to a
// connector (settings, key, "Check connection", OAuth2 sign-in).
vi.mock("next-intl", () => ({ useLocale: () => "de" }));
const flows = vi.hoisted(() => ({
  connectors: vi.fn(),
  connector: vi.fn(),
  createConnector: vi.fn(),
  importOpenApi: vi.fn(),
  writeConnector: vi.fn(),
  testConnector: vi.fn(),
  setConnectorOff: vi.fn(),
  copyConnector: vi.fn(),
  updateConnector: vi.fn(),
  setConnection: vi.fn(),
  removeConnection: vi.fn(),
  checkConnection: vi.fn(),
  signIn: vi.fn(),
}));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: { flows },
}));

import type { FlowConnection, FlowConnectorDef, FlowConnectorSummary, FlowDetail } from "@/lib/xenaxio/api";
import { ConnectorConnection } from "../flows/connector-connection";
import { ConnectorsTab } from "../flows/connectors";

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  for (const f of Object.values(flows)) f.mockReset();
});

const summary = (patch: Partial<FlowConnectorSummary> = {}): FlowConnectorSummary => ({
  connector: "shop",
  version: "1.0.0",
  title: "Shop",
  description: null,
  icon: null,
  vendor: null,
  categories: [],
  auth: "api_key",
  settings: [{ name: "account", label: "Konto", hint: null, example: "bau" }],
  actions: [
    { id: "list_orders", label: "Bestellungen", kind: "read", description: "" },
    { id: "create_order", label: "Bestellung anlegen", kind: "write", description: "" },
  ],
  source: "company",
  off: false,
  blocked: false,
  createdBy: "Olena",
  updatedAt: "2026-12-18T10:00:00Z",
  ...patch,
});

const shopDef: FlowConnectorDef = {
  connector: "shop",
  version: "1.0.0",
  title: { de: "Shop" },
  base_url: "https://{account}.shop.test/api",
  hosts: ["{account}.shop.test"],
  settings: { account: { label: { de: "Konto" }, example: "bau" } },
  auth: { type: "api_key", in: "header", name: "X-Key" },
  actions: {
    list_orders: { label: { de: "Bestellungen" }, description: "Lists orders", kind: "read", method: "GET", path: "/orders" },
    create_order: {
      label: { de: "Bestellung anlegen" },
      description: "Creates an order",
      kind: "write",
      method: "POST",
      path: "/orders",
      input: { type: "object", properties: { customer: { type: "string" } }, required: ["customer"] },
    },
  },
};

describe("Connectors tab (step 160)", () => {
  it("lists the company's connectors and the library, and lets the admin switch one off", async () => {
    flows.connectors.mockResolvedValue({ connectors: [summary(), summary({ connector: "lexware", title: "Lexware Office", source: "library", createdBy: null })] });
    flows.setConnectorOff.mockResolvedValue({ ok: true });
    render(<ConnectorsTab admin />);
    const company = (await screen.findByRole("heading", { name: "Konnektoren Ihrer Firma" })).closest("section")!;
    expect(within(company).getByText("Shop")).toBeTruthy();
    const library = screen.getByRole("heading", { name: "Bibliothek" }).closest("section")!;
    expect(within(library).getByText("Lexware Office")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Lexware Office für die Flows der Firma eingeschaltet"));
    await waitFor(() => expect(flows.setConnectorOff).toHaveBeenCalledWith("lexware", true));
  });

  it("hides the admin's switch from other employees", async () => {
    flows.connectors.mockResolvedValue({ connectors: [summary({ off: true })] });
    render(<ConnectorsTab admin={false} />);
    expect(await screen.findByText("ausgeschaltet")).toBeTruthy();
    expect(screen.queryByLabelText(/für die Flows der Firma eingeschaltet/)).toBeNull();
  });

  it("makes a connector from an OpenAPI link with the chosen operations", async () => {
    flows.connectors.mockResolvedValue({ connectors: [] });
    const draft = (only?: string[]) => ({
      connector: { connector: "petstore", version: "1.0.0", title: { en: "Petstore" }, actions: Object.fromEntries((only ?? ["list_pets", "add_pet"]).map((id) => [id, {}])) },
      problems: [],
      notes: ["1 operation(s) left out"],
      operations: [
        { id: "list_pets", method: "GET", path: "/pets", summary: "List pets", kind: "read" as const, ...(only && !only.includes("list_pets") ? { skipped: "not chosen" } : {}) },
        { id: "add_pet", method: "POST", path: "/pets", summary: "Add a pet", kind: "write" as const, ...(only && !only.includes("add_pet") ? { skipped: "not chosen" } : {}) },
        { id: "old_pets", method: "GET", path: "/old", summary: "Old", kind: "read" as const, skipped: "deprecated" },
      ],
    });
    flows.importOpenApi.mockImplementation(async (body: { only?: string[] }) => draft(body.only));
    flows.createConnector.mockResolvedValue({ source: "company", definition: { ...shopDef, connector: "petstore", title: { en: "Petstore" } }, versions: [], origin: null, createdBy: "Olena", mayChange: true });
    flows.connector.mockResolvedValue({ source: "company", definition: { ...shopDef, connector: "petstore" }, versions: [{ version: "1.0.0", createdAt: null, createdBy: "Olena" }], origin: null, createdBy: "Olena", mayChange: true });
    render(<ConnectorsTab admin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Neuer Konnektor" }));
    fireEvent.change(screen.getByLabelText("Link zur OpenAPI-Datei"), { target: { value: "https://petstore.test/openapi.json" } });
    fireEvent.click(screen.getByRole("button", { name: "Lesen" }));
    await waitFor(() => expect(flows.importOpenApi).toHaveBeenCalledWith({ url: "https://petstore.test/openapi.json" }));
    expect(await screen.findByText("Aktionen (gewählt: 2)")).toBeTruthy();
    expect(screen.getByText("1 operation(s) left out")).toBeTruthy();
    // A deprecated operation cannot be chosen.
    expect((screen.getByText(/Old · deprecated/).closest("label")!.querySelector("input") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByText(/Add a pet/).closest("label")!.querySelector("input")!);
    await waitFor(() => expect(flows.importOpenApi).toHaveBeenLastCalledWith({ url: "https://petstore.test/openapi.json", only: ["list_pets"], id: "petstore" }));
    fireEvent.click(screen.getByRole("button", { name: "Konnektor speichern" }));
    await waitFor(() => expect(flows.createConnector).toHaveBeenCalled());
    const [definition, origin] = flows.createConnector.mock.calls[0]!;
    expect(Object.keys((definition as { actions: object }).actions)).toEqual(["list_pets"]);
    expect(origin).toEqual({ kind: "openapi", url: "https://petstore.test/openapi.json" });
    expect(await screen.findByText(/Konnektor „Petstore“ angelegt/)).toBeTruthy();
  });

  it("shows the check's problems when a connector file is wrong", async () => {
    flows.connectors.mockResolvedValue({ connectors: [] });
    const { XenaxioApiError } = await import("@/lib/xenaxio/api");
    flows.createConnector.mockRejectedValue(new XenaxioApiError(400, "connector_invalid", { problems: [{ path: "hosts", message: "must list the host", severity: "error" }] }));
    render(<ConnectorsTab admin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Neuer Konnektor" }));
    fireEvent.click(screen.getByLabelText("Datei"));
    fireEvent.change(screen.getByLabelText("oder JSON hier einfügen"), { target: { value: '{"connector":"x"}' } });
    fireEvent.click(screen.getByRole("button", { name: "Konnektor speichern" }));
    expect(await screen.findByText(/must list the host/)).toBeTruthy();
  });

  it("opens a connector from the tools' link and calls a writing action only when asked", async () => {
    window.history.replaceState(null, "", "/flows/?tab=connectors&connector=shop");
    flows.connectors.mockResolvedValue({ connectors: [summary()] });
    flows.connector.mockResolvedValue({ source: "company", definition: shopDef, versions: [{ version: "1.0.0", createdAt: null, createdBy: "Olena" }], origin: null, createdBy: "Olena", mayChange: true });
    flows.testConnector.mockResolvedValue({ ok: true, status: 201, ms: 40, output: { id: 7 }, answer: { id: 7 }, error: null });
    render(<ConnectorsTab admin={false} />);
    expect(await screen.findByRole("heading", { name: "Shop" })).toBeTruthy();
    expect(screen.getAllByText("ändert").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Testaufruf"));
    fireEvent.change(screen.getByLabelText("Aktion"), { target: { value: "create_order" } });
    fireEvent.change(screen.getByLabelText("Konto"), { target: { value: "bau" } });
    fireEvent.change(screen.getByLabelText("Schlüssel"), { target: { value: "k-123" } });
    const call = screen.getByRole("button", { name: "Aufrufen" });
    expect(call).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByLabelText(/wirklich ausführen/));
    fireEvent.click(call);
    await waitFor(() =>
      expect(flows.testConnector).toHaveBeenCalledWith("shop", {
        version: "1.0.0",
        action: "create_order",
        input: { customer: "" },
        settings: { account: "bau" },
        secret: { value: "k-123" },
        write: true,
      }),
    );
    expect(await screen.findByText("Der Dienst hat geantwortet (201, 40 ms).")).toBeTruthy();
  });
});

const flowDetail = { id: "f1", title: "Rechnungen" } as FlowDetail;
const conn = (patch: Partial<FlowConnection> = {}): FlowConnection => ({
  name: "shop",
  label: null,
  note: null,
  hosts: [],
  kind: "connector",
  auth: "api_key",
  baseUrl: null,
  hasSecret: false,
  inDraftOnly: false,
  isSet: false,
  connector: "shop",
  connectorVersion: 1,
  title: "Shop",
  problem: null,
  settings: ["account"],
  values: {},
  signedIn: null,
  ...patch,
});

describe("a flow's connection to a connector (step 160)", () => {
  it("saves the settings and the key and checks the connection", async () => {
    flows.connector.mockResolvedValue({ source: "company", definition: shopDef, versions: [], origin: null, createdBy: null, mayChange: false });
    flows.setConnection.mockResolvedValue(flowDetail);
    const onSaved = vi.fn();
    const { rerender } = render(<ConnectorConnection flow={flowDetail} conn={conn()} onSaved={onSaved} />);
    expect(screen.getByText("Noch nicht eingerichtet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verbindung prüfen" })).toHaveProperty("disabled", true);
    fireEvent.change(await screen.findByLabelText("Konto"), { target: { value: "bau" } });
    fireEvent.change(screen.getByLabelText("Schlüssel"), { target: { value: "k-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(flows.setConnection).toHaveBeenCalledWith("f1", "shop", { settings: { account: "bau" }, secret: { value: "k-123" } }));
    expect(onSaved).toHaveBeenCalled();

    rerender(<ConnectorConnection flow={flowDetail} conn={conn({ isSet: true, hasSecret: true, values: { account: "bau" } })} onSaved={onSaved} />);
    expect(screen.getByText("Eingerichtet")).toBeTruthy();
    flows.checkConnection.mockResolvedValue({ ok: false, status: 401, ms: 12, action: "list_orders", output: null, error: "unauthorized" });
    fireEvent.click(screen.getByRole("button", { name: "Verbindung prüfen" }));
    expect(await screen.findByText("Fehlgeschlagen (401): unauthorized")).toBeTruthy();
    expect(flows.checkConnection).toHaveBeenCalledWith("f1", "shop");
  });

  it("asks an OAuth2 connection for the company's client, shows the redirect address and signs in", async () => {
    flows.connector.mockResolvedValue({ source: "company", definition: { ...shopDef, settings: {}, auth: { type: "oauth2" } }, versions: [], origin: null, createdBy: null, mayChange: false });
    flows.signIn.mockResolvedValue({ url: "https://login.shop.test/authorize?x=1", redirectUri: "https://app.test/api/flows/oauth/callback" });
    const assign = vi.fn();
    Object.defineProperty(window, "location", { value: { ...window.location, assign }, writable: true });
    render(<ConnectorConnection flow={flowDetail} conn={conn({ auth: "oauth2", settings: [], isSet: true, hasSecret: true, signedIn: false, redirectUri: "https://app.test/api/flows/oauth/callback" })} onSaved={vi.fn()} />);
    expect(screen.getByText("Nicht angemeldet")).toBeTruthy();
    expect(screen.getByText(/https:\/\/app\.test\/api\/flows\/oauth\/callback/)).toBeTruthy();
    expect(screen.getByLabelText("Client-ID")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://login.shop.test/authorize?x=1"));
  });

  it("explains a connector the admin switched off", () => {
    render(<ConnectorConnection flow={flowDetail} conn={conn({ problem: "off" })} onSaved={vi.fn()} />);
    expect(screen.getByText("Konnektor ausgeschaltet")).toBeTruthy();
    expect(screen.getByText(/Admin Ihrer Firma hat diesen Konnektor ausgeschaltet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
  });
});
