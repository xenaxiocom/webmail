import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let members: unknown[] = [];
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  mx: vi.fn(async (_method: string, path: string) => {
    calls.push(path);
    return { chunk: members };
  }),
}));

import { ChatClient, type Message, type RawEvent } from "../client";
import { chatBlocksOf } from "../format";
import { NOTE_MAX_AGE_MS, NOTE_TYPE, notesFor, withNotes } from "../notes";
import { timelineRows } from "../view";

const ROOM = "!support:acme.de";
const BOT = "@xenaxio.app.1a2b3c:acme.de";
const member = (user: string, membership = "join"): RawEvent => ({ event_id: `$m-${user}`, type: "m.room.member", sender: user, state_key: user, origin_server_ts: 1, content: { membership, displayname: "Botkontor" } });
const note = (over: Record<string, unknown> = {}, sender = BOT): RawEvent => ({
  type: NOTE_TYPE,
  sender,
  content: { v: 1, id: "n1", room_id: ROOM, ts: Date.now(), message: { msgtype: "m.text", body: "Nicht gesendet" }, ...over },
});

describe("messages of apps only this person sees (platform step 164, part B)", () => {
  let c: ChatClient;
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const give = async (...events: RawEvent[]) => {
    c.processSync({ next_batch: "s", to_device: { events } }, false);
    await settle();
    return c.rooms.get(ROOM)!.notes;
  };
  beforeEach(() => {
    calls.length = 0;
    members = [];
    c = new ChatClient();
    c.userId = "@max:acme.de";
    const hello: RawEvent = { event_id: "$1", type: "m.room.message", sender: BOT, origin_server_ts: 1000, content: { msgtype: "m.text", body: "Hallo" } };
    c.processSync({ next_batch: "s0", rooms: { join: { [ROOM]: { state: { events: [member(BOT)] }, timeline: { events: [hello], prev_batch: "p" } } } } }, true);
  });

  it("stands with its channel or thread, never among the messages, and goes with Dismiss", async () => {
    const room = c.rooms.get(ROOM)!;
    const last = room.lastTs;
    await give(note(), note(), note({ id: "n2", thread_root: "$1" }));
    expect(notesFor(room, null, Date.now()).map((n) => n.id)).toEqual(["n1"]);
    expect(notesFor(room, "$1", Date.now()).map((n) => n.id)).toEqual(["n2"]);
    expect(room.timeline.map((m) => m.id)).toEqual(["$1"]);
    expect([room.byId.has("n1"), room.lastTs, room.notifications]).toEqual([false, last, 0]);
    c.dismissNote(ROOM, "n1");
    expect(room.notes.map((n) => n.id)).toEqual(["n2"]);
    // An hour later it no longer shows.
    expect(notesFor(room, "$1", Date.now() + NOTE_MAX_AGE_MS + 1)).toEqual([]);
  });

  it("comes only from an app's bot of the own company that is in the channel", async () => {
    expect(await give(note({}, "@anna:acme.de"))).toEqual([]);
    expect(await give(note({ sender: BOT }, "@anna:acme.de"))).toEqual([]);
    expect(await give(note({}, "@xenaxio.app.1a2b3c:evil.de"))).toEqual([]);
    expect(await give(note({}, "@xenaxio.hook.1a2b3c:acme.de"))).toEqual([]);
    expect(await give(note({ room_id: "!other:acme.de" }))).toEqual([]);
    // Not known from the sync: the members are asked for once.
    const other = "@xenaxio.app.ffff:acme.de";
    expect(await give(note({}, other))).toEqual([]);
    expect(calls).toHaveLength(1);
    members = [member(other)];
    expect(await give(note({}, other))).toHaveLength(1);
  });

  it("refuses old and broken ones; a clock ahead counts as now", async () => {
    for (const bad of [{ v: 2 }, { id: "" }, { id: 5 }, { ts: "x" }, { ts: Date.now() - NOTE_MAX_AGE_MS - 1 }, { message: null }, { message: { body: 1 } }, { message: { body: "x".repeat(60_001) } }]) expect(await give(note(bad))).toEqual([]);
    const [n] = await give(note({ ts: Date.now() + 999_999_999 }));
    expect(n!.ts).toBeLessThanOrEqual(Date.now());
  });

  it("keeps link buttons only, and only the fields it knows", async () => {
    const blocks = { v: 1, blocks: [{ type: "html", html: "<b>Hallo</b>" }, { type: "actions", blockId: "b", buttons: [{ actionId: "go", text: "Los" }, { actionId: "web", text: "Konto", url: "https://x.example" }] }] };
    const [n] = await give(note({ message: { msgtype: "m.image", url: "mxc://x/y", body: "Hallo", "com.xenaxio.blocks": blocks } }));
    expect(Object.keys(n!.content).sort()).toEqual(["body", "com.xenaxio.blocks", "msgtype"]);
    expect(n!.content.msgtype).toBe("m.text");
    expect(chatBlocksOf(n!.content)!.flatMap((b) => (b.type === "actions" ? b.buttons.map((x) => x.text) : []))).toEqual(["Konto"]);
  });

  it("stands between the messages by time; the name shows again after it", () => {
    const base = new Date(2026, 11, 26, 12).getTime();
    const msg = (id: string, ts: number): Message => ({ id, roomId: ROOM, sender: "@anna:acme.de", ts, type: "m.room.message", content: { msgtype: "m.text", body: id }, edited: false, redacted: false, reactions: {} });
    const rows = timelineRows([msg("a", base), msg("b", base + 1000), msg("c", base + 3000)], {});
    const one = (id: string, ts: number) => ({ id, roomId: ROOM, threadRoot: null, sender: BOT, ts, content: {} });
    const out = withNotes(rows, [one("n", base + 2000), one("z", base + 9000)]);
    expect(out.map((r) => (r.kind === "message" ? r.message.id : r.kind === "note" ? r.note.id : r.kind))).toEqual(["day", "a", "b", "n", "c", "z"]);
    expect(out.map((r) => r.kind === "message" && r.continued)).toEqual([false, false, true, false, false, false]);
    expect(withNotes(rows, [])).toBe(rows);
  });
});
