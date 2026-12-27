import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatClient, Room } from "@/lib/xenaxio/chat/client";
import type { AppNote } from "@/lib/xenaxio/chat/notes";
import { ChatDialogsProvider } from "../chat/dialogs";
import { MessageList } from "../chat/message-list";

const ROOM = "!r:firma.de";
const BOT = "@xenaxio.app.1a2b:firma.de";

describe("a message only this person sees (platform step 164, part B)", () => {
  it("shows in the channel with who sees it, cleaned, without message actions, and is dismissed", () => {
    const note: AppNote = {
      id: "n1",
      roomId: ROOM,
      threadRoot: null,
      sender: BOT,
      ts: Date.now(),
      content: {
        msgtype: "m.text",
        body: "Nicht gesendet https://x.example",
        "com.xenaxio.blocks": { v: 1, blocks: [{ type: "html", html: "<b>Nicht gesendet</b><script>alert(1)</script>" }, { type: "actions", blockId: "b", buttons: [{ actionId: "l", text: "Connect", url: "https://x.example/link" }] }] },
      },
    };
    const room = { id: ROOM, pinned: [], notes: [note, { ...note, id: "n2", threadRoot: "$t", content: { msgtype: "m.text", body: "im Thread" } }], atStart: true, readUpTo: null, notifications: 0, markedUnread: null } as unknown as Room;
    const client = { userId: "@max:firma.de", saved: [], displayName: () => "Botkontor", markRead: vi.fn(async () => undefined), loadOlder: vi.fn(async () => undefined), dismissNote: vi.fn() } as unknown as ChatClient;
    const { container } = render(
      <ChatDialogsProvider>
        <MessageList room={room} client={client} messages={[]} />
      </ChatDialogsProvider>,
    );
    expect(container.querySelectorAll("[data-app-note]")).toHaveLength(1);
    expect(screen.getByText("Only visible to you")).toBeTruthy();
    expect(screen.getByText("Botkontor")).toBeTruthy();
    expect(container.querySelector("b")?.textContent).toBe("Nicht gesendet");
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByRole("link", { name: /Connect/ }).getAttribute("href")).toBe("https://x.example/link");
    expect(screen.queryByRole("button", { name: "Reply in thread" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(client.dismissNote).toHaveBeenCalledWith(ROOM, "n1");
  });
});
