"use client";

// Step 154, part C: webhooks of the email API for the company's admin — the addresses the
// company's programs get events of outgoing mail at (sent, delivered, deferred, bounced,
// suppressed), their secret (shown once), on/off (switched off by Xenaxio after 3 days without
// an answer), a test event, and the log of attempts with "send again". Colours only from the
// theme (rule 11).
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/xenaxio/copy-button";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import { cn } from "@/lib/utils";
import { type EmailWebhook, errorText, WEBHOOK_EVENTS, type WebhookDelivery, type WebhookEvent, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

const field = "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm";
const DEFAULT_EVENTS: WebhookEvent[] = ["email.delivered", "email.bounced", "email.suppressed"];

export function Webhooks() {
  const t = useXT();
  const [list, setList] = useState<EmailWebhook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ url: "", events: DEFAULT_EVENTS, allMail: false });
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ secret: string; webhook: EmailWebhook } | null>(null);
  const [removing, setRemoving] = useState<EmailWebhook | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList((await xenaxio.webhooks()).webhooks);
    } catch (err) {
      setError(errorText(t, err));
    }
  }, [t]);
  useEffect(() => {
    void load();
  }, [load]);

  const replace = (w: EmailWebhook) => setList((l) => l?.map((x) => (x.id === w.id ? w : x)) ?? null);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.url.trim() || form.events.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await xenaxio.createWebhook({ url: form.url.trim(), events: form.events, allMail: form.allMail });
      setCreated(res);
      setForm({ url: "", events: DEFAULT_EVENTS, allMail: false });
      await load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const change = async (w: EmailWebhook, c: { events?: WebhookEvent[]; allMail?: boolean; enabled?: boolean }) => {
    setError(null);
    try {
      replace(await xenaxio.updateWebhook(w.id, c));
    } catch (err) {
      setError(errorText(t, err));
    }
  };

  const remove = async (w: EmailWebhook) => {
    setRemoving(null);
    try {
      await xenaxio.removeWebhook(w.id);
      setList((l) => l?.filter((x) => x.id !== w.id) ?? null);
    } catch (err) {
      setError(errorText(t, err));
    }
  };

  const toggle = (events: WebhookEvent[], ev: WebhookEvent, on: boolean) => (on ? [...events, ev] : events.filter((x) => x !== ev));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("emailApi.webhooks_intro")}</p>
      {error && <Notice kind="error">{error}</Notice>}
      {created && (
        <div className="space-y-2 rounded-lg border border-primary bg-card p-4" data-testid="webhook-secret">
          <p className="text-sm font-medium">{t("emailApi.webhook_created", { url: created.webhook.url })}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1 text-xs">{created.secret}</code>
            <CopyButton value={created.secret} />
          </div>
          <p className="text-xs text-muted-foreground">{t("emailApi.webhook_secret_once")}</p>
          <Button size="sm" variant="ghost" onClick={() => setCreated(null)}>
            {t("emailApi.created_done")}
          </Button>
        </div>
      )}

      <form onSubmit={create} className="space-y-3 rounded-lg border border-border bg-card p-4">
        <label className="block space-y-1 text-xs font-medium">
          {t("emailApi.webhook_url")}
          <input className={field} type="url" value={form.url} maxLength={2000} placeholder="https://example.com/xenaxio-events" onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} />
        </label>
        <EventPicker value={form.events} onChange={(events) => setForm((f) => ({ ...f, events }))} toggle={toggle} />
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={form.allMail} onChange={(e) => setForm((f) => ({ ...f, allMail: e.target.checked }))} />
          {t("emailApi.webhook_all_mail")}
        </label>
        <Button type="submit" size="sm" disabled={busy || !form.url.trim() || form.events.length === 0}>
          {t("emailApi.webhook_add")}
        </Button>
      </form>

      {!list ? (
        <Spinner label={t("common.loading")} />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("emailApi.no_webhooks")}</p>
      ) : (
        <ul className="space-y-3">
          {list.map((w) => (
            <li key={w.id} className="space-y-2 rounded-lg border border-border bg-card p-4" data-testid="webhook">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="break-all font-mono text-sm">{w.url}</div>
                  <div className="text-xs text-muted-foreground">
                    {t("emailApi.webhook_secret_hint", { hint: w.secretHint })} · {t("emailApi.webhook_recent", { delivered: w.recent.delivered, failed: w.recent.failed, pending: w.recent.pending })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => change(w, { enabled: !!w.disabledAt })}>
                    {w.disabledAt ? t("emailApi.webhook_enable") : t("emailApi.webhook_disable")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setOpen(open === w.id ? null : w.id)}>
                    {t("emailApi.webhook_log")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRemoving(w)}>
                    {t("emailApi.webhook_remove")}
                  </Button>
                </div>
              </div>
              {w.disabledAt ? (
                <Notice kind={w.disabledReason === "failing" ? "error" : "info"}>{t(w.disabledReason === "failing" ? "emailApi.webhook_off_failing" : "emailApi.webhook_off_admin")}</Notice>
              ) : (
                w.failingSince && <p className="text-xs text-warning">{t("emailApi.webhook_failing", { since: new Date(w.failingSince).toLocaleString() })}</p>
              )}
              <EventPicker value={w.events} onChange={(events) => events.length > 0 && change(w, { events })} toggle={toggle} />
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={w.allMail} onChange={(e) => change(w, { allMail: e.target.checked })} />
                {t("emailApi.webhook_all_mail")}
              </label>
              {open === w.id && <DeliveryLog webhook={w} onError={setError} />}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && void remove(removing)}
        title={t("emailApi.webhook_remove")}
        message={t("emailApi.webhook_remove_text", { url: removing?.url ?? "" })}
        confirmText={t("emailApi.webhook_remove")}
      />
    </div>
  );
}

function EventPicker({ value, onChange, toggle }: { value: WebhookEvent[]; onChange: (v: WebhookEvent[]) => void; toggle: (v: WebhookEvent[], ev: WebhookEvent, on: boolean) => WebhookEvent[] }) {
  const t = useXT();
  return (
    <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <legend className="mb-1 font-medium">{t("emailApi.webhook_events")}</legend>
      {WEBHOOK_EVENTS.map((ev) => (
        <label key={ev} className="flex items-center gap-1.5" title={t(`emailApi.event_${ev.split(".")[1]}_desc`)}>
          <input type="checkbox" checked={value.includes(ev)} onChange={(e) => onChange(toggle(value, ev, e.target.checked))} />
          <span className="font-mono">{ev}</span>
        </label>
      ))}
    </fieldset>
  );
}

function DeliveryLog({ webhook, onError }: { webhook: EmailWebhook; onError: (msg: string) => void }) {
  const t = useXT();
  const locale = useLocale();
  const [entries, setEntries] = useState<WebhookDelivery[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);

  const load = useCallback(
    async (before?: string) => {
      try {
        const res = await xenaxio.webhookDeliveries(webhook.id, before);
        setEntries((prev) => (before && prev ? [...prev, ...res.entries] : res.entries));
        setNext(res.next);
      } catch (err) {
        onError(errorText(t, err));
      }
    },
    [webhook.id, onError, t],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const put = (d: WebhookDelivery) => setEntries((list) => (list?.some((x) => x.id === d.id) ? list.map((x) => (x.id === d.id ? d : x)) : [d, ...(list ?? [])]));
  const test = async () => {
    try {
      put(await xenaxio.testWebhook(webhook.id));
    } catch (err) {
      onError(errorText(t, err));
    }
  };
  const retry = async (d: WebhookDelivery) => {
    try {
      put(await xenaxio.retryWebhookDelivery(webhook.id, d.id));
    } catch (err) {
      onError(errorText(t, err));
    }
  };
  const time = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "medium" });
  const tone: Record<WebhookDelivery["status"], string> = { delivered: "text-success", failed: "text-destructive", pending: "text-warning", cancelled: "text-muted-foreground" };

  return (
    <div className="space-y-2 border-t border-border pt-3" data-testid="webhook-log">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("emailApi.webhook_log_intro")}</p>
        <Button size="sm" variant="outline" onClick={test}>
          {t("emailApi.webhook_test")}
        </Button>
      </div>
      {!entries ? (
        <Spinner label={t("common.loading")} />
      ) : entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("emailApi.webhook_log_empty")}</p>
      ) : (
        <ul className="divide-y divide-border text-xs">
          {entries.map((d) => (
            <li key={d.id} className="space-y-1 py-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="whitespace-nowrap text-muted-foreground">{time(d.createdAt)}</span>
                <span className="font-mono">{d.type}</span>
                <span className={cn("font-medium", tone[d.status])}>{t(`emailApi.delivery_${d.status}`)}</span>
                <span className="text-muted-foreground">
                  {t("emailApi.delivery_attempts", { n: d.attempts })}
                  {d.lastStatus ? ` · HTTP ${d.lastStatus}` : ""}
                  {d.lastError && !d.lastStatus ? ` · ${d.lastError === "timeout" ? t("emailApi.delivery_timeout") : d.lastError}` : ""}
                  {d.nextAt ? ` · ${t("emailApi.delivery_next", { at: time(d.nextAt) })}` : ""}
                </span>
                <span className="ml-auto flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setShown(shown === d.id ? null : d.id)}>
                    {t("emailApi.delivery_body")}
                  </Button>
                  {d.status !== "pending" && (
                    <Button size="sm" variant="outline" onClick={() => retry(d)}>
                      {t("emailApi.delivery_retry")}
                    </Button>
                  )}
                </span>
              </div>
              {shown === d.id && <pre className="overflow-x-auto rounded bg-muted p-2">{JSON.stringify(d.body, null, 2)}</pre>}
            </li>
          ))}
        </ul>
      )}
      {next && (
        <Button variant="outline" size="sm" onClick={() => load(next)}>
          {t("emailApi.more")}
        </Button>
      )}
    </div>
  );
}
