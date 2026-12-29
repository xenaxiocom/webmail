import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceUser } from "@/lib/xenaxio/api";
import { useSettingsStore } from "@/stores/settings-store";

// Platform step 167, part C: the Employees table, the person at the side and the form for a new one.
const api = vi.hoisted(() => ({
  users: vi.fn(), domains: vi.fn(), aiAdmin: vi.fn(), createUser: vi.fn(), resetPassword: vi.fn(),
  setUserStatus: vi.fn(), deleteUser: vi.fn(), setAliases: vi.fn(), setQuota: vi.fn(), setUserAi: vi.fn(),
}));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ Link: "a", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/xenaxio/workspace-shell", () => ({ useMe: () => ({ user: { id: "u1", email: "anna@acme.de" } }) }));
vi.mock("@/lib/xenaxio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/xenaxio/api")>();
  return { ...real, xenaxio: { ...real.xenaxio, ...api } };
});

const { XenaxioApiError } = await import("@/lib/xenaxio/api");
const { EmployeesView, employeesInView, parseEmployeesView } = await import("../employees");

const GB = 1024 ** 3;
const user = (id: string, displayName: string, more: Partial<WorkspaceUser> = {}): WorkspaceUser => ({
  id, displayName, email: `${displayName.split(" ")[0].toLowerCase()}@acme.de`, role: "user", status: "active", quotaBytes: 10 * GB, mustChangePassword: false, domainId: "d1", aliases: [], usedBytes: 0, avatarUrl: null, ...more,
});
const people = [
  user("u1", "Anna Berg", { role: "admin", usedBytes: 0.4 * GB }),
  user("u2", "Jonas Weber", { aliases: ["sales@acme.de"], usedBytes: 2 * GB }),
  user("u3", "Max Schulz", { mustChangePassword: true }),
  user("u4", "Sofia Klein", { status: "disabled", usedBytes: 1 * GB }),
];
const names = () => screen.getAllByRole("rowheader").map((r) => r.querySelector(".font-medium")?.textContent);
const openPerson = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));
  return within(screen.getByRole("dialog", { name }));
};

beforeEach(() => {
  vi.clearAllMocks();
  useSettingsStore.setState({ xenaxioViews: {} });
  window.history.replaceState(null, "", "/en/workspace/users");
  api.users.mockResolvedValue({ users: people, limits: { maxMailboxes: 25, mailboxQuotaBytes: 50 * GB } });
  api.domains.mockResolvedValue({ domains: [{ id: "d1", name: "acme.de", status: "active" }] });
  api.aiAdmin.mockResolvedValue({ configured: true, users: people.map((u) => ({ id: u.id, aiEnabled: u.id === "u1" })) });
});

describe("step 167 C: the table", () => {
  it("lists everyone with what needs a look, finds by name and by another address", async () => {
    render(<EmployeesView />);
    expect(await screen.findByText("4 of 25 mailboxes")).toBeTruthy();
    expect(names()).toEqual(["Anna Berg", "Jonas Weber", "Max Schulz", "Sofia Klein"]);
    const search = screen.getByRole("searchbox", { name: "Find a person" });
    fireEvent.change(search, { target: { value: "sales" } });
    expect(names()).toEqual(["Jonas Weber"]);
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(screen.getByText("No one matches.")).toBeTruthy();
  });

  it("keeps the filter and the sorting on the platform", async () => {
    render(<EmployeesView />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Show" }), { target: { value: "blocked" } });
    expect(names()).toEqual(["Sofia Klein"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Show" }), { target: { value: "all" } });
    fireEvent.click(screen.getByRole("button", { name: "Mailbox" }));
    expect(names()).toEqual(["Jonas Weber", "Sofia Klein", "Anna Berg", "Max Schulz"]);
    expect(useSettingsStore.getState().xenaxioViews?.["workspace.users"]).toMatchObject({ show: "all", sort: "used", desc: true });
  });

  it("drops what it does not know from a stored view", () => {
    expect(parseEmployeesView({ show: "x", sort: 3, desc: "yes" })).toEqual({ show: "all", sort: "name", desc: false });
    expect(employeesInView(people, parseEmployeesView({ show: "temporary" }), "", "en").map((u) => u.id)).toEqual(["u3"]);
  });
});

describe("step 167 C: a new employee", () => {
  const add = async (name: string) => {
    render(<EmployeesView />);
    fireEvent.click(await screen.findByRole("button", { name: "Add employee" }));
    fireEvent.change(screen.getByLabelText("First and last name"), { target: { value: name } });
    return within(screen.getByRole("dialog", { name: "Add employee" }));
  };

  it("makes the address from the name and shows the password it made", async () => {
    api.createUser.mockResolvedValue(user("u5", "Jörg Müller", { email: "joerg.mueller@acme.de" }));
    const form = await add("Jörg Müller");
    expect((form.getByLabelText("Email address") as HTMLInputElement).value).toBe("joerg.mueller");
    fireEvent.click(form.getByRole("button", { name: "Add employee" }));
    const shown = await screen.findByTestId("temporary-password");
    const sent = api.createUser.mock.calls[0][0];
    expect(sent).toMatchObject({ displayName: "Jörg Müller", localPart: "joerg.mueller" });
    expect(sent.password).toBe(shown.textContent);
    // Shown once: Escape or a click beside it must not lose it.
    fireEvent.keyDown(shown, { key: "Escape" });
    fireEvent.mouseDown(screen.getByRole("dialog", { name: "Added" }).parentElement!);
    expect(screen.getByTestId("temporary-password")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps a typed address, takes an own password of 10 characters and keeps the form when it fails", async () => {
    api.createUser.mockRejectedValue(new XenaxioApiError(0, "network"));
    const form = await add("Eva");
    fireEvent.change(form.getByLabelText("Email address"), { target: { value: "office" } });
    fireEvent.change(form.getByLabelText("First and last name"), { target: { value: "Eva Lang" } });
    fireEvent.click(form.getByRole("button", { name: "Enter my own temporary password" }));
    const submit = form.getByRole("button", { name: "Add employee" }) as HTMLButtonElement;
    fireEvent.change(form.getByLabelText("Temporary password"), { target: { value: "too-short" } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(form.getByLabelText("Temporary password"), { target: { value: "long-enough-1" } });
    fireEvent.click(submit);
    expect(await form.findByText("No connection to the server.")).toBeTruthy();
    expect(api.createUser.mock.calls[0][0]).toMatchObject({ localPart: "office", password: "long-enough-1" });
    expect((form.getByLabelText("Email address") as HTMLInputElement).value).toBe("office");
  });
});

describe("step 167 C: a person", () => {
  it("opens from the address Home links to, once", async () => {
    window.history.replaceState(null, "", "/en/workspace/users?person=u3");
    render(<EmployeesView />);
    expect(await screen.findByRole("dialog", { name: "Max Schulz" })).toBeTruthy();
    expect(screen.getByText("Still uses the temporary password.")).toBeTruthy();
    expect(window.location.search).toBe("");
  });

  it("gives a new temporary password only after a second click and shows it once", async () => {
    api.resetPassword.mockResolvedValue({ ok: true });
    render(<EmployeesView />);
    const card = await openPerson("Jonas Weber");
    fireEvent.click(card.getByRole("button", { name: "New temporary password" }));
    expect(card.getByText(/signed out everywhere/)).toBeTruthy();
    expect(api.resetPassword).not.toHaveBeenCalled();
    fireEvent.click(card.getByRole("button", { name: "Create password" }));
    const shown = await card.findByTestId("temporary-password");
    expect(api.resetPassword).toHaveBeenCalledWith("u2", shown.textContent);
  });

  it("saves the size in GB, the addresses and AI", async () => {
    api.setQuota.mockResolvedValue({});
    api.setUserAi.mockResolvedValue({ ok: true });
    api.setAliases.mockResolvedValue({ aliases: ["sales@acme.de", "info@acme.de"] });
    render(<EmployeesView />);
    const card = await openPerson("Jonas Weber");
    fireEvent.change(card.getByLabelText("Mailbox size in GB"), { target: { value: "2.5" } });
    fireEvent.click(card.getByRole("button", { name: "Save size" }));
    await waitFor(() => expect(api.setQuota).toHaveBeenCalledWith("u2", 2560));
    expect(await card.findByText("Mailbox size saved.")).toBeTruthy();
    fireEvent.change(card.getByLabelText("Additional addresses"), { target: { value: "sales@acme.de, Info" } });
    fireEvent.click(card.getByRole("button", { name: "Save addresses" }));
    await waitFor(() => expect(api.setAliases).toHaveBeenCalledWith("u2", ["sales@acme.de", "info"]));
    await waitFor(() => expect((card.getByRole("switch", { name: "Can use AI" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(card.getByRole("switch", { name: "Can use AI" }));
    await waitFor(() => expect(api.setUserAi).toHaveBeenCalledWith("u2", true));
  });

  it("asks before blocking, and deletes only with the address typed", async () => {
    api.setUserStatus.mockResolvedValue({});
    api.deleteUser.mockResolvedValue({ ok: true });
    render(<EmployeesView />);
    const card = await openPerson("Jonas Weber");
    fireEvent.click(card.getByRole("button", { name: "Block" }));
    expect(api.setUserStatus).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(api.setUserStatus).toHaveBeenCalledWith("u2", "disabled"));
    await waitFor(() => expect((card.getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(card.getByRole("button", { name: "Delete" }));
    const ask = within(await screen.findByRole("dialog", { name: "Delete Jonas Weber for good?" }));
    fireEvent.change(ask.getByRole("textbox"), { target: { value: "jonas" } });
    expect((ask.getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(ask.getByRole("textbox"), { target: { value: "jonas@acme.de" } });
    await act(async () => void fireEvent.click(ask.getByRole("button", { name: "Delete" })));
    expect(api.deleteUser).toHaveBeenCalledWith("u2");
    expect(await screen.findByText("jonas@acme.de has been deleted.")).toBeTruthy();
  });

  it("offers no password, block or delete for oneself, and no unblock for a block by Xenaxio", async () => {
    api.users.mockResolvedValue({ users: [people[0], user("u6", "Tom Lang", { status: "disabled", blockedByOperator: true })], limits: { maxMailboxes: 25, mailboxQuotaBytes: 50 * GB } });
    render(<EmployeesView />);
    const own = await openPerson("Anna Berg");
    for (const name of ["New temporary password", "Block", "Delete"]) expect(own.queryByRole("button", { name })).toBeNull();
    fireEvent.click(own.getByRole("button", { name: "Close" }));
    const tom = await openPerson("Tom Lang");
    expect(tom.queryByRole("button", { name: "Unblock" })).toBeNull();
    expect(tom.getByText(/only Xenaxio can lift/)).toBeTruthy();
  });
});
