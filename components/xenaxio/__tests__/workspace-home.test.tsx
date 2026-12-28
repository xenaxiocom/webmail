import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Platform step 167, part B: Home of the administration — what needs the admin, and the search.
const me = vi.hoisted(() => ({
  current: {
    user: { id: "u1", email: "anna@acme.de", displayName: "Anna", role: "admin", mustChangePassword: false },
    tenant: { id: "t1", name: "Acme", status: "active", product: "workspace", plan: null },
    edition: "cloud",
    domain: { name: "acme.de", status: "active" },
  } as Record<string, unknown> & { user: { role: string }; tenant: { product: string; plan: string | null } },
}));
const push = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({ adminHome: vi.fn(), searchSettings: vi.fn() }));
const tabs = vi.hoisted((): Record<string, string> => ({ title: "Settings", "tabs.vacation": "Out of office" }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => Object.assign((key: string) => tabs[key] ?? key, { has: (key: string) => key in tabs }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock("@/components/xenaxio/workspace-shell", () => ({
  WorkspaceShell: ({ title, children }: { title: string; children: ReactNode }) => <div><h1>{title}</h1>{children}</div>,
  useMe: () => me.current,
}));
vi.mock("@/lib/xenaxio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/xenaxio/api")>();
  return { ...real, xenaxio: { ...real.xenaxio, ...api } };
});

const { XenaxioApiError } = await import("@/lib/xenaxio/api");
const { default: WorkspacePage } = await import("@/app/(main)/[locale]/workspace/page");

const quiet = { people: { count: 12, max: 50 }, temporaryPasswords: [], domains: [], ai: { share: 0.34, state: "ok" } };
const ask = (q: string) => fireEvent.change(screen.getByRole("searchbox", { name: "What do you want to change?" }), { target: { value: q } });
const found = async () => within(await screen.findByRole("list", { name: "Found" })).getAllByRole("link").map((a) => `${a.textContent} ${a.getAttribute("href")}`);

beforeEach(() => {
  vi.clearAllMocks();
  me.current.user.role = "admin";
  me.current.tenant.product = "workspace";
  api.adminHome.mockResolvedValue(quiet);
  api.searchSettings.mockResolvedValue({ settings: [] });
});

describe("step 167 B: Home", () => {
  it("shows people and AI use, and nothing to do when all is well", async () => {
    render(<WorkspacePage />);
    expect(await screen.findByText("12 of 50")).toBeTruthy();
    expect(screen.getByText("34% of the limit")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Needs your attention" })).toBeNull();
  });

  it("names what needs the admin, each with its page", async () => {
    api.adminHome.mockResolvedValue({
      ...quiet,
      domains: [{ id: "d2", name: "acme-shop.de" }],
      ai: { share: 0.85, state: "high" },
      temporaryPasswords: [{ id: "u2", name: "Max" }, { id: "u3", name: "Eva" }],
    });
    render(<WorkspacePage />);
    const list = (await screen.findByRole("heading", { name: "Needs your attention" })).parentElement!;
    expect(within(list).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/workspace/domain", "/workspace/ai", "/workspace/users"]);
    for (const text of ["acme-shop.de is not connected yet", "85% of this month's AI limit is used", "2 employees still have the temporary password"]) expect(within(list).getByText(text)).toBeTruthy();
  });

  it("says when it could not load, but not with a platform that does not have it yet", async () => {
    api.adminHome.mockRejectedValue(new XenaxioApiError(0, "network"));
    const { unmount } = render(<WorkspacePage />);
    expect(await screen.findByText("No connection to the server.")).toBeTruthy();
    unmount();
    api.adminHome.mockRejectedValue(new XenaxioApiError(404, "not_found"));
    render(<WorkspacePage />);
    await waitFor(() => expect(api.adminHome).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/not_found|No connection/)).toBeNull();
  });
});

describe("step 167 B: the search", () => {
  it("finds pages by name and settings by words, says where they are and opens the first with Enter", async () => {
    api.searchSettings.mockResolvedValue({ settings: [
      { id: "users", title: "Employees, aliases and storage", path: "/workspace/users/" },
      { id: "out_of_office", title: "Out-of-office reply", path: "/settings/vacation/" },
    ] });
    render(<WorkspacePage />);
    ask("employees");
    await screen.findByText("Out-of-office reply");
    // The setting on the page that is already listed does not come twice.
    expect(await found()).toEqual(["EmployeesPeople /workspace/users", "Employees' filesApps › Files /workspace/files", "Out-of-office replySettings › Out of office /settings/vacation"]);
    expect(api.searchSettings).toHaveBeenCalledWith("employees", "en");
    fireEvent.submit(screen.getByRole("search"));
    expect(push).toHaveBeenCalledWith("/workspace/users");
  });

  it("leaves out pages the person does not have, and says when nothing is found", async () => {
    me.current.user.role = "user";
    api.searchSettings.mockResolvedValue({ settings: [{ id: "domain", title: "Domains (DNS)", path: "/workspace/domain/" }] });
    render(<WorkspacePage />);
    expect(api.adminHome).not.toHaveBeenCalled();
    ask("domains");
    expect(await screen.findByText("Nothing found. Try another word.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Found" })).toBeNull();
  });
});
