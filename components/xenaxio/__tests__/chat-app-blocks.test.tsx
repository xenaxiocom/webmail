import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { XenaxioApiError, xenaxio } from "@/lib/xenaxio/api";
import { chatBlocksOf } from "@/lib/xenaxio/chat/format";
import { AppBlocks, actionErrorKey } from "../chat/app-blocks";
import { ChatAppsAdmin, ROOMS_API_DOCS } from "../chat/apps-admin";

const content = {
  "com.xenaxio.blocks": {
    v: 1,
    blocks: [
      { type: "html", html: "<b>Neue Anfrage</b><script>alert(1)</script>" },
      {
        type: "actions",
        blockId: "b1",
        buttons: [
          { actionId: "accept", text: "Übernehmen", value: "c1", style: "primary" },
          { actionId: "open", text: "Im CRM öffnen", url: "https://crm.example/c1" },
        ],
      },
    ],
  },
};

describe("buttons of apps (step 156, part D)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the HTML cleaned, a link button and a button that asks the app", async () => {
    const action = vi.spyOn(xenaxio, "chatAppAction").mockResolvedValue({ ok: true } as never);
    const { container } = render(<AppBlocks blocks={chatBlocksOf(content)!} roomId="!r:acme.de" eventId="$e1" channels={[]} />);
    expect(container.querySelector("b")?.textContent).toBe("Neue Anfrage");
    expect(container.querySelector("script")).toBeNull();
    const link = screen.getByRole("link", { name: /Im CRM öffnen/ });
    expect(link.getAttribute("href")).toBe("https://crm.example/c1");
    expect(link.getAttribute("target")).toBe("_blank");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    });
    expect(action).toHaveBeenCalledWith({ roomId: "!r:acme.de", eventId: "$e1", blockId: "b1", actionId: "accept" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why a click did not reach the app", async () => {
    vi.spyOn(xenaxio, "chatAppAction").mockRejectedValue(new XenaxioApiError(504, "chat_app_action_timeout"));
    render(<AppBlocks blocks={chatBlocksOf(content)!} roomId="!r:acme.de" eventId="$e1" channels={[]} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("The app did not answer in time.");
  });

  it("a message not yet sent cannot be clicked", () => {
    render(<AppBlocks blocks={chatBlocksOf(content)!} roomId="!r:acme.de" eventId="~local1" channels={[]} />);
    expect((screen.getByRole("button", { name: "Übernehmen" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("maps the platform's codes", () => {
    expect(actionErrorKey(new XenaxioApiError(409, "chat_app_no_interactivity"))).toBe("chat.app_action_off");
    expect(actionErrorKey(new XenaxioApiError(404, "chat_app_action_not_found"))).toBe("chat.app_action_gone");
    expect(actionErrorKey(new XenaxioApiError(502, "chat_app_action_failed"))).toBe("chat.app_action_failed");
    expect(actionErrorKey(new Error("offline"))).toBe("chat.app_action_failed");
  });
});

describe("the admin's apps (step 156, part F)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("links the Rooms API documentation in the language of the interface", async () => {
    vi.spyOn(xenaxio, "chatApps").mockResolvedValue({ apps: [], api: "https://app.xenaxio.com/api/slack/" });
    render(<ChatAppsAdmin />);
    const docs = screen.getByRole("link", { name: /Rooms API documentation/ });
    expect(docs.getAttribute("href")).toBe(ROOMS_API_DOCS.en);
    expect(docs.getAttribute("target")).toBe("_blank");
    expect(await screen.findByText("No apps yet.")).toBeTruthy();
  });
});
