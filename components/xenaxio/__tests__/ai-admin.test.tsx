import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiAdmin } from "@/lib/xenaxio/api";
import { useSettingsStore } from "@/stores/settings-store";

// Platform step 167, part D: the AI page in everyday terms, the technical settings under Advanced.
const api = vi.hoisted(() => ({ aiAdmin: vi.fn(), setAiAdmin: vi.fn(), setUserAi: vi.fn(), saveScheduleSettings: vi.fn(), setTranscription: vi.fn(), setTranslation: vi.fn(), setQualityStats: vi.fn() }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/lib/xenaxio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/xenaxio/api")>();
  return { ...real, xenaxio: { ...real.xenaxio, ...api } };
});

const { AiOverview, transcriptionWhenOn } = await import("../ai-overview");
const { AiLimits } = await import("../ai-limits");
const { AiOwnModel } = await import("../ai-own-model");

const person = (id: string, displayName: string, tokens: number, aiEnabled = true, status: "active" | "disabled" = "active") => ({ id, email: `${id}@acme.de`, displayName, status, aiEnabled, tokens });
const schedules = { enabled: true, sendAllowed: false, maxPerUser: 5, runsPerDay: 10, minIntervalMinutes: 60, caps: { maxPerUser: 20, runsPerDay: 50, minIntervalMinutes: 15 }, active: 2, paused: 0 };
const data: AiAdmin = {
  configured: true, platformConfigured: true, provider: "xenaxio", custom: null, egressIps: [], companyEnabled: true, model: "mistral-medium", models: ["mistral-medium", "mistral-small"],
  month: "2026-12", limits: { userMonthlyTokens: 1000, tenantMonthlyTokens: 10_000 }, warnShare: 0.8, tenantTokens: 8200,
  schedules, qualityStats: true, transcription: { mode: "off", platformModel: "voxtral", customModel: null }, translation: { enabled: false },
  users: [person("u1", "Anna Berg", 30), person("u2", "Jonas Weber", 1200), person("u3", "Max Schulz", 0, false), person("u4", "Sofia Klein", 90, false, "disabled")],
};
const custom = {
  baseUrl: "https://llm.acme.de/v1", profile: "openai", model: "qwen", apiKeySet: false, headers: [], fallback: false,
  models: [{ name: "qwen", check: null }], health: { status: "down", checkedAt: null, since: "2026-12-30T08:00:00Z", error: "unreachable" },
} as unknown as NonNullable<AiAdmin["custom"]>;

beforeEach(() => {
  vi.clearAllMocks();
  useSettingsStore.setState({ xenaxioViews: {} });
  for (const f of Object.values(api)) f.mockResolvedValue({});
  api.saveScheduleSettings.mockResolvedValue({ paused: 0 });
  api.aiAdmin.mockResolvedValue(data);
});

describe("step 167 D: the AI page", () => {
  it("says the month's use in percent and when the assistant works again, without tokens", async () => {
    const { container } = render(<AiOverview />);
    expect((await screen.findByRole("progressbar")).getAttribute("aria-valuenow")).toBe("82");
    expect(container.textContent).toContain("At 100% the assistant pauses until January 1.");
    expect(container.textContent?.toLowerCase()).not.toContain("token");
  });

  it("lists active people by use, each with a switch", async () => {
    render(<AiOverview />);
    const rows = (await screen.findAllByRole("listitem")).map((r) => r.textContent);
    expect(rows).toEqual(["Jonas WeberLimit used up", "Anna Berg3% of their limit", "Max Schulz"]);
    fireEvent.click(screen.getByRole("switch", { name: "AI for Max Schulz" }));
    await waitFor(() => expect(api.setUserAi).toHaveBeenCalledWith("u3", true));
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("finds a person in a long list", async () => {
    api.aiAdmin.mockResolvedValue({ ...data, users: Array.from({ length: 12 }, (_, i) => person(`p${i}`, `Person ${i}`, 0)) });
    render(<AiOverview />);
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "person 11" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("switches the AI for the company off", async () => {
    render(<AiOverview />);
    fireEvent.click(await screen.findByRole("switch", { name: "AI for the company" }));
    await waitFor(() => expect(api.setAiAdmin).toHaveBeenCalledWith({ enabled: false }));
  });

  it("asks before pausing people's tasks, and keeps the numbers set elsewhere", async () => {
    render(<AiOverview />);
    fireEvent.click(await screen.findByRole("switch", { name: "Do tasks on a schedule" }));
    expect(api.saveScheduleSettings).not.toHaveBeenCalled();
    api.saveScheduleSettings.mockResolvedValue({ paused: 2 });
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(api.saveScheduleSettings).toHaveBeenCalledWith({ enabled: false, sendAllowed: false, maxPerUser: 5, runsPerDay: 10, minIntervalMinutes: 60 }));
    expect(await screen.findByText("Saved. Tasks paused: 2.")).toBeTruthy();
  });

  it("turns voice messages into text on the own server when the company has its own model", async () => {
    const own = { ...data.transcription!, ownServer: { check: { ok: true } } } as NonNullable<AiAdmin["transcription"]>;
    expect(transcriptionWhenOn({ provider: "xenaxio", transcription: own })).toBe("xenaxio");
    expect(transcriptionWhenOn({ provider: "custom", transcription: own })).toBe("own_server");
    expect(transcriptionWhenOn({ provider: "custom", transcription: { mode: "off", platformModel: null, customModel: null } })).toBeNull();
    render(<AiOverview />);
    fireEvent.click(await screen.findByRole("switch", { name: "Turn voice messages into text" }));
    await waitFor(() => expect(api.setTranscription).toHaveBeenCalledWith({ mode: "xenaxio" }));
  });

  it("with an own model says so, shows no limit and tells when it is down", async () => {
    api.aiAdmin.mockResolvedValue({ ...data, provider: "custom", custom });
    render(<AiOverview />);
    expect(await screen.findByText(/Your own model qwen answers/)).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("has not been answering");
  });
});

describe("step 167 D: the technical pages", () => {
  it("Limits and models has the model, the numbers, the speech server, the anonymous numbers and tokens", async () => {
    render(<AiLimits />);
    fireEvent.change(await screen.findByLabelText("Model"), { target: { value: "mistral-small" } });
    await waitFor(() => expect(api.setAiAdmin).toHaveBeenCalledWith({ model: "mistral-small" }));
    for (const name of ["The assistant's scheduled tasks", "Transcribing audio", "Anonymous numbers to improve the assistant"]) expect(screen.getByRole("heading", { name })).toBeTruthy();
    expect(screen.getByText("Company: 8,200 of 10,000 tokens")).toBeTruthy();
  });

  it("saves the numbers for scheduled tasks without touching the switches", async () => {
    api.aiAdmin.mockResolvedValue({ ...data, transcription: undefined, schedules: { ...schedules, sendAllowed: true } });
    render(<AiLimits />);
    fireEvent.change(await screen.findByLabelText("Tasks per person"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.saveScheduleSettings).toHaveBeenCalledWith({ enabled: true, sendAllowed: true, maxPerUser: 7, runsPerDay: 10, minIntervalMinutes: 60 }));
  });

  it("Own AI model holds the choice, the form and the guide, which opens on demand and stays open", async () => {
    render(<AiOwnModel />);
    expect((await screen.findByRole("radio", { name: /AI by Xenaxio/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("API address")).toBeTruthy();
    expect(screen.queryByText(/Install Ollama/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Guide: Ollama/ }));
    expect(screen.getByText(/Install Ollama/)).toBeTruthy();
    expect(useSettingsStore.getState().xenaxioViews?.["workspace.own-model"]).toEqual({ guide: true });
  });
});
