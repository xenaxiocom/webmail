"use client";

// Platform step 164, part B: a message of an app that only this person sees,
// as in Slack: on a muted background, "Only visible to you", "Dismiss".
import { IconEye } from "@tabler/icons-react";
import type { ChatClient, Message, Room } from "@/lib/xenaxio/chat/client";
import type { AppNote } from "@/lib/xenaxio/chat/notes";
import { useChatStore } from "@/lib/xenaxio/chat/store";
import { useXT } from "@/lib/xenaxio/i18n";
import { PersonAvatar, useChatTime } from "./common";
import { Body } from "./message";

export function AppNoteRow({ note, room, client }: { note: AppNote; room: Room; client: ChatClient }) {
  const t = useXT();
  const { time, full } = useChatTime();
  const setPanel = useChatStore((s) => s.setPanel);
  const author = client.displayName(note.sender, room);
  const message: Message = { id: `note-${note.id}`, roomId: note.roomId, sender: note.sender, ts: note.ts, type: "m.room.message", content: note.content, edited: false, redacted: false, reactions: {} };
  return (
    <div className="mx-3 my-1 flex gap-2 rounded-md bg-muted/60 px-2 py-2" data-app-note={note.id}>
      <div className="w-9 shrink-0">
        <PersonAvatar userId={note.sender} name={author} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-bold">{author}</span>
          <span className="rounded bg-muted px-1 text-[0.625rem] font-semibold uppercase text-muted-foreground">{t("chat.app")}</span>
          <span className="text-xs text-muted-foreground tabular-nums" title={full(note.ts)}>
            {time(note.ts)}
          </span>
        </div>
        <Body message={message} me={client.userId} onMention={(userId) => setPanel({ kind: "profile", userId })} note />
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <IconEye size={14} aria-hidden />
          <span>{t("chat.note_only_you")}</span>
          <span aria-hidden>·</span>
          <button type="button" onClick={() => client.dismissNote(note.roomId, note.id)} className="rounded font-medium text-primary hover:underline">
            {t("chat.note_dismiss")}
          </button>
        </div>
      </div>
    </div>
  );
}
