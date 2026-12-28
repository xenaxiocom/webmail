import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/xenaxio/api";

// Platform step 167: the frame of the administration with its menu.
const at = vi.hoisted(() => ({ path: "/workspace" }));
const api = vi.hoisted(() => ({ me: vi.fn() }));
const replace = vi.hoisted(() => vi.fn());
vi.mock("next-intl", () => ({ useLocale: () => "en" }));
vi.mock("@/i18n/navigation", () => {
  const router = { push: vi.fn(), replace };
  return {
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
    useRouter: () => router,
    usePathname: () => at.path,
  };
});
vi.mock("@/components/xenaxio/demo-strip", () => ({ XenaxioDemoStrip: () => null }));
vi.mock("@/hooks/use-document-title", () => ({ useDocumentTitle: () => {} }));
vi.mock("@/lib/xenaxio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/xenaxio/api")>();
  return { ...real, xenaxio: { ...real.xenaxio, ...api } };
});

const { WorkspaceShell } = await import("@/components/xenaxio/workspace-shell");

const me = (role: "admin" | "user", mustChangePassword = false): Me => ({
  user: { id: "u", email: "anna@nordlicht.de", displayName: "Anna", role, mustChangePassword },
  tenant: { id: "t", name: "Nordlicht", status: "active", product: "workspace" },
  edition: "cloud",
});

beforeEach(() => {
  replace.mockReset();
  at.path = "/workspace";
});

describe("step 167: menu of the administration", () => {
  it("opens the section of the current page and marks the page", async () => {
    at.path = "/workspace/groups";
    api.me.mockResolvedValue(me("admin"));
    render(<WorkspaceShell title="Groups">x</WorkspaceShell>);
    const nav = await screen.findByRole("navigation", { name: "Administration" });
    for (const name of ["Home", "People", "Company", "Apps", "AI", "Security", "Advanced", "My settings"]) expect(within(nav).getByRole("link", { name })).toBeTruthy();
    expect(within(nav).getAllByRole("link", { name: "Groups" }).every((a) => a.getAttribute("aria-current") === "page")).toBe(true);
    expect(within(nav).getAllByRole("link", { name: "Employees" }).length).toBeGreaterThan(0);
    // Closed sections do not list their pages.
    expect(within(nav).queryByRole("link", { name: "Domains" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Company" }).getAttribute("href")).toBe("/workspace/appearance");
  });

  it("an employee gets only Home and their own pages", async () => {
    api.me.mockResolvedValue(me("user"));
    render(<WorkspaceShell title="My settings">x</WorkspaceShell>);
    const nav = await screen.findByRole("navigation", { name: "Administration" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "My settings"]);
  });

  it("no menu while a temporary password must be changed", async () => {
    at.path = "/workspace/password";
    api.me.mockResolvedValue(me("admin", true));
    render(<WorkspaceShell title="Change password" allowTemporaryPassword>form</WorkspaceShell>);
    await screen.findByText("form");
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
