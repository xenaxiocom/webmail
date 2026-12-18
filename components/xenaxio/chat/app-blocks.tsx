"use client";

// Step 156, part D: a message of an app with buttons (Slack's Block Kit). The
// blocks come in order: safe HTML (checked again here) and rows of buttons. A
// link button opens its page; the others ask the app through the platform,
// which answers within 3 seconds. The app may then change the message.
import { IconExternalLink, IconLoader2 } from "@tabler/icons-react";
import { useState } from "react";
import { XenaxioApiError, xenaxio } from "@/lib/xenaxio/api";
import { type ChannelRef, type ChatBlock, type ChatButton, messageHtml } from "@/lib/xenaxio/chat/format";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { RichHtml } from "./code";

/** The short text under a row when a click did not reach the app. */
export function actionErrorKey(err: unknown): string {
  const code = err instanceof XenaxioApiError ? err.code : null;
  if (code === "chat_app_action_timeout") return "chat.app_action_timeout";
  if (code === "chat_app_disabled" || code === "chat_app_not_found" || code === "chat_app_no_interactivity") return "chat.app_action_off";
  if (code === "chat_app_action_not_found" || code === "message_not_found") return "chat.app_action_gone";
  return "chat.app_action_failed";
}

const buttonClass = (b: ChatButton) =>
  cn(
    "inline-flex h-8 max-w-full items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors disabled:opacity-60",
    b.style === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90",
    b.style === "danger" && "bg-destructive text-destructive-foreground hover:bg-destructive/90",
    !b.style && "border border-border bg-background text-foreground hover:bg-accent",
  );

function ButtonRow({ roomId, eventId, blockId, buttons }: { roomId: string; eventId: string; blockId: string; buttons: ChatButton[] }) {
  const t = useXT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const click = async (b: ChatButton) => {
    setBusy(b.actionId);
    setError(null);
    try {
      await xenaxio.chatAppAction({ roomId, eventId, blockId, actionId: b.actionId });
    } catch (err) {
      setError(t(actionErrorKey(err)));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="my-1">
      <div className="flex flex-wrap gap-2" role="group">
        {buttons.map((b) =>
          b.url ? (
            <a key={b.actionId} href={b.url} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass(b)} onClick={(e) => e.stopPropagation()}>
              <span className="truncate">{b.text}</span>
              <IconExternalLink size={14} aria-hidden />
            </a>
          ) : (
            <button
              key={b.actionId}
              type="button"
              disabled={busy !== null || eventId.startsWith("~")}
              aria-busy={busy === b.actionId}
              className={buttonClass(b)}
              onClick={(e) => {
                e.stopPropagation();
                void click(b);
              }}
            >
              {busy === b.actionId && <IconLoader2 size={14} className="animate-spin" aria-hidden />}
              <span className="truncate">{b.text}</span>
            </button>
          ),
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function AppBlocks({ blocks, roomId, eventId, channels }: { blocks: ChatBlock[]; roomId: string; eventId: string; channels: ChannelRef[] }) {
  return (
    <div className="space-y-1">
      {blocks.map((b, i) =>
        b.type === "html" ? (
          // Sanitized again like every message's HTML.
          <div key={i}>
            <RichHtml html={messageHtml({ body: "", format: "org.matrix.custom.html", formatted_body: b.html }, channels)} />
          </div>
        ) : (
          <ButtonRow key={`${b.blockId}-${i}`} roomId={roomId} eventId={eventId} blockId={b.blockId} buttons={b.buttons} />
        ),
      )}
    </div>
  );
}
