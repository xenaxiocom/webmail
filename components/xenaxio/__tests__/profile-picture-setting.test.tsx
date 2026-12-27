import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useLocale: () => "de" }));
vi.mock("@/lib/xenaxio/bff", async (orig) => ({ ...(await orig<typeof import("@/lib/xenaxio/bff")>()), XENAXIO_BFF: true }));

import { useXenaxioMeStore } from "@/lib/xenaxio/me-store";
import { ProfilePictureSetting } from "../profile-picture-setting";

describe("step 41: profile picture in Settings → Account", () => {
  it("shows the own picture with change and remove", () => {
    useXenaxioMeStore.setState({
      me: {
        user: { id: "u1", email: "anna@acme.de", displayName: "Anna", role: "user", mustChangePassword: false },
        tenant: { id: "t1", name: "Acme", status: "active" },
        edition: "cloud",
        avatarUrl: "/api/avatars/u1?v=a",
      },
      loadedAt: Date.now(),
    });
    render(<ProfilePictureSetting />);
    expect(screen.getByText("Profilbild")).toBeTruthy();
    expect(screen.getByAltText("Profilbild von Anna").getAttribute("src")).toBe("/api/avatars/u1?v=a");
    expect(screen.getByText("Foto ändern")).toBeTruthy();
    expect(screen.getByText("Entfernen")).toBeTruthy();
  });

  const signIn = (kind: "mailbox" | "chat") =>
    useXenaxioMeStore.setState({
      me: {
        user: { id: "u1", email: "anna@acme.de", displayName: "Anna", role: "user", mustChangePassword: false, kind },
        tenant: { id: "t1", name: "Acme", status: "active" },
        edition: "cloud",
        avatarUrl: null,
      },
      loadedAt: Date.now(),
    });

  it("step 165: says how recipients in Gmail get to see a picture, with the own address", () => {
    signIn("mailbox");
    render(<ProfilePictureSetting />);
    const hint = screen.getByTestId("picture-outside-hint");
    expect(hint.hasAttribute("open")).toBe(false);
    expect(hint.textContent).toContain("anna@acme.de");
    expect(hint.querySelector("a")?.getAttribute("href")).toBe("https://accounts.google.com/signup");
    expect(hint.querySelector("a")?.getAttribute("rel")).toContain("noreferrer");
  });

  it("step 165: no hint for a person without a mailbox", () => {
    signIn("chat");
    render(<ProfilePictureSetting />);
    expect(screen.queryByTestId("picture-outside-hint")).toBeNull();
  });
});
