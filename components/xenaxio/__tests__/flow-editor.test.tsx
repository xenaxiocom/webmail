import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Stage E4, part B: the flow editor — the graph with the palette and the form
// of a step, the tabs that change the same file, the draft saved by itself with
// the check's problems at the step, and switching a checked draft on.
vi.mock("next-intl", () => ({ useLocale: () => "de" }));
const flows = vi.hoisted(() => ({
  flow: vi.fn(),
  draft: vi.fn(),
  saveDraft: vi.fn(),
  activate: vi.fn(),
  test: vi.fn(),
  testAnswer: vi.fn(),
  testForward: vi.fn(),
  describe: vi.fn(),
  // Step 160.
  connectors: vi.fn(async () => ({ connectors: [] })),
  connector: vi.fn(),
}));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: {
    flows,
    toolPermissions: vi.fn(async () => ({ tools: [{ name: "list_events", level: "allow" }, { name: "send_email", level: "deny" }], groups: [], externalConfirm: "app" })),
  },
}));

import type { FlowConnectorSchema, FlowDetail, FlowProblem } from "@/lib/xenaxio/api";
import { useSettingsStore } from "@/stores/settings-store";
import { FlowEditor } from "../flows/editor/flow-editor";
import { inputSkeleton } from "../flows/editor/step-form";

beforeAll(() => {
  // What the graph needs from a browser and jsdom does not have.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  (globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly ??= class {
    m22 = 1;
    constructor() {}
  };
});

const flow: FlowDetail = {
  id: "f1",
  flow: "trip",
  version: 0,
  title: "Dienstreise",
  templateTitle: "Dienstreise",
  params: {},
  paramDefs: {},
  directories: {},
  language: "de",
  status: "paused",
  sendsPerHour: 200,
  botName: null,
  hasBot: false,
  createdAt: "2026-12-18T10:00:00Z",
  owners: [],
  people: [],
  connections: [],
  origin: { kind: "empty" },
  draft: { version: 1, updatedAt: "2026-12-18T10:00:00Z", errors: 1 },
  start: null,
};
const template = () => ({
  flow: "trip",
  version: 1,
  trigger: { manual: { fields: ["city"] } },
  card: { city: "string", cost: "number" },
  start: "ask",
  steps: {
    ask: { ask: { until: ["city"] }, label: { de: "Ziel erfragen" }, next: "mail" },
    mail: { send: { to: "" }, next: "done" },
    done: { end: "done" },
  },
});
const problem: FlowProblem = { path: "steps.mail.send.to", message: "needs a recipient", severity: "error" };
const state = (tpl: Record<string, unknown>, problems: FlowProblem[]) => ({ active: null, draft: { version: 1, template: tpl, updatedAt: "2026-12-18T10:00:00Z", problems } });

beforeEach(() => {
  useSettingsStore.setState({ xenaxioViews: {} });
  flows.flow.mockResolvedValue(flow);
  flows.draft.mockResolvedValue(state(template(), [problem]));
  flows.saveDraft.mockImplementation(async (_id: string, tpl: Record<string, unknown>) => {
    const steps = tpl.steps as Record<string, { send?: { to?: string } }>;
    return state(tpl, steps.mail?.send?.to ? [] : [problem]);
  });
});

const lastSaved = () => flows.saveDraft.mock.calls.at(-1)![1] as ReturnType<typeof template> & Record<string, unknown>;

describe("flow editor (stage E4, part B)", () => {
  it("shows the steps as a graph with the check's problems at the step and in the list", async () => {
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    expect(await screen.findByTestId("flow-node-ask")).toBeTruthy();
    expect(within(screen.getByTestId("flow-node-ask")).getByText("Ziel erfragen")).toBeTruthy();
    expect(within(screen.getByTestId("flow-node-mail")).getByText("1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Aktivieren" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "1 Fehler" }));
    fireEvent.click(screen.getByRole("button", { name: /steps\.mail\.send\.to/ }));
    // The problem leads to the step's form, where it shows at the field.
    const form = await screen.findByTestId("flow-step-form");
    expect(within(form).getByText("needs a recipient")).toBeTruthy();
    expect((within(form).getByLabelText("Name des Schritts") as HTMLInputElement).value).toBe("mail");
  });

  it("fixes a step in its form, saves the draft by itself and switches it on", async () => {
    flows.activate.mockResolvedValueOnce({ ...flow, version: 1, draft: null, needs: { params: [], connections: [], telegram: false } });
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByTestId("flow-node-mail"));
    const form = await screen.findByTestId("flow-step-form");
    fireEvent.change(within(form).getByLabelText("An *"), { target: { value: "params.hr" } });
    await waitFor(() => expect(flows.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(lastSaved().steps.mail).toEqual({ send: { to: "params.hr" }, next: "done" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Aktivieren" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "Aktivieren" }));
    await waitFor(() => expect(flows.activate).toHaveBeenCalledWith("f1", 1));
    expect(await screen.findByText("Version 1 ist aktiv.")).toBeTruthy();
  });

  it("adds a step from the palette after the selected one, renames it and goes back with Undo", async () => {
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByTestId("flow-node-ask"));
    fireEvent.click(within(screen.getByRole("navigation", { name: "Schritt hinzufügen" })).getByRole("button", { name: "Warten" }));
    expect(await screen.findByTestId("flow-node-wait")).toBeTruthy();
    await waitFor(() => expect(flows.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(lastSaved().steps.ask!.next).toBe("wait");
    expect(lastSaved().steps).toHaveProperty("wait", { wait: { until: "1d" }, next: "mail" });

    const form = await screen.findByTestId("flow-step-form");
    const name = within(form).getByLabelText("Name des Schritts");
    fireEvent.change(name, { target: { value: "pause" } });
    fireEvent.blur(name);
    expect(await screen.findByTestId("flow-node-pause")).toBeTruthy();
    await waitFor(() => expect(lastSaved().steps.ask!.next).toBe("pause"), { timeout: 3000 });

    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    await waitFor(() => expect(screen.queryByTestId("flow-node-wait")).toBeNull());
    expect(screen.queryByTestId("flow-node-pause")).toBeNull();
  });

  it("keeps the tabs in step: a change in JSON shows in the card, bad JSON is not saved; the tab is kept on the platform", async () => {
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole("tab", { name: "JSON" }));
    expect(useSettingsStore.getState().xenaxioViews?.["flows.editor"]).toMatchObject({ tab: "json" });
    const area = screen.getByLabelText("JSON") as HTMLTextAreaElement;
    fireEvent.change(area, { target: { value: "{ nope" } });
    expect(await screen.findByText(/Kein gültiges JSON/)).toBeTruthy();
    const next = { ...template(), card: { city: "string", cost: "number", nights: "integer" } };
    fireEvent.change(area, { target: { value: JSON.stringify(next) } });
    await waitFor(() => expect(flows.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(flows.saveDraft.mock.calls.every((c) => typeof c[1] === "object")).toBe(true);
    expect((lastSaved().card as Record<string, string>).nights).toBe("integer");

    fireEvent.click(screen.getByRole("tab", { name: "Karte" }));
    expect((screen.getAllByLabelText("Name") as HTMLInputElement[]).map((i) => i.value)).toEqual(expect.arrayContaining(["city", "cost", "nights"]));

    fireEvent.click(screen.getByRole("tab", { name: "Auslöser" }));
    fireEvent.click(screen.getByLabelText(/^Nach Zeitplan/));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 900));
    });
    await waitFor(() => expect(lastSaved().trigger).toEqual({ schedule: { every: "1d" } }));
  });
});

describe("test run (stage E4, part C)", () => {
  const ok = () => ({
    ...template(),
    texts: { option_approve: { de: "Genehmigen" }, option_reject: { de: "Ablehnen" } },
    start: "approve",
    steps: {
      approve: { decide: { by: "initiator", options: ["approve", "reject"] }, on: { approve: "mail", reject: "done" } },
      mail: { send: { to: "params.hr", text: "ok" }, next: "done" },
      done: { end: "done" },
    },
  });
  const part = { id: "r1", number: "T1", result: null, card: { city: "Berlin" }, timers: [], updatedAt: "2026-12-18T10:00:00Z" };
  const run = (over: Record<string, unknown>) => ({ ...part, flowId: "f1", version: -1, createdAt: "2026-12-18T10:00:00Z", branches: [], journal: [], sent: [], ...over });

  it("starts the draft with the form, answers for the person and shows the path and what would be sent", async () => {
    flows.draft.mockResolvedValue(state(ok(), []));
    flows.test.mockResolvedValueOnce(
      run({ status: "waiting", step: "approve", wait: { kind: "decide", id: "w1", who: ["Olena"], options: ["approve", "reject"] }, trace: [{ step: "approve", kind: "run", at: "x", out: "wait" }] }),
    );
    flows.testAnswer.mockResolvedValueOnce(
      run({
        status: "done",
        result: "done",
        step: "done",
        wait: null,
        trace: [
          { step: "approve", kind: "run", at: "x", out: "wait" },
          { step: "approve", kind: "event", at: "x", out: "mail" },
          { step: "mail", kind: "run", at: "x", out: "next" },
          { step: "done", kind: "run", at: "x", out: "end:done", set: { status: "ok" } },
        ],
        sent: [{ step: "mail", at: "x", kind: "message", to: ["hr@bau.de"], text: "Reise genehmigt" }],
      }),
    );
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: "Testen" }));
    const panel = await screen.findByTestId("flow-test");
    fireEvent.change(within(panel).getByLabelText("city"), { target: { value: "Berlin" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Probelauf starten" }));
    await waitFor(() => expect(flows.test).toHaveBeenCalledWith("f1", { trigger: "manual", card: { city: "Berlin" } }));

    expect(await within(panel).findByText("Wartet auf die Entscheidung von Olena")).toBeTruthy();
    expect(screen.getByTestId("flow-node-approve").getAttribute("data-path")).toBe("current");
    fireEvent.click(within(panel).getByRole("button", { name: "Genehmigen" }));
    await waitFor(() => expect(flows.testAnswer).toHaveBeenCalledWith("r1", { option: "approve" }));

    expect(await within(panel).findByText("Reise genehmigt")).toBeTruthy();
    expect(within(panel).getByText("Probelauf T1")).toBeTruthy();
    expect(within(panel).getByText(/fertig/)).toBeTruthy();
    for (const s of ["approve", "mail", "done"]) expect(screen.getByTestId(`flow-node-${s}`).getAttribute("data-path")).toBe("visited");
    expect(within(panel).queryByTestId("flow-test-wait")).toBeNull();

    // Closing the test takes the path off the graph.
    fireEvent.click(within(panel).getByRole("button", { name: "Probelauf schließen" }));
    expect(screen.getByTestId("flow-node-mail").getAttribute("data-path")).toBeNull();
  });

  it("does not start a draft with errors and moves time on in a wait", async () => {
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: "Testen" }));
    const panel = await screen.findByTestId("flow-test");
    expect(within(panel).getByRole("button", { name: "Probelauf starten" })).toHaveProperty("disabled", true);
    expect(within(panel).getByText("Erst die Fehler beheben, dann testen.")).toBeTruthy();
    cleanup();

    flows.draft.mockResolvedValue(state(ok(), []));
    flows.test.mockResolvedValueOnce(
      run({ status: "waiting", step: "mail", wait: { kind: "time", id: "w2" }, timers: [{ key: "w2|wait", at: "2026-12-19T10:00:00Z" }], trace: [{ step: "mail", kind: "run", at: "x", out: "wait" }] }),
    );
    flows.testForward.mockResolvedValueOnce(run({ status: "done", result: "done", step: "done", wait: null, trace: [{ step: "done", kind: "run", at: "x", out: "end:done" }] }));
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: "Testen" }));
    const p2 = await screen.findByTestId("flow-test");
    fireEvent.click(within(p2).getByRole("button", { name: "Probelauf starten" }));
    fireEvent.click(await within(p2).findByRole("button", { name: "Zeit vorspulen" }));
    await waitFor(() => expect(flows.testForward).toHaveBeenCalledWith("r1"));
    expect(await within(p2).findByText(/fertig/)).toBeTruthy();
  });
});

describe("change in words (stage E4, part D)", () => {
  it("sends the sentence, shows the new draft with what changed and goes back with Undo", async () => {
    const changed = { ...template(), steps: { ...template().steps, mail: { send: { to: "params.hr" }, next: "boss" }, boss: { send: { to: "params.boss" }, next: "done" } } };
    flows.describe.mockResolvedValueOnce({
      ...state(changed, []),
      written: { ok: true, attempts: 1, summary: "Der Chef bekommt eine Kopie.", errors: [], changes: [{ change: "added", part: "step", name: "boss" }, { change: "changed", part: "step", name: "mail" }, { change: "changed", part: "title" }] },
    });
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mit Worten ändern" }));
    const bar = await screen.findByTestId("flow-describe");
    fireEvent.change(within(bar).getByLabelText("Was soll sich ändern?"), { target: { value: "Der Chef bekommt eine Kopie" } });
    fireEvent.click(within(bar).getByRole("button", { name: "Ändern" }));
    await waitFor(() => expect(flows.describe).toHaveBeenCalledWith("f1", "Der Chef bekommt eine Kopie"));
    expect(await screen.findByTestId("flow-node-boss")).toBeTruthy();
    const written = screen.getByTestId("flow-written");
    expect(written.textContent).toContain("Der Chef bekommt eine Kopie.");
    expect(written.textContent).toContain("Schritt „boss“ hinzugefügt");
    expect(written.textContent).toContain("Titel geändert");
    expect(written.textContent).toContain("besteht die Prüfung");
    // No errors any more: the draft can be switched on; Undo brings the earlier one back.
    expect(screen.getByRole("button", { name: "Aktivieren" })).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    await waitFor(() => expect(screen.queryByTestId("flow-node-boss")).toBeNull());
  });

  it("says when the company has no model, and keeps the draft", async () => {
    const { XenaxioApiError } = await import("@/lib/xenaxio/api");
    flows.describe.mockRejectedValueOnce(new XenaxioApiError(409, "flow_ai_unavailable"));
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mit Worten ändern" }));
    const bar = await screen.findByTestId("flow-describe");
    fireEvent.change(within(bar).getByLabelText("Was soll sich ändern?"), { target: { value: "egal" } });
    fireEvent.click(within(bar).getByRole("button", { name: "Ändern" }));
    expect(await within(bar).findByText("Für Ihre Firma ist kein KI-Modell eingerichtet.")).toBeTruthy();
    expect(screen.getByTestId("flow-node-mail")).toBeTruthy();
  });
});

describe("connectors in the editor (step 160)", () => {
  const shopDef = {
    connector: "shop",
    version: "1.2.0",
    title: { de: "Shop" },
    base_url: "https://api.shop.test",
    hosts: ["api.shop.test"],
    auth: { type: "api_key", in: "header", name: "X-Key" },
    actions: {
      list_orders: { label: { de: "Bestellungen" }, description: "Lists orders", kind: "read", method: "GET", path: "/orders" },
      create_order: {
        label: { de: "Bestellung anlegen" },
        description: "Creates an order",
        kind: "write",
        method: "POST",
        path: "/orders",
        input: { type: "object", properties: { customer: { type: "string", description: "Customer id" }, total: { type: "number" } }, required: ["customer"] },
      },
    },
  };
  const withShop = () => ({
    ...template(),
    connections: { shop: { connector: "shop", version: 1 } },
    steps: { ask: { tool: { call: "shop.create_order" }, next: "done" }, done: { end: "done" } },
  });

  it("shows the input fields of a connector's action at a tool step and offers its calls", async () => {
    flows.draft.mockResolvedValue(state(withShop(), []));
    flows.saveDraft.mockImplementation(async (_id: string, tpl: Record<string, unknown>) => state(tpl, []));
    flows.connector.mockResolvedValue({ source: "company", definition: shopDef, versions: [{ version: "1.2.0", createdAt: null, createdBy: null }], origin: null, createdBy: null, mayChange: true });
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByTestId("flow-node-ask"));
    const form = await screen.findByTestId("flow-step-form");
    const customer = await within(form).findByLabelText("customer *");
    expect(within(form).getByText("Bestellung anlegen")).toBeTruthy();
    expect(within(form).getByText(/wird vor dem Senden bestätigt/)).toBeTruthy();
    fireEvent.change(customer, { target: { value: "card.customer" } });
    await waitFor(() => expect(flows.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(lastSaved().steps.ask).toEqual({ tool: { call: "shop.create_order", input: { customer: "card.customer" } }, next: "done" });
    // The calls of the connection are suggestions for tool steps.
    const options = [...document.querySelectorAll("#flow-editor-list-tool option")].map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(expect.arrayContaining(["shop.list_orders", "shop.create_order"]));
    expect(flows.connector).toHaveBeenCalledWith("shop");
  });

  it("picks a connector for a connection in the Connections tab", async () => {
    flows.connectors.mockResolvedValue({
      connectors: [
        { connector: "lexware", version: "2.0.1", title: "Lexware Office", description: null, icon: null, vendor: null, categories: [], auth: "api_key", settings: [], actions: [{ id: "list_contacts", label: "Kontakte", kind: "read", description: "" }], source: "library", off: false, blocked: false, createdBy: null, updatedAt: null },
      ],
    } as never);
    flows.draft.mockResolvedValue(state({ ...template(), connections: { crm: { kind: "http", hosts: ["crm.test"], auth: "bearer" } } }, []));
    flows.saveDraft.mockImplementation(async (_id: string, tpl: Record<string, unknown>) => state(tpl, []));
    useSettingsStore.setState({ xenaxioViews: { "flows.editor": { tab: "connections" } } });
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    const kind = (await screen.findByLabelText("Art")) as HTMLSelectElement;
    await waitFor(() => expect(flows.connectors).toHaveBeenCalled());
    fireEvent.change(kind, { target: { value: "connector" } });
    await waitFor(() => expect(flows.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(lastSaved().connections).toEqual({ crm: { connector: "lexware", version: 1 } });
    fireEvent.change(screen.getByLabelText("Konnektor"), { target: { value: "lexware" } });
    await waitFor(() => expect(lastSaved().connections).toEqual({ crm: { connector: "lexware", version: 2 } }), { timeout: 3000 });
  });
});

describe("objects in the input of a connector's action (step 163)", () => {
  const address: FlowConnectorSchema = { type: "object", properties: { contactId: { type: "string" }, name: { type: "string" } } };
  const lineItems: FlowConnectorSchema & { items: FlowConnectorSchema } = {
    type: "array",
    items: { type: "object", required: ["type", "name"], properties: { type: { type: "string" }, name: { type: "string" }, unitPrice: { type: "object", required: ["currency"], properties: { currency: { type: "string" } } } } },
  };

  it("starts an object or a list with the fields the schema needs", () => {
    expect(inputSkeleton(address)).toBe("{ contactId: … }");
    expect(inputSkeleton(lineItems)).toBe("[ { type: …, name: … } ]");
    expect(inputSkeleton({ type: "object", required: ["unitPrice"], properties: lineItems.items.properties })).toBe("{ unitPrice: { currency: … } }");
    expect(inputSkeleton({ type: "object", required: ["unit-name"], properties: { "unit-name": { type: "string" } } })).toBe('{ "unit-name": … }');
    expect(inputSkeleton({ type: "string" })).toBeUndefined();
    expect(inputSkeleton({ type: "array", items: { type: "string" } })).toBeUndefined();
  });

  it("puts the fields into an empty object field with one click", async () => {
    const lexDef = {
      connector: "lex",
      version: "1.0.0",
      title: { de: "Lexware Office" },
      base_url: "https://api.lex.test",
      hosts: ["api.lex.test"],
      auth: { type: "bearer" },
      actions: {
        create_invoice: { label: { de: "Rechnung anlegen" }, description: "Creates an invoice", kind: "write", method: "POST", path: "/invoices", input: { type: "object", properties: { address, lineItems, voucherDate: { type: "string" } }, required: ["address"] } },
      },
    };
    flows.draft.mockResolvedValue(state({ ...template(), connections: { lex: { connector: "lex", version: 1 } }, steps: { ask: { tool: { call: "lex.create_invoice" }, next: "done" }, done: { end: "done" } } }, []));
    flows.saveDraft.mockImplementation(async (_id: string, tpl: Record<string, unknown>) => state(tpl, []));
    flows.connector.mockResolvedValue({ source: "company", definition: lexDef, versions: [{ version: "1.0.0", createdAt: null, createdBy: null }], origin: null, createdBy: null, mayChange: true });
    render(<FlowEditor id="f1" onClose={() => undefined} />);
    fireEvent.click(await screen.findByTestId("flow-node-ask"));
    const form = await screen.findByTestId("flow-step-form");
    const field = (await within(form).findByLabelText("address *")) as HTMLInputElement;
    expect(field.placeholder).toBe("{ contactId: … }");
    // A text field gets no such button; the two object fields do.
    expect(within(form).getAllByRole("button", { name: "Felder einfügen" })).toHaveLength(2);
    fireEvent.click(within(form).getAllByRole("button", { name: "Felder einfügen" })[0]!);
    await waitFor(() => expect(flows.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(lastSaved().steps.ask).toEqual({ tool: { call: "lex.create_invoice", input: { address: "{ contactId: … }" } }, next: "done" });
    expect(within(form).getAllByRole("button", { name: "Felder einfügen" })).toHaveLength(1);
  });
});
