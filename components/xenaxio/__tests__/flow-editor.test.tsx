import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
}));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: {
    flows,
    toolPermissions: vi.fn(async () => ({ tools: [{ name: "list_events", level: "allow" }, { name: "send_email", level: "deny" }], groups: [], externalConfirm: "app" })),
  },
}));

import type { FlowDetail, FlowProblem } from "@/lib/xenaxio/api";
import { useSettingsStore } from "@/stores/settings-store";
import { FlowEditor } from "../flows/editor/flow-editor";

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
