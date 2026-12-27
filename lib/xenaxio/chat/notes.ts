// Platform step 164, part B: a message of an app that only this person sees
// (Slack's "ephemeral"), e.g. "this was not sent to the customer". It comes
// past the room (a to-device message) and lives only here: gone after a
// reload, never counted as unread, not in the search, not for colleagues.
import type { RawEvent, Room } from "./client";
import { type ChatBlock, chatBlocksOf } from "./format";
import type { TimelineRow } from "./view";

export const NOTE_TYPE = "com.xenaxio.app.ephemeral";
/** Older ones are not shown (they waited for a person who was away). */
export const NOTE_MAX_AGE_MS = 3600_000;
const MAX_PER_ROOM = 50;

export interface AppNote {
  id: string;
  roomId: string;
  threadRoot: string | null;
  sender: string;
  ts: number;
  /** An m.text message's content, only the fields we know. */
  content: Record<string, unknown>;
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

/** Bots of apps on this person's own server: the platform alone makes them, and the server sets the sender. */
function isOwnAppBot(sender: string, me: string): boolean {
  return /^@xenaxio\.app\.[0-9a-f]+:/.test(sender) && sender.slice(sender.indexOf(":")) === me.slice(me.indexOf(":"));
}

/** Only link buttons: the message is not on the server, so there is nothing to check a click against. */
function linksOnly(blocks: ChatBlock[]): ChatBlock[] {
  return blocks.map((b) => (b.type === "actions" ? { ...b, buttons: b.buttons.filter((x) => x.url) } : b)).filter((b) => b.type !== "actions" || b.buttons.length > 0);
}

/** The message, checked field by field; null when it is not one for `me` or too old. */
export function noteOf(ev: RawEvent, me: string, now: number): AppNote | null {
  if (ev.type !== NOTE_TYPE || typeof ev.sender !== "string" || !isOwnAppBot(ev.sender, me)) return null;
  const c = ev.content ?? {};
  const id = str(c.id, 64);
  const roomId = str(c.room_id, 255);
  const message = (c.message && typeof c.message === "object" ? c.message : {}) as Record<string, unknown>;
  const body = str(message.body, 60_000);
  if (c.v !== 1 || !id || !roomId || !body || typeof c.ts !== "number" || !(now - c.ts < NOTE_MAX_AGE_MS)) return null;
  const html = message.format === "org.matrix.custom.html" ? str(message.formatted_body, 60_000) : null;
  const blocks = chatBlocksOf(message);
  return {
    id,
    roomId,
    threadRoot: str(c.thread_root, 255),
    sender: ev.sender,
    // A clock that is ahead must not keep it at the end for ever.
    ts: Math.min(c.ts, now),
    content: {
      msgtype: "m.text",
      body,
      ...(html ? { format: "org.matrix.custom.html", formatted_body: html } : {}),
      ...(blocks ? { "com.xenaxio.blocks": { v: 1, blocks: linksOnly(blocks) } } : {}),
    },
  };
}

/** Keeps a note with its room, once. */
export function addNote(room: Pick<Room, "notes">, note: AppNote): void {
  if (room.notes.some((n) => n.id === note.id && n.sender === note.sender)) return;
  room.notes = [...room.notes, note].sort((a, b) => a.ts - b.ts).slice(-MAX_PER_ROOM);
}

/** The notes of a channel (`threadRoot` null) or of one thread that still show. */
export function notesFor(room: Pick<Room, "notes">, threadRoot: string | null, now: number): AppNote[] {
  return room.notes.filter((n) => n.threadRoot === threadRoot && now - n.ts < NOTE_MAX_AGE_MS);
}

export type NoteRow = TimelineRow | { kind: "note"; key: string; note: AppNote };

/** Puts the notes between the messages, each after the last message that is not younger. */
export function withNotes(rows: TimelineRow[], notes: AppNote[]): NoteRow[] {
  if (!notes.length) return rows;
  const out: NoteRow[] = [...rows];
  for (const note of notes) {
    let at = out.length;
    while (at > 0) {
      const row = out[at - 1]!;
      if (row.kind === "note" ? row.note.ts <= note.ts : row.kind === "message" && row.message.ts <= note.ts) break;
      at--;
    }
    out.splice(at, 0, { kind: "note", key: `note-${note.id}`, note });
    // The name shows again under a note.
    const next = out[at + 1];
    if (next?.kind === "message" && next.continued) out[at + 1] = { ...next, continued: false };
  }
  return out;
}
