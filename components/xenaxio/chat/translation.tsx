"use client";

// Step 140: a message in the interface language — under the original, with
// where it comes from and "Hide"; the person's own settings (translate
// automatically, languages they understand). Only theme colours (rule 11).
import { IconLanguage } from "@tabler/icons-react";
import { useLocale } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { Message } from "@/lib/xenaxio/chat/client";
import { messageHtml } from "@/lib/xenaxio/chat/format";
import { offerFor, translationOf, understoodOf, useTranslations, type Target, type TranslatableMessage } from "@/lib/xenaxio/chat/translate";
import { voiceOf } from "@/lib/xenaxio/chat/voice";
import { useVoiceTexts } from "@/lib/xenaxio/chat/voice-texts";
import { useChatStore } from "@/lib/xenaxio/chat/store";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toast-store";
import { RichHtml } from "./code";
import { Modal } from "./dialogs";

/** The interface language as a translation target. */
export function useTarget(): Target {
  return useLocale() === "de" ? "de" : "en";
}

/** "Polnisch" for "pl" in the interface language. */
export function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The text a message is translated by: what it says, or a voice message's transcript. */
export function useTranslatable(message: Message): TranslatableMessage | null {
  const c = message.content;
  const voice = voiceOf(c);
  const transcript = useVoiceTexts((s) => (voice ? s.byMxc[voice.mxc] : undefined));
  return useMemo(() => {
    if (message.redacted || message.id.startsWith("~")) return null;
    let text = "";
    if (voice) text = transcript?.state === "done" ? (transcript.text ?? "") : "";
    else if ((c.msgtype === "m.text" || c.msgtype === "m.notice" || c.msgtype === "m.emote") && typeof c.body === "string") text = c.body;
    if (!text.trim()) return null;
    return { roomId: message.roomId, eventId: message.id, ...(message.editId ? { editId: message.editId } : {}), text, ts: message.ts };
  }, [message.redacted, message.id, message.roomId, message.editId, message.ts, c, voice, transcript]);
}

/** Error codes the platform or the client may give, with a text each. */
export const TRANSLATE_ERRORS = [
  "translation_off", "ai_disabled", "ai_not_configured", "custom_model_missing", "ai_limit_reached", "free_limit_reached",
  "translation_failed", "message_too_long", "message_not_found", "edit_invalid", "voice_not_transcribed", "demo_ai_limit", "rate_limited",
];

/** "Translate" in a message's menu, when it makes sense; null otherwise. */
export function useTranslateAction(message: Message): { label: string; run: () => void } | null {
  const t = useXT();
  const target = useTarget();
  const m = useTranslatable(message);
  const { prefs, available, known, reason, detectorReady } = useTranslations(useShallow((s) => ({ prefs: s.prefs, available: s.available, known: s.known, reason: s.reason, detectorReady: s.detectorReady })));
  const shown = useTranslations((s) => (m ? translationOf(s, m) : null));
  const hidden = useTranslations((s) => (m ? s.hidden[`${m.roomId} ${m.eventId}`] : false));
  void detectorReady;
  if (!m || !known) return null;
  // Switched off by the admin: no button at all (the settings say why).
  if (!available && reason === "translation_off") return null;
  if (!offerFor(m.text, understoodOf(prefs, target))) return null;
  if (shown?.state === "done" && !hidden) return { label: t("chat.translate_hide"), run: () => useTranslations.getState().setHidden(m.roomId, m.eventId, true) };
  return {
    label: t("chat.translate"),
    run: () => {
      if (!available) {
        toast.error(t(`chat.translate_error_${reason ?? "translation_off"}`));
        return;
      }
      void useTranslations.getState().translate(m, target);
    },
  };
}

/** Under a message: its translation, "being translated…", or why not. */
export function MessageTranslation({ message }: { message: Message }) {
  const t = useXT();
  const locale = useLocale();
  const target = useTarget();
  const m = useTranslatable(message);
  const chat = useChatStore((s) => s.client);
  const available = useTranslations((s) => s.available);
  const auto = useTranslations((s) => s.prefs.auto);
  const want = useTranslations((s) => s.want);
  const translation = useTranslations((s) => (m ? translationOf(s, m) : null));
  const key = m ? `${m.roomId} ${m.eventId}` : "";
  const busy = useTranslations((s) => !!s.busy[key]);
  const error = useTranslations((s) => s.errors[key] ?? "");
  const hidden = useTranslations((s) => !!s.hidden[key]);
  // Stored translations of what is on screen; automatic ones when the person wants them.
  useEffect(() => {
    if (m && available) want(m, target);
  }, [m, available, auto, target, want]);
  if (!m) return null;
  if (busy && !translation) return <div className="mt-1 text-xs text-muted-foreground">{t("chat.translating")}</div>;
  if (error) {
    return (
      <div className="mt-1 text-xs text-destructive" role="status">
        {TRANSLATE_ERRORS.includes(error) ? t(`chat.translate_error_${error}`) : t("chat.translate_error_translation_failed")}
      </div>
    );
  }
  if (!translation || translation.state !== "done" || hidden || !translation.text) return null;
  const channels = chat?.channelRefs() ?? [];
  return (
    <div className="mt-1 border-l-2 border-primary/40 pl-2" data-translation="">
      <div className={cn("chat-body text-sm leading-relaxed break-words text-foreground/90 [&_a[href]]:text-primary [&_code]:rounded [&_code]:bg-muted [&_code]:px-1")}>
        <RichHtml html={messageHtml({ body: translation.text }, channels)} />
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
        <IconLanguage size={12} aria-hidden />
        <span>{translation.source ? t("chat.translated_from", { language: languageName(translation.source, locale) }) : t("chat.translated")}</span>
        <span aria-hidden>·</span>
        <button type="button" className="hover:underline" onClick={() => useTranslations.getState().setHidden(m.roomId, m.eventId, true)}>
          {t("chat.translate_hide")}
        </button>
      </div>
    </div>
  );
}

/** Common languages first in the picker; any ISO 639-1 code can be added. */
const COMMON = ["de", "en", "pl", "uk", "ru", "ro", "tr", "ar", "bg", "hr", "sr", "cs", "hu", "it", "es", "pt", "fr", "nl", "el", "sq", "fa", "vi"];

/** The person's own translation settings (kept on the platform). */
export function TranslateSettingsDialog({ onClose }: { onClose: () => void }) {
  const t = useXT();
  const locale = useLocale();
  const target = useTarget();
  const { prefs, available, reason, known } = useTranslations(useShallow((s) => ({ prefs: s.prefs, available: s.available, reason: s.reason, known: s.known })));
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!known) void useTranslations.getState().load();
  }, [known]);
  const understood = understoodOf(prefs, target);
  const save = async (change: Parameters<ReturnType<typeof useTranslations.getState>["savePrefs"]>[0]) => {
    setBusy(true);
    try {
      await useTranslations.getState().savePrefs(change);
    } catch {
      toast.error(t("chat.error"));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (code: string) => {
    const next = understood.includes(code) ? understood.filter((c) => c !== code) : [...understood, code];
    if (next.length === 0 || next.length > 10) return;
    void save({ languages: next });
  };
  const options = COMMON.map((c) => ({ code: c, name: languageName(c, locale) })).filter((o) => !query || o.name.toLowerCase().includes(query.toLowerCase()) || o.code === query.toLowerCase());
  const extra = /^[a-z]{2}$/.test(query.toLowerCase()) && !COMMON.includes(query.toLowerCase()) ? query.toLowerCase() : null;
  return (
    <Modal title={t("chat.translate_settings")} onClose={onClose}>
      <div className="space-y-5 text-sm">
        {!available && reason && <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">{t(`chat.translate_error_${reason}`)}</p>}
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={prefs.auto} disabled={busy} onChange={(e) => void save({ auto: e.target.checked })} />
          <span>
            <span className="block">{t("chat.translate_auto", { language: languageName(target, locale) })}</span>
            <span className="block text-xs text-muted-foreground">{t("chat.translate_auto_hint")}</span>
          </span>
        </label>
        <section>
          <h3 className="font-semibold">{t("chat.translate_languages")}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("chat.translate_languages_hint")}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {understood.map((c) => (
              <button
                key={c}
                type="button"
                disabled={busy || understood.length === 1}
                onClick={() => toggle(c)}
                className="rounded-full border border-primary bg-primary/10 px-2.5 py-0.5 text-xs text-primary disabled:opacity-60"
                title={understood.length === 1 ? undefined : t("chat.translate_language_remove")}
              >
                {languageName(c, locale)} {understood.length > 1 && "×"}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("chat.translate_language_search")}
            aria-label={t("chat.translate_language_search")}
            className="mt-3 h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[...options.filter((o) => !understood.includes(o.code)), ...(extra && !understood.includes(extra) ? [{ code: extra, name: languageName(extra, locale) }] : [])].map((o) => (
              <button key={o.code} type="button" disabled={busy || understood.length >= 10} onClick={() => toggle(o.code)} className="rounded-full border border-border px-2.5 py-0.5 text-xs hover:bg-accent disabled:opacity-60">
                + {o.name}
              </button>
            ))}
          </div>
        </section>
      </div>
    </Modal>
  );
}
