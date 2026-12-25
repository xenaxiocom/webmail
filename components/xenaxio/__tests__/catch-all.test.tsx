// Step 161: the admin allows programs to send from any address of the domain.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ catchAll: vi.fn(), setCatchAll: vi.fn(), users: vi.fn(), sharedMailboxes: vi.fn() }));
const words = vi.hoisted(() => (key: string) => key);
vi.mock("@/lib/xenaxio/api", async (load) => ({ ...(await load<Record<string, unknown>>()), xenaxio: api }));
vi.mock("@/lib/xenaxio/i18n", () => ({ useXT: () => words }));

import { CatchAllSettings } from "@/components/xenaxio/catch-all";

const info = { sharedMailboxId: "s1", email: "agents@firma.de", displayName: "Agents" };

describe("step 161: send from any address of the domain", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.users.mockResolvedValue({ users: [{ id: "u1", email: "max@firma.de", displayName: "Max", role: "admin", status: "active" }] });
    api.sharedMailboxes.mockResolvedValue({ sharedMailboxes: [{ id: "s1", email: "agents@firma.de", displayName: "Agents" }] });
  });

  it("is offered only with a catch-all mailbox and keeps that mailbox", async () => {
    api.catchAll.mockResolvedValue({ catchAll: { ...info, sendAs: false } });
    api.setCatchAll.mockResolvedValue({ catchAll: { ...info, sendAs: true } });
    render(<CatchAllSettings domain="firma.de" domainId="d1" />);
    const box = await screen.findByRole("checkbox", { name: /catchall_send/ });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(box).toBeChecked());
    expect(api.setCatchAll).toHaveBeenCalledWith({ sharedMailboxId: "s1" }, "d1", true);
  });

  it("is not shown while unknown addresses are refused", async () => {
    api.catchAll.mockResolvedValue({ catchAll: null });
    render(<CatchAllSettings domain="firma.de" domainId="d1" />);
    await screen.findByRole("checkbox", { name: /catchall_toggle/ });
    expect(screen.queryByRole("checkbox", { name: /catchall_send/ })).toBeNull();
  });
});
