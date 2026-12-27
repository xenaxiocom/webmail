"use client";

// Step 43, part B: one message as Slack shows it — avatar and name on the
// first of a group, text with mentions, files, reactions, the thread line and
// a toolbar on hover.
import { IconBookmark, IconBookmarkFilled, IconDots, IconDownload, IconMessageCircle, IconMoodPlus, IconPin } from "@tabler/icons-react";
import { useLocale } from "next-intl";
import { useCallback, useState } from "react";
import { mediaUrl } from "@/lib/xenaxio/chat/api";
import type { ChatClient, Message, Room } from "@/lib/xenaxio/chat/client";
import { BY_FIELD, isPlatformAccount, serverOfUser } from "@/lib/xenaxio/chat/client";
import { reportMessage } from "@/lib/xenaxio/chat/api";
import { isJumboEmoji } from "@/lib/xenaxio/chat/emoji";
import { appOf, chatBlocksOf, firstLink, forwardedOf, forwardParts, isAppSender, messageHtml, mentionsUser, plainPreview, sharedEmailOf, textContent } from "@/lib/xenaxio/chat/format";
import { AppBlocks } from "./app-blocks";
import { useChatDialogs } from "./dialogs";
import { useChatStore } from "@/lib/xenaxio/chat/store";
import { useXT } from "@/lib/xenaxio/i18n";
import { toast } from "@/stores/toast-store";
import { cn } from "@/lib/utils";
import { formatSize, messageLink, PersonAvatar, useChatLinkClick, useChatTime, useDisplayName } from "./common";
import { EmailCard } from "./email-card";
import { EmojiGlyph, EmojiPicker, quickReactions } from "./emoji-picker";
import { type MessageAction, MessageSheet, useLongPress } from "./message-sheet";
import { RichHtml, SnippetCard } from "./code";
import { LinkPreviewCard } from "./link-preview";
import { ForwardDialog, ForwardedFrom } from "./forward";
import { EditHistory } from "./edit-history";
import { TimePicker } from "./later";
import { PollCard } from "./poll";
import { isPollStart } from "@/lib/xenaxio/chat/poll";
import { useChatLater } from "@/lib/xenaxio/chat/later";
import { SnippetDialog } from "./snippet-dialog";
import { PostDialog } from "./post-dialog";
import { postOf } from "@/lib/xenaxio/chat/extras";
import { snippetContent, snippetOf } from "@/lib/xenaxio/chat/snippet";
import { BACKGROUND_TYPE, backgroundCodeOf, backgroundImageOf } from "@/lib/xenaxio/chat/room-background";
import { findBackground } from "@/lib/xenaxio/backgrounds";
import { ImageViewer } from "./image-viewer";
import { CallCard } from "@/components/xenaxio/meet/call";
import { callOf } from "@/lib/xenaxio/meet-call";
import { voiceOf } from "@/lib/xenaxio/chat/voice";
import { VoiceMessage } from "./voice-message";
import { MessageTranslation, useTranslateAction } from "./translation";

interface Props {
  message: Message;
  room: Room;
  client: ChatClient;
  continued: boolean;
  inThread?: boolean;
  highlighted?: boolean;
}

function SystemLine({ message, room }: { message: Message; room: Room }) {
  const t = useXT();
  const name = useDisplayName();
  const { time } = useChatTime();
  // Step 63: a change the platform made for a company admin names the admin.
  const by = isPlatformAccount(message.sender) && typeof message.content[BY_FIELD] === "string" ? (message.content[BY_FIELD] as string) : null;
  const who = by ? t("chat.by_admin", { name: name(by) }) : name(message.type === "m.room.member" ? (message.stateKey ?? message.sender) : message.sender);
  let text = "";
  if (message.type === "m.room.member") text = t(message.content.membership === "join" ? "chat.joined" : "chat.left", { name: who });
  else if (message.type === "m.room.name") text = t("chat.renamed", { name: who, value: String(message.content.name ?? "") });
  else if (message.type === "m.room.topic") text = t("chat.topic_changed", { name: who, value: String(message.content.topic ?? "") });
  else if (message.type === BACKGROUND_TYPE) {
    // Step 109: a background this client does not know reads as a change without its name.
    const bg = findBackground(backgroundCodeOf(message.content));
    text = backgroundImageOf(message.content) ? t("chat.background_image_set", { name: who }) : bg ? t("chat.background_changed", { name: who, value: t(`background.names.${bg.name}`) }) : backgroundCodeOf(message.content) ? t("chat.background_changed_other", { name: who }) : t("chat.background_removed", { name: who });
  } else text = t(message.content.archived === false ? "chat.restored_event" : "chat.archived_event", { name: who });
  return (
    <div className="flex items-baseline gap-2 px-5 py-1 text-xs text-muted-foreground" data-room={room.id}>
      <span className="w-9 shrink-0 text-right tabular-nums">{time(message.ts)}</span>
      <span>{text}</span>
    </div>
  );
}

export function Attachment({ content }: { content: Record<string, unknown> }) {
  const t = useXT();
  const [viewing, setViewing] = useState(false);
  const closeViewer = useCallback(() => setViewing(false), []);
  const info = (content.info ?? {}) as { w?: number; h?: number; size?: number; mimetype?: string };
  const name = String(content.filename ?? content.body ?? t("chat.file"));
  const url = typeof content.url === "string" ? content.url : null;
  const download = mediaUrl(url, { filename: name });
  if (content.msgtype === "m.image" && url) {
    const w = info.w ?? 320;
    const h = info.h ?? 240;
    const scale = Math.min(1, 360 / w, 300 / h);
    return (
      <>
        <a
          href={download ?? "#"}
          className="block mt-1 w-fit"
          onClick={(e) => {
            // A plain click opens the viewer; Ctrl/Cmd-click still opens a tab.
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            setViewing(true);
          }}
        >
          {/* Thumbnails come from the chat server through the platform (cookie). */}
          <img
            src={mediaUrl(url, { thumbnail: { width: 720, height: 600 } }) ?? ""}
            alt={name}
            width={Math.round(w * scale)}
            height={Math.round(h * scale)}
            loading="lazy"
            className="rounded-md border border-border object-cover bg-muted max-w-full"
          />
        </a>
        {viewing && download && <ImageViewer src={download} name={name} download={download} onClose={closeViewer} />}
      </>
    );
  }
  // Played from the address without the file name: behind Cloudflare an address
  // ending in ".mp4" loses the byte ranges Safari needs and the video stays black.
  const stream = mediaUrl(url);
  if ((content.msgtype === "m.video" || content.msgtype === "m.audio") && download && stream) {
    return (
      <div className="mt-1 w-fit max-w-sm">
        {content.msgtype === "m.video" ? (
          <video controls playsInline preload="metadata" src={stream} className="max-w-full rounded-md border border-border" />
        ) : (
          <audio controls preload="metadata" src={stream} />
        )}
        <a href={download} download={name} className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground hover:underline">
          <IconDownload size={14} className="shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{name}</span>
          <span className="shrink-0">
            {info.size ? `· ${formatSize(info.size)} ` : ""}· {t("chat.download")}
          </span>
        </a>
      </div>
    );
  }
  return (
    <a href={download ?? "#"} target="_blank" rel="noopener noreferrer" className="mt-1 flex w-fit max-w-sm items-center gap-3 rounded-md border border-border px-3 py-2 hover:bg-accent">
      <span className="text-xl">📎</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted-foreground">
          {formatSize(info.size)} · {t("chat.download")}
        </span>
      </span>
    </a>
  );
}

/** `note`: a message that is not in the room (app-note.tsx) — no translation, no preview of its links. */
export function Body({ message, me, onMention, onEditSnippet, onHistory, note }: { message: Message; me: string; onMention: (userId: string) => void; onEditSnippet?: () => void; onHistory?: () => void; note?: boolean }) {
  const t = useXT();
  const name = useDisplayName();
  const dm = useChatStore((s) => s.client?.rooms.get(message.roomId)?.kind === "dm");
  // Step 99: "#name" of a channel is a link (also in plain text from other clients).
  const chat = useChatStore((s) => s.client);
  const channels = chat?.channelRefs() ?? [];
  const onLink = useChatLinkClick();
  if (message.redacted) return <div className="text-sm italic text-muted-foreground">{t("chat.deleted")}</div>;
  const c = message.content;
  // Step 99, part A: a code snippet (in the message or, when large, in a file).
  const snippet = snippetOf(c);
  if (snippet) return <SnippetCard snippet={snippet} onEdit={snippet.code !== null && message.sender === me ? onEditSnippet : undefined} />;
  // Step 99, part E: a forwarded message — the note, where it comes from, then the file or the quote.
  const forwarded = forwardedOf(c);
  if (forwarded) {
    const { note, text } = forwardParts(c);
    const media = c.msgtype === "m.image" || c.msgtype === "m.file" || c.msgtype === "m.video" || c.msgtype === "m.audio";
    return (
      <div className="text-sm" onClick={onLink}>
        {note && <RichHtml html={messageHtml({ body: note }, channels)} />}
        <ForwardedFrom source={forwarded} />
        {voiceOf(c) ? (
          <VoiceMessage content={c} roomId={message.roomId} eventId={message.id} ts={message.ts} />
        ) : media ? (
          <Attachment content={c} />
        ) : (
          <div className="mt-1 border-l-4 border-border pl-3 text-foreground/90">
            <RichHtml html={messageHtml({ body: text }, channels)} />
          </div>
        )}
        {message.edited && <span className="ml-1 text-xs text-muted-foreground">{t("chat.edited")}</span>}
      </div>
    );
  }
  // Step 139: a voice message plays inline and shows its transcript.
  if (voiceOf(c)) {
    return (
      <>
        <VoiceMessage content={c} roomId={message.roomId} eventId={message.id} ts={message.ts} />
        {/* Step 140: the transcript in the interface language. */}
        <MessageTranslation message={message} />
      </>
    );
  }
  if (c.msgtype === "m.image" || c.msgtype === "m.file" || c.msgtype === "m.video" || c.msgtype === "m.audio") return <Attachment content={c} />;
  // Step 78, part D: a call in the room: its card, live.
  const call = callOf(c);
  if (call) return <CallCard code={call.code} roomId={message.roomId} title="" dm={dm} mine={message.sender === me} />;
  // An e-mail shared into the chat: what the person wrote, then the card.
  const email = sharedEmailOf(c);
  // Step 156, part D: an app's message with buttons shows its blocks instead of the HTML.
  const blocks = !email && isAppSender(message.sender) ? chatBlocksOf(c) : null;
  const html = blocks ? "" : email ? (email.note ? messageHtml({ body: email.note }, channels) : "") : messageHtml(c, channels);
  // Step 99, part E: the first outside link gets a preview.
  const link = !note && !email && c.msgtype === "m.text" && typeof c.body === "string" ? firstLink(c.body, typeof window === "undefined" ? null : window.location.origin) : null;
  // Step 87: a few emoji alone are shown large.
  const jumbo = !email && c.msgtype === "m.text" && typeof c.body === "string" && isJumboEmoji(c.body);
  return (
    <div
      className={cn(
        "chat-body text-sm leading-relaxed break-words [&_a[href]]:text-primary [&_a[href]]:underline-offset-2 hover:[&_a[href]]:underline",
        "[&_img.chat-emoji]:inline-block [&_img.chat-emoji]:h-5 [&_img.chat-emoji]:w-5 [&_img.chat-emoji]:align-text-bottom [&_img.chat-emoji]:object-contain",
        "[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.85em] [&_pre]:my-1 [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-2 [&_pre]:overflow-x-auto [&_pre_code]:bg-transparent [&_pre_code]:p-0",
        "[&_blockquote]:border-l-4 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5",
        "[&_.chat-mention]:rounded [&_.chat-mention]:bg-primary/10 [&_.chat-mention]:px-0.5 [&_.chat-mention]:text-primary [&_.chat-mention]:cursor-pointer [&_.chat-mention]:font-medium",
        "[&_.chat-channel]:rounded [&_.chat-channel]:bg-primary/10 [&_.chat-channel]:px-0.5 [&_.chat-channel]:text-primary [&_.chat-channel]:cursor-pointer [&_.chat-channel]:font-medium hover:[&_.chat-channel]:underline",
        mentionsUser(c, me) && "[&_.chat-mention]:bg-amber-200/60 dark:[&_.chat-mention]:bg-amber-500/30",
        c.msgtype === "m.emote" && "italic",
        jumbo && "text-4xl leading-tight",
      )}
      onClick={(e) => {
        const el = (e.target as HTMLElement).closest("[data-mention]");
        if (el) onMention(el.getAttribute("data-mention") as string);
        else onLink(e);
      }}
    >
      {c.msgtype === "m.emote" && <span>* {name(message.sender)} </span>}
      {blocks ? <AppBlocks blocks={blocks} roomId={message.roomId} eventId={message.id} channels={channels} /> : html && <RichHtml html={html} />}
      {message.edited && (
        // Step 99, part E: the earlier versions.
        <button type="button" onClick={onHistory} className="ml-1 text-xs text-muted-foreground hover:underline" title={t("chat.edit_history")}>
          {t("chat.edited")}
        </button>
      )}
      {/* Step 140: the message in the interface language, under the original. */}
      {!email && !note && <MessageTranslation message={message} />}
      {email && <EmailCard email={email} />}
      {link && <LinkPreviewCard url={link} />}
    </div>
  );
}

function Reactions({ message, client }: { message: Message; client: ChatClient }) {
  const name = useDisplayName();
  const t = useXT();
  const entries = Object.entries(message.reactions);
  const [picker, setPicker] = useState(false);
  if (!entries.length) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {entries.map(([key, who]) => {
        const mine = who.includes(client.userId);
        return (
          <button
            key={key}
            type="button"
            title={t("chat.reacted", { names: who.map((u) => (u === client.userId ? t("chat.you") : name(u))).join(", "), emoji: key })}
            onClick={() => void client.toggleReaction(message.roomId, message.id, key).catch(() => toast.error(t("chat.error")))}
            className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs", mine ? "border-primary bg-primary/10 text-primary" : "border-border bg-muted/50 hover:border-foreground/30")}
          >
            <EmojiGlyph emoji={key} size={16} />
            <span className="tabular-nums">{who.length}</span>
          </button>
        );
      })}
      <span className="relative">
        <button type="button" aria-label={t("chat.react")} onClick={() => setPicker(true)} className="inline-flex h-6 w-7 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground">
          <IconMoodPlus size={14} />
        </button>
        {picker && (
          <EmojiPicker
            className="absolute bottom-8 left-0"
            onClose={() => setPicker(false)}
            onPick={(e) => {
              setPicker(false);
              void client.toggleReaction(message.roomId, message.id, e);
            }}
          />
        )}
      </span>
    </div>
  );
}

function ThreadLine({ message }: { message: Message }) {
  const t = useXT();
  const { relative } = useChatTime();
  const name = useDisplayName();
  const setPanel = useChatStore((s) => s.setPanel);
  const thread = message.thread;
  if (!thread?.count) return null;
  return (
    <button
      type="button"
      onClick={() => setPanel({ kind: "thread", roomId: message.roomId, rootId: message.id })}
      className="mt-1 flex items-center gap-2 rounded-md border border-transparent px-1 py-0.5 text-xs hover:border-border hover:bg-background"
    >
      <span className="flex -space-x-1">
        {thread.participants.slice(0, 3).map((u) => (
          <PersonAvatar key={u} userId={u} name={name(u)} size="sm" className="scale-75" />
        ))}
      </span>
      <span className="font-semibold text-primary">{thread.count === 1 ? t("chat.reply_one") : t("chat.replies", { count: thread.count })}</span>
      {thread.latestTs > 0 && <span className="text-muted-foreground">{t("chat.last_reply", { time: relative(thread.latestTs) })}</span>}
    </button>
  );
}

function Editor({ message, client, onDone }: { message: Message; client: ChatClient; onDone: () => void }) {
  const t = useXT();
  const colleagues = useChatStore((s) => s.colleagues);
  const [text, setText] = useState(String(message.content.body ?? ""));
  const save = async () => {
    const body = text.trim();
    if (!body || body === message.content.body) return onDone();
    const mentions = [...colleagues.values()].map((c) => ({ userId: c.address, displayName: c.displayName }));
    try {
      await client.edit(message.roomId, message.id, textContent(body, mentions, client.channelRefs()));
    } catch {
      toast.error(t("chat.error"));
    }
    onDone();
  };
  return (
    <div className="mt-1 rounded-md border border-ring bg-background p-2">
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(8, text.split("\n").length + 1)}
        className="w-full resize-none bg-transparent text-sm focus:outline-none"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void save();
          }
          if (e.key === "Escape") onDone();
        }}
      />
      <div className="mt-1 flex justify-end gap-2">
        <button type="button" onClick={onDone} className="h-7 rounded-md px-3 text-xs hover:bg-accent">
          {t("chat.cancel")}
        </button>
        <button type="button" onClick={() => void save()} className="h-7 rounded-md bg-primary px-3 text-xs text-primary-foreground">
          {t("chat.save_edit")}
        </button>
      </div>
    </div>
  );
}

/**
 * What can be done with a message. The hover toolbar shows the thread and
 * "save" as buttons and the rest in "⋯"; the sheet on phones (step 99) shows all.
 */
function useMessageActions({
  message,
  room,
  client,
  inThread,
  saved,
  onEdit,
  onReport,
  onForward,
  onRemind,
}: {
  message: Message;
  room: Room;
  client: ChatClient;
  inThread?: boolean;
  saved: boolean;
  onEdit: () => void;
  onReport: () => Promise<void>;
  onForward: () => void;
  onRemind: () => void;
}): MessageAction[] {
  const real = !message.id.startsWith("~");
  const t = useXT();
  const locale = useLocale();
  const setPanel = useChatStore((s) => s.setPanel);
  const mine = message.sender === client.userId;
  const textual = !message.redacted && (message.content.msgtype === "m.text" || message.content.msgtype === "m.emote");
  const pinned = room.pinned.includes(message.id);
  const run = (job: () => Promise<unknown> | void) => () => void Promise.resolve(job()).catch(() => toast.error(t("chat.error")));
  // Step 140: in the interface language (not for languages the person understands).
  const translate = useTranslateAction(message);
  const actions: (MessageAction | false)[] = [
    !inThread && { key: "thread", label: t("chat.reply_in_thread"), run: () => setPanel({ kind: "thread", roomId: room.id, rootId: message.id }) },
    mine && textual && !forwardedOf(message.content) && { key: "edit", label: t("chat.edit"), run: onEdit },
    { key: "save", label: saved ? t("chat.unsave") : t("chat.save"), run: run(() => client.setSaved(room.id, message.id, !saved)) },
    // Step 99, part E2: Slack's "Remind me about this".
    real && !message.redacted && { key: "remind", label: t("chat.remind"), run: onRemind },
    // Step 99, part E: forward to another channel or person (Slack's "Share message").
    !message.redacted && { key: "forward", label: t("chat.forward"), run: onForward },
    // Step 99, part E: Slack's "mark unread" (also Alt+click on the message).
    !inThread && { key: "unread", label: t("chat.mark_unread_from"), run: run(() => client.markUnread(room.id, message.id)) },
    client.can(room, "pin") && !message.redacted && { key: "pin", label: pinned ? t("chat.unpin") : t("chat.pin"), run: run(() => client.setPinned(room.id, message.id, !pinned)) },
    {
      key: "link",
      label: t("chat.copy_link"),
      run: run(async () => {
        await navigator.clipboard.writeText(messageLink(locale, room.id, message.id));
        toast.success(t("chat.copied"));
      }),
    },
    !!translate && { key: "translate", label: translate.label, run: translate.run },
    textual && {
      key: "text",
      label: t("chat.copy_text"),
      run: run(async () => {
        await navigator.clipboard.writeText(snippetOf(message.content)?.code ?? String(message.content.body ?? ""));
        toast.success(t("chat.copied"));
      }),
    },
    !mine && !message.redacted && { key: "report", label: t("chat.report"), run: run(onReport) },
    (mine || client.can(room, "redact")) &&
      !message.redacted && {
        key: "delete",
        label: t("chat.delete"),
        destructive: true,
        run: run(async () => {
          if (window.confirm(t("chat.delete_confirm"))) await client.remove(room.id, message.id);
        }),
      },
  ];
  return actions.filter((a): a is MessageAction => !!a);
}

function MoreMenu({ actions, onClose }: { actions: MessageAction[]; onClose: () => void }) {
  const item = "block w-full px-3 py-1.5 text-left text-sm hover:bg-accent";
  return (
    <div className="absolute right-0 top-8 z-40 w-52 rounded-md border border-border bg-popover py-1 shadow-lg" onMouseLeave={onClose}>
      {actions
        .filter((a) => a.key !== "thread" && a.key !== "save")
        .map((a) => (
          <button
            key={a.key}
            type="button"
            className={cn(item, a.destructive && "text-destructive")}
            onClick={() => {
              onClose();
              a.run();
            }}
          >
            {a.label}
          </button>
        ))}
    </div>
  );
}

// Not memoised: the client updates messages in place (edits, reactions).
export function ChatMessage({ message, room, client, continued, inThread, highlighted }: Props) {
  const t = useXT();
  const name = useDisplayName();
  const { time, full } = useChatTime();
  const setPanel = useChatStore((s) => s.setPanel);
  const editing = useChatStore((s) => s.editing === message.id);
  const setEditingId = useChatStore((s) => s.setEditing);
  const setEditing = useCallback((on: boolean) => setEditingId(on ? message.id : null), [setEditingId, message.id]);
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [snippetEdit, setSnippetEdit] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [history, setHistory] = useState(false);
  const [reminding, setReminding] = useState(false);
  const remind = useChatLater((s) => s.remind);
  const snippet = snippetOf(message.content);
  // Step 105: a forum post is edited in the dialog it was written in (title and text apart).
  const post = postOf(message.content);
  const editSnippet = useCallback(() => setSnippetEdit(true), []);
  const saved = client.saved.some((s) => s.eventId === message.id);
  const openProfile = useCallback((userId: string) => setPanel({ kind: "profile", userId }), [setPanel]);
  const { prompt } = useChatDialogs();
  // Part E: a report goes to the company's admins (they can block the sender's server).
  const report = async () => {
    const reason = await prompt({ title: t("chat.report_title"), message: t("chat.report_text"), confirmText: t("chat.report") });
    if (reason === null) return;
    await reportMessage({ roomId: room.id, eventId: message.id, sender: message.sender, excerpt: String(message.content.body ?? "").slice(0, 500), reason: reason.trim() });
    toast.success(t("chat.report_sent"));
  };
  const actions = useMessageActions({ message, room, client, inThread, saved, onEdit: () => (snippet?.code != null ? setSnippetEdit(true) : setEditing(true)), onReport: report, onForward: () => setForwarding(true), onRemind: () => setReminding(true) });
  const actionable = (message.type === "m.room.message" || isPollStart(message.type)) && !message.id.startsWith("~") && !message.redacted && !editing;
  const longPress = useLongPress(() => setSheet(true), actionable);
  const closeSheet = useCallback(() => setSheet(false), []);

  if (message.type !== "m.room.message" && !isPollStart(message.type)) return <SystemLine message={message} room={room} />;
  const real = !message.id.startsWith("~");
  // Part D: an integration posts under its own name with an "App" label.
  const app = appOf(message.content, message.sender);
  const author = app?.name ?? name(message.sender);
  const pinned = room.pinned.includes(message.id);

  return (
    <div
      id={`msg-${message.id}`}
      {...longPress}
      onClick={(e) => {
        if (e.altKey && !inThread && actionable) {
          e.preventDefault();
          void client.markUnread(room.id, message.id).catch(() => toast.error(t("chat.error")));
        }
      }}
      className={cn("group relative flex gap-2 px-5 hover:bg-muted/40 [-webkit-touch-callout:none]", sheet && "bg-muted/60", continued ? "py-0.5" : "pt-2 pb-0.5", highlighted && "bg-amber-100/60 dark:bg-amber-500/10", pinned && !inThread && "bg-amber-50/50 dark:bg-amber-500/5")}
    >
      <div className="w-9 shrink-0">
        {continued ? (
          <span className="invisible block pt-1 text-right text-[0.625rem] text-muted-foreground tabular-nums group-hover:visible" title={full(message.ts)}>
            {time(message.ts)}
          </span>
        ) : (
          app?.icon ? (
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-muted text-xl" aria-hidden>
              {app.icon}
            </span>
          ) : (
            <button type="button" onClick={() => openProfile(message.sender)} aria-label={author}>
              <PersonAvatar userId={message.sender} name={author} />
            </button>
          )
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!continued && (
          <div className="flex items-baseline gap-2">
            <button type="button" onClick={() => openProfile(message.sender)} className="text-sm font-bold hover:underline">
              {author}
            </button>
            {app && <span className="rounded bg-muted px-1 text-[0.625rem] font-semibold uppercase text-muted-foreground">{t("chat.app")}</span>}
            {/* Part E: people of other companies carry their domain, as in Slack Connect. */}
            {!app && client.isExternalUser(message.sender) && <span className="rounded bg-primary/10 px-1 text-[0.625rem] font-medium text-primary">{serverOfUser(message.sender)}</span>}
            <span className="text-xs text-muted-foreground tabular-nums" title={full(message.ts)}>
              {time(message.ts)}
            </span>
            {pinned && !inThread && (
              <span className="inline-flex items-center gap-0.5 text-xs text-amber-600">
                <IconPin size={12} />
                {t("chat.pinned")}
              </span>
            )}
          </div>
        )}
        {isPollStart(message.type) ? (
          <PollCard client={client} message={message} />
        ) : editing && !post ? (
          <Editor message={message} client={client} onDone={() => setEditing(false)} />
        ) : (
          <Body message={message} me={client.userId} onMention={openProfile} onEditSnippet={editSnippet} onHistory={() => setHistory(true)} />
        )}
        {message.status === "sending" && <div className="text-xs text-muted-foreground">{t("chat.sending")}</div>}
        {message.status === "failed" && (
          <div className="flex items-center gap-2 text-xs text-destructive">
            <span>{t("chat.failed")}</span>
            <button type="button" className="underline" onClick={() => void client.retry(room.id, message.id)}>
              {t("chat.retry")}
            </button>
            <button type="button" className="underline" onClick={() => client.discard(room.id, message.id)}>
              {t("chat.discard")}
            </button>
          </div>
        )}
        {typeof message.content["com.xenaxio.thread"] === "string" && !inThread && (
          <button type="button" onClick={() => setPanel({ kind: "thread", roomId: room.id, rootId: message.content["com.xenaxio.thread"] as string })} className="mt-0.5 text-xs text-muted-foreground hover:underline">
            {t("chat.from_thread")}
          </button>
        )}
        <Reactions message={message} client={client} />
        {!inThread && <ThreadLine message={message} />}
      </div>

      {real && !message.redacted && !editing && (
        <div className={cn("absolute -top-3 right-4 z-10 hidden items-center rounded-md border border-border bg-background shadow-sm group-hover:flex", (picker || menu) && "flex")}>
          {quickReactions().map((e) => (
            <button key={e} type="button" className="h-8 w-8 rounded hover:bg-accent" onClick={() => void client.toggleReaction(room.id, message.id, e)} aria-label={e}>
              {e}
            </button>
          ))}
          <span className="relative">
            <button type="button" className="flex h-8 w-8 items-center justify-center rounded hover:bg-accent" onClick={() => setPicker(true)} aria-label={t("chat.react")} title={t("chat.react")}>
              <IconMoodPlus size={16} />
            </button>
            {picker && (
              <EmojiPicker
                className="absolute right-0 top-9"
                onClose={() => setPicker(false)}
                onPick={(e) => {
                  setPicker(false);
                  void client.toggleReaction(room.id, message.id, e);
                }}
              />
            )}
          </span>
          {!inThread && (
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded hover:bg-accent"
              onClick={() => setPanel({ kind: "thread", roomId: room.id, rootId: message.id })}
              aria-label={t("chat.reply_in_thread")}
              title={t("chat.reply_in_thread")}
            >
              <IconMessageCircle size={16} />
            </button>
          )}
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded hover:bg-accent"
            onClick={() => void client.setSaved(room.id, message.id, !saved).catch(() => toast.error(t("chat.error")))}
            aria-label={saved ? t("chat.unsave") : t("chat.save")}
            title={saved ? t("chat.unsave") : t("chat.save")}
          >
            {saved ? <IconBookmarkFilled size={16} className="text-primary" /> : <IconBookmark size={16} />}
          </button>
          <span className="relative">
            <button type="button" className="flex h-8 w-8 items-center justify-center rounded hover:bg-accent" onClick={() => setMenu((m) => !m)} aria-label={t("chat.more")} title={t("chat.more")}>
              <IconDots size={16} />
            </button>
            {menu && <MoreMenu actions={actions} onClose={() => setMenu(false)} />}
          </span>
        </div>
      )}
      {editing && post && <PostDialog client={client} room={room} message={message} onClose={() => setEditing(false)} />}
      {snippetEdit && snippet && (
        <SnippetDialog
          editing
          initial={{ title: snippet.title, language: snippet.language, code: snippet.code ?? "" }}
          onClose={() => setSnippetEdit(false)}
          onSubmit={async (input) => {
            const content = snippetContent(input);
            if (!content) {
              toast.error(t("chat.snippet_too_large_edit"));
              return false;
            }
            try {
              await client.edit(room.id, message.id, content);
              return true;
            } catch {
              toast.error(t("chat.error"));
              return false;
            }
          }}
        />
      )}
      {reminding && (
        <TimePicker
          title={t("chat.remind")}
          choices={["20m", "1h", "3h", "tomorrow", "monday"]}
          confirm={t("chat.remind_set")}
          onClose={() => setReminding(false)}
          onPick={async (at) => {
            await remind({ roomId: room.id, eventId: message.id, roomName: room.kind === "channel" ? client.roomName(room) : null, preview: plainPreview(message.content, 280), remindAt: at.toISOString() });
            toast.success(t("chat.remind_done"));
          }}
        />
      )}
      {history && <EditHistory client={client} message={message} onClose={() => setHistory(false)} />}
      {forwarding && <ForwardDialog client={client} room={room} message={message} onClose={() => setForwarding(false)} />}
      {sheet && <MessageSheet actions={actions} onClose={closeSheet} onReact={(e) => void client.toggleReaction(room.id, message.id, e).catch(() => toast.error(t("chat.error")))} />}
    </div>
  );
}
