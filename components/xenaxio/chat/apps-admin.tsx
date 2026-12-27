"use client";

// Step 156: the company's apps in Rooms — programs that work like Slack apps
// (a support bot, a CI bot, Botkontor's handover). The admin creates one and
// copies its bot token and signing secret into the program once; the program
// then posts with Slack's Web API at the address shown here, and gets the
// channels' messages (Events API) and button clicks (Interactivity) at its own
// addresses. Which channels an app is in: the channel's managers decide there.
import { IconApps, IconCheck, IconCopy, IconEye, IconRefresh, IconTrash } from "@tabler/icons-react";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/xenaxio/ui";
import { CHAT_APP_EVENTS, type ChatAppDelivery, type ChatAppEvent, type ChatAppInfo, type ChatAppInput, errorText, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { toast } from "@/stores/toast-store";

function Copy({ text }: { text: string }) {
  const t = useXT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error(t("chat.error"));
        }
      }}
      className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent"
      aria-label={t("chat.hooks_copy")}
      title={t("chat.hooks_copy")}
    >
      {done ? <IconCheck size={14} /> : <IconCopy size={14} />}
    </button>
  );
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex items-start gap-1 rounded bg-muted px-2 py-1">
        <code className="min-w-0 flex-1 break-all text-xs">{value}</code>
        <Copy text={value} />
      </div>
    </div>
  );
}

const input = "h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

/** The form for a new app and for changing one. */
function AppForm({ initial, busy, submitText, onSubmit, onCancel }: { initial: ChatAppInput; busy: boolean; submitText: string; onSubmit: (v: ChatAppInput) => void; onCancel?: () => void }) {
  const t = useXT();
  const [v, setV] = useState<ChatAppInput>(initial);
  const events = v.events ?? ["message", "app_mention"];
  const toggle = (e: ChatAppEvent) => setV({ ...v, events: events.includes(e) ? events.filter((x) => x !== e) : [...events, e] });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ ...v, name: v.name.trim(), eventUrl: v.eventUrl?.trim() || null, interactivityUrl: v.interactivityUrl?.trim() || null, events });
      }}
    >
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("chatapps.name")}</span>
        <input className={input} value={v.name} maxLength={80} required onChange={(e) => setV({ ...v, name: e.target.value })} placeholder={t("chatapps.name_hint")} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("chatapps.description")}</span>
        <input className={input} value={v.description ?? ""} maxLength={500} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("chatapps.event_url")}</span>
        <input className={input} type="url" value={v.eventUrl ?? ""} onChange={(e) => setV({ ...v, eventUrl: e.target.value })} placeholder="https://…/slack/events" />
        <span className="block text-xs text-muted-foreground">{t("chatapps.event_url_hint")}</span>
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("chatapps.interactivity_url")}</span>
        <input className={input} type="url" value={v.interactivityUrl ?? ""} onChange={(e) => setV({ ...v, interactivityUrl: e.target.value })} placeholder="https://…/slack/actions" />
        <span className="block text-xs text-muted-foreground">{t("chatapps.interactivity_url_hint")}</span>
      </label>
      <fieldset className="space-y-1 text-sm">
        <legend className="font-medium">{t("chatapps.events")}</legend>
        {CHAT_APP_EVENTS.map((e) => (
          <label key={e} className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4" checked={events.includes(e)} onChange={() => toggle(e)} />
            <code className="text-xs">{e}</code>
            <span className="text-xs text-muted-foreground">{t(`chatapps.event_${e}`)}</span>
          </label>
        ))}
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={v.readEmails ?? false} onChange={(e) => setV({ ...v, readEmails: e.target.checked })} />
        <span>
          <span className="block font-medium">{t("chatapps.read_emails")}</span>
          <span className="block text-xs text-muted-foreground">{t("chatapps.read_emails_hint")}</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={v.files ?? false} onChange={(e) => setV({ ...v, files: e.target.checked })} />
        <span>
          <span className="block font-medium">{t("chatapps.files")}</span>
          <span className="block text-xs text-muted-foreground">{t("chatapps.files_hint")}</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={v.externalRooms ?? false} onChange={(e) => setV({ ...v, externalRooms: e.target.checked })} />
        <span>
          <span className="block font-medium">{t("chatapps.external_rooms")}</span>
          <span className="block text-xs text-muted-foreground">{t("chatapps.external_rooms_hint")}</span>
        </span>
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !v.name.trim()}>
          {submitText}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

function Deliveries({ app, onChanged }: { app: ChatAppInfo; onChanged: () => void }) {
  const t = useXT();
  const locale = useLocale();
  const [entries, setEntries] = useState<ChatAppDelivery[] | null>(null);
  const load = useCallback(() => {
    xenaxio.chatAppDeliveries(app.id).then((r) => setEntries(r.entries), () => setEntries([]));
  }, [app.id]);
  useEffect(load, [load]);
  if (!entries) return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  if (!entries.length) return <p className="text-xs text-muted-foreground">{t("chatapps.deliveries_none")}</p>;
  return (
    <ul className="divide-y divide-border rounded-md border border-border text-xs">
      {entries.slice(0, 20).map((d) => (
        <li key={d.id} className="flex items-center gap-2 px-2 py-1">
          <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{new Date(d.createdAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}</span>
          <code className="w-24 shrink-0 truncate">{d.type}</code>
          <span className={d.status === "failed" ? "text-destructive" : d.status === "delivered" ? "text-success" : "text-muted-foreground"}>{t(`chatapps.status_${d.status}`)}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.lastError ?? (d.lastStatus ? `HTTP ${d.lastStatus}` : "")}</span>
          {(d.status === "failed" || d.status === "cancelled") && (
            <button
              type="button"
              className="shrink-0 text-primary hover:underline"
              onClick={() =>
                void xenaxio.retryChatAppDelivery(app.id, d.id).then(
                  () => {
                    load();
                    onChanged();
                  },
                  () => toast.error(t("chat.error")),
                )
              }
            >
              {t("chatapps.retry")}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function AppCard({ app, api, onChanged, onSecrets }: { app: ChatAppInfo; api: string; onChanged: () => void; onSecrets: (s: { name: string; token?: string; signingSecret?: string }) => void }) {
  const t = useXT();
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const [log, setLog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      onChanged();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) : t("chat.hooks_never"));
  return (
    <div className="space-y-2 rounded-md border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-muted px-1.5 text-[0.625rem] font-semibold uppercase text-muted-foreground">{t("chat.app")}</span>
        <span className="min-w-0 flex-1 truncate font-semibold">{app.name}</span>
        {!app.enabled && <span className="text-xs text-muted-foreground">{t("chatapps.off")}</span>}
        {app.enabled && app.eventsOff && <span className="text-xs text-destructive">{t("chatapps.events_off")}</span>}
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" className="h-4 w-4" checked={app.enabled} disabled={busy} onChange={(e) => void run(() => xenaxio.updateChatApp(app.id, { enabled: e.target.checked }))} />
          {t("chatapps.enabled")}
        </label>
      </div>
      {app.description && <p className="text-xs text-muted-foreground">{app.description}</p>}
      {error && <Notice kind="error">{error}</Notice>}
      {editing ? (
        <AppForm
          initial={{ name: app.name, description: app.description, eventUrl: app.eventUrl, interactivityUrl: app.interactivityUrl, events: app.events, readEmails: app.readEmails, files: app.files, externalRooms: app.externalRooms }}
          busy={busy}
          submitText={t("common.save")}
          onCancel={() => setEditing(false)}
          onSubmit={(v) =>
            void run(async () => {
              await xenaxio.updateChatApp(app.id, v);
              setEditing(false);
            })
          }
        />
      ) : (
        <div className="space-y-1 text-xs text-muted-foreground">
          <div>
            {t("chatapps.bot")}: <code>{app.botUserId}</code>
          </div>
          <div>
            {t("chatapps.token")}: <code>xoxb-xen-…{app.tokenHint}</code>
          </div>
          <div>
            {t("chatapps.event_url")}: {app.eventUrl ? <code className="break-all">{app.eventUrl}</code> : "–"}
          </div>
          <div>
            {t("chatapps.interactivity_url")}: {app.interactivityUrl ? <code className="break-all">{app.interactivityUrl}</code> : "–"}
          </div>
          <div>{t("chatapps.meta", { rooms: app.rooms.length, used: date(app.lastUsedAt), delivered: app.recent.delivered, failed: app.recent.failed, pending: app.recent.pending })}</div>
        </div>
      )}
      {!editing && (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
            {t("chatapps.edit")}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => onSecrets({ name: app.name, ...(await xenaxio.chatAppSecret(app.id)) }))}>
            <IconEye size={14} />
            {t("chatapps.show_secret")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => window.confirm(t("chatapps.rotate_token_confirm")) && void run(async () => onSecrets({ name: app.name, token: (await xenaxio.rotateChatAppToken(app.id)).token }))}
          >
            <IconRefresh size={14} />
            {t("chatapps.rotate_token")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => window.confirm(t("chatapps.rotate_secret_confirm")) && void run(async () => onSecrets({ name: app.name, ...(await xenaxio.rotateChatAppSecret(app.id)) }))}
          >
            <IconRefresh size={14} />
            {t("chatapps.rotate_secret")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setLog(!log)}>
            {t("chatapps.deliveries")}
          </Button>
          <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={() => window.confirm(t("chatapps.remove_confirm", { name: app.name })) && void run(() => xenaxio.removeChatApp(app.id))}>
            <IconTrash size={14} />
            {t("chatapps.remove")}
          </Button>
        </div>
      )}
      {log && <Deliveries app={app} onChanged={onChanged} />}
      {/* So the program can be set up right here. */}
      {!editing && api && <Value label={t("chatapps.api")} value={api} />}
    </div>
  );
}

/** Step 156, part F: the public documentation (Slack SDKs, compatibility table, recipes). */
export const ROOMS_API_DOCS = { de: "https://xenaxio.com/de/rooms-api/", en: "https://xenaxio.com/rooms-api/" } as const;

export function ChatAppsAdmin() {
  const t = useXT();
  const locale = useLocale();
  const [apps, setApps] = useState<ChatAppInfo[] | null>(null);
  const [api, setApi] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Shown once: the token never again, the secret on request.
  const [secrets, setSecrets] = useState<{ name: string; token?: string; signingSecret?: string } | null>(null);
  const load = useCallback(() => {
    xenaxio.chatApps().then(
      (r) => {
        setApps(r.apps);
        setApi(r.api);
      },
      (err) => setError(errorText(t, err)),
    );
  }, [t]);
  useEffect(load, [load]);

  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <IconApps size={18} aria-hidden />
        {t("chatapps.title")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t("chatapps.intro")}{" "}
        <a href={locale === "de" ? ROOMS_API_DOCS.de : ROOMS_API_DOCS.en} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">
          {t("chatapps.docs")}
        </a>
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {secrets && (
        <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3">
          <p className="text-sm font-medium">{t("chatapps.secrets_title", { name: secrets.name })}</p>
          {secrets.token && <Value label={t("chatapps.token")} value={secrets.token} />}
          {secrets.signingSecret && <Value label={t("chatapps.signing_secret")} value={secrets.signingSecret} />}
          {api && <Value label={t("chatapps.api")} value={api} />}
          {secrets.token && <p className="text-xs text-muted-foreground">{t("chatapps.token_once")}</p>}
          <Button size="sm" variant="outline" onClick={() => setSecrets(null)}>
            {t("chatapps.secrets_done")}
          </Button>
        </div>
      )}
      {apps === null && !error && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>}
      {apps?.length === 0 && !creating && <p className="text-sm text-muted-foreground">{t("chatapps.none")}</p>}
      <div className="space-y-3">
        {apps?.map((a) => (
          <AppCard key={a.id} app={a} api={api} onChanged={load} onSecrets={setSecrets} />
        ))}
      </div>
      {creating ? (
        <div className="rounded-md border border-border p-3">
          <AppForm
            initial={{ name: "", events: ["message", "app_mention"] }}
            busy={busy}
            submitText={t("chatapps.create")}
            onCancel={() => setCreating(false)}
            onSubmit={async (v) => {
              setBusy(true);
              setError(null);
              try {
                const created = await xenaxio.createChatApp(v);
                setSecrets({ name: created.app.name, token: created.token, signingSecret: created.signingSecret });
                setCreating(false);
                load();
              } catch (err) {
                setError(errorText(t, err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
      ) : (
        <Button variant="outline" disabled={(apps?.length ?? 0) >= 10} onClick={() => setCreating(true)}>
          {t("chatapps.new")}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{t("chatapps.footer")}</p>
    </section>
  );
}
