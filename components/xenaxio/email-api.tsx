"use client";

// Step 154, parts A and B: the email API for the company's admin — keys (shown once, then only
// their last characters), the mailbox each key sends from, today's messages against the daily
// limit, the webhooks (part C) and the suppression list (addresses the API no longer sends to
// after a hard bounce).
// The open tab is kept on the platform (rule 10); colours only from the theme (rule 11).
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/xenaxio/copy-button";
import { Templates } from "@/components/xenaxio/email-templates";
import { Usage } from "@/components/xenaxio/email-usage";
import { Webhooks } from "@/components/xenaxio/email-webhooks";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import { withBasePath } from "@/lib/browser-navigation";
import { cn } from "@/lib/utils";
import { type ApiKey, type ApiSmtp, type EmailApiOverview, type EmailSuppression, errorText, type NewApiKey, suppressionQuery, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { useViewPrefs } from "@/lib/xenaxio/view-prefs";

const field = "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm";
const TABS = ["keys", "webhooks", "templates", "suppressions", "usage"] as const;
type Tab = (typeof TABS)[number];
const LIFETIMES = ["", "30", "90", "365"] as const;

const parsePrefs = (raw: Record<string, unknown>) => ({ tab: (TABS.includes(raw.tab as Tab) ? raw.tab : "keys") as Tab });

export function EmailApiView() {
  const t = useXT();
  const [prefs, setPrefs] = useViewPrefs("workspace.email-api", parsePrefs);
  // A link from the assistant may name the tab (…/email-api/?tab=suppressions).
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("tab");
    if (asked && TABS.includes(asked as Tab) && asked !== prefs.tab) setPrefs({ tab: asked as Tab });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once, on arrival.
  }, []);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("emailApi.intro")}</p>
      {/* Five tabs do not fit a phone in one row: they wrap instead of widening the page. */}
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-border">
        {TABS.map((tab) => (
          <button
            key={tab}
            role="tab"
            type="button"
            aria-selected={prefs.tab === tab}
            onClick={() => setPrefs({ tab })}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-2.5 py-2 text-sm sm:px-3",
              prefs.tab === tab ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`emailApi.tab_${tab}`)}
          </button>
        ))}
      </div>
      {prefs.tab === "keys" ? <Keys /> : prefs.tab === "webhooks" ? <Webhooks /> : prefs.tab === "templates" ? <Templates /> : prefs.tab === "usage" ? <Usage /> : <Suppressions />}
    </div>
  );
}

function Keys() {
  const t = useXT();
  const locale = useLocale();
  const [data, setData] = useState<EmailApiOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ key: string; info: ApiKey } | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [form, setForm] = useState({ name: "", sender: "", canRead: false, days: "" as (typeof LIFETIMES)[number] });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await xenaxio.emailApi());
    } catch (err) {
      setError(errorText(t, err));
    }
  }, [t]);
  useEffect(() => {
    void load();
  }, [load]);

  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { dateStyle: "medium" }) : "–");

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const [kind, id] = form.sender.split(":");
    if (!form.name.trim() || !id) return;
    setBusy(true);
    setError(null);
    try {
      const input: NewApiKey = {
        name: form.name.trim(),
        ...(kind === "shared" ? { sharedMailboxId: id } : { userId: id }),
        canRead: form.canRead,
        days: form.days ? (Number(form.days) as 30 | 90 | 365) : null,
      };
      setCreated(await xenaxio.createApiKey(input));
      setForm({ name: "", sender: "", canRead: false, days: "" });
      await load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (key: ApiKey) => {
    setRevoking(null);
    try {
      await xenaxio.revokeApiKey(key.id);
      await load();
    } catch (err) {
      setError(errorText(t, err));
    }
  };

  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Spinner label={t("common.loading")} />;
  const near = data.usage.today >= data.usage.dailyLimit * 0.8;

  return (
    <div className="space-y-4">
      <p className={cn("text-sm", near ? "text-warning" : "text-muted-foreground")} data-testid="email-api-usage">
        {t("emailApi.usage", { today: data.usage.today, limit: data.usage.dailyLimit })}
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {created && (
        <div className="space-y-2 rounded-lg border border-primary bg-card p-4" data-testid="email-api-new-key">
          <p className="text-sm font-medium">{t("emailApi.created", { name: created.info.name })}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1 text-xs">{created.key}</code>
            <CopyButton value={created.key} />
          </div>
          <p className="text-xs text-muted-foreground">{t("emailApi.created_once")}</p>
          {data.smtp && <p className="text-xs text-muted-foreground">{t("emailApi.created_smtp", { login: data.smtp.login })}</p>}
          <pre className="overflow-x-auto rounded bg-muted p-2 text-xs">{`curl -X POST ${typeof window === "undefined" ? "" : window.location.origin}/api/v1/emails \\
  -H "Authorization: Bearer ${created.key.slice(0, 12)}…" \\
  -H "Content-Type: application/json" \\
  -d '{"from":"${created.info.sender.email}","to":"…","subject":"…","text":"…"}'`}</pre>
          <Button size="sm" variant="ghost" onClick={() => setCreated(null)}>
            {t("emailApi.created_done")}
          </Button>
        </div>
      )}

      {data.smtp && <SmtpSettings smtp={data.smtp} />}

      <form onSubmit={create} className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="space-y-1 text-xs font-medium">
          {t("emailApi.name")}
          <input className={field} value={form.name} maxLength={100} placeholder={t("emailApi.name_placeholder")} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </label>
        <label className="space-y-1 text-xs font-medium lg:col-span-2">
          {t("emailApi.sender")}
          <select className={field} value={form.sender} onChange={(e) => setForm((f) => ({ ...f, sender: e.target.value }))}>
            <option value="">{t("emailApi.sender_pick")}</option>
            {data.senders.map((s) => (
              <option key={`${s.kind}:${s.id}`} value={`${s.kind}:${s.id}`} disabled={!s.allowed}>
                {s.kind === "shared" ? t("emailApi.sender_shared", { email: s.email }) : t(s.allowed ? "emailApi.sender_user" : "emailApi.sender_user_no", { email: s.email, name: s.name })}
                {s.aliases.length ? ` (+${s.aliases.join(", ")})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          {t("emailApi.lifetime")}
          <select className={field} value={form.days} onChange={(e) => setForm((f) => ({ ...f, days: e.target.value as (typeof LIFETIMES)[number] }))}>
            {LIFETIMES.map((d) => (
              <option key={d} value={d}>
                {d ? t("emailApi.days", { days: d }) : t("emailApi.no_expiry")}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium">
          <input type="checkbox" checked={form.canRead} onChange={(e) => setForm((f) => ({ ...f, canRead: e.target.checked }))} />
          {t("emailApi.can_read")}
        </label>
        <div className="sm:col-span-2 lg:col-span-5">
          <Button type="submit" size="sm" disabled={busy || !form.name.trim() || !form.sender}>
            {t("emailApi.create")}
          </Button>
          <p className="mt-2 text-xs text-muted-foreground">{t("emailApi.sender_note")}</p>
        </div>
      </form>

      {data.keys.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("emailApi.no_keys")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-3 py-2 font-medium">{t("emailApi.name")}</th>
                <th className="px-3 py-2 font-medium">{t("emailApi.sender")}</th>
                <th className="px-3 py-2 font-medium">{t("emailApi.rights")}</th>
                <th className="px-3 py-2 font-medium">{t("emailApi.expires")}</th>
                <th className="px-3 py-2 font-medium">{t("emailApi.last_used")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.keys.map((k) => (
                <tr key={k.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{k.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">xen_api_{k.hint}</div>
                  </td>
                  <td className="max-w-[14rem] truncate px-3 py-2" title={k.sender.email}>
                    {k.sender.email}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{t(k.canRead ? "emailApi.rights_read" : "emailApi.rights_send")}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{k.expiresAt ? date(k.expiresAt) : t("emailApi.no_expiry")}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{k.lastUsedAt ? date(k.lastUsedAt) : t("emailApi.never")}</td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => setRevoking(k)}>
                      {t("emailApi.revoke")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        isOpen={revoking !== null}
        onClose={() => setRevoking(null)}
        onConfirm={() => revoking && void revoke(revoking)}
        title={t("emailApi.revoke")}
        message={t("emailApi.revoke_text", { name: revoking?.name ?? "" })}
        confirmText={t("emailApi.revoke")}
        variant="destructive"
      />
    </div>
  );
}

function Suppressions() {
  const t = useXT();
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [entries, setEntries] = useState<EmailSuppression[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [removing, setRemoving] = useState<EmailSuppression | null>(null);

  const load = useCallback(
    async (q: string, before?: string) => {
      setError(null);
      try {
        const res = await xenaxio.suppressions({ ...(q ? { q } : {}), ...(before ? { before } : {}) });
        setEntries((prev) => (before && prev ? [...prev, ...res.entries] : res.entries));
        setNext(res.next);
      } catch (err) {
        setError(errorText(t, err));
      }
    },
    [t],
  );
  useEffect(() => {
    void load(applied);
  }, [applied, load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!address.trim()) return;
    try {
      await xenaxio.addSuppression(address.trim());
      setAddress("");
      await load(applied);
    } catch (err) {
      setError(errorText(t, err));
    }
  };
  const remove = async (s: EmailSuppression) => {
    setRemoving(null);
    try {
      await xenaxio.removeSuppression(s.address);
      setEntries((list) => list?.filter((x) => x.address !== s.address) ?? null);
    } catch (err) {
      setError(errorText(t, err));
    }
  };
  const time = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("emailApi.suppressions_intro")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(query.trim());
          }}
        >
          <label className="space-y-1 text-xs font-medium">
            {t("emailApi.search")}
            <input className={field} value={query} maxLength={320} placeholder="example.com" onChange={(e) => setQuery(e.target.value)} />
          </label>
          <Button type="submit" size="sm" variant="outline">
            {t("emailApi.search")}
          </Button>
        </form>
        <form className="flex items-end gap-2" onSubmit={add}>
          <label className="space-y-1 text-xs font-medium">
            {t("emailApi.add_address")}
            <input className={field} type="email" value={address} maxLength={320} placeholder="name@example.com" onChange={(e) => setAddress(e.target.value)} />
          </label>
          <Button type="submit" size="sm" disabled={!address.trim()}>
            {t("emailApi.add")}
          </Button>
        </form>
        <a className="whitespace-nowrap text-sm text-primary hover:underline" href={withBasePath(`/api/admin/email-api/suppressions.csv${suppressionQuery(applied ? { q: applied } : {})}`)} download>
          {t("emailApi.csv")}
        </a>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {!entries ? (
        <Spinner label={t("common.loading")} />
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("emailApi.no_suppressions")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-3 py-2 font-medium">{t("emailApi.address")}</th>
                <th className="px-3 py-2 font-medium">{t("emailApi.reason")}</th>
                <th className="px-3 py-2 font-medium">{t("emailApi.since")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {entries.map((s) => (
                <tr key={s.address} className="align-top">
                  <td className="break-all px-3 py-2">{s.address}</td>
                  <td className="px-3 py-2 text-xs">
                    <div>{t(`emailApi.reason_${s.reason}`)}</div>
                    {s.reply && <div className="text-muted-foreground">{s.reply}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{time(s.createdAt)}</td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => setRemoving(s)}>
                      {t("emailApi.remove")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && (
        <Button variant="outline" size="sm" onClick={() => load(applied, next)}>
          {t("emailApi.more")}
        </Button>
      )}
      <ConfirmDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && void remove(removing)}
        title={t("emailApi.remove")}
        message={t("emailApi.remove_text", { address: removing?.address ?? "" })}
        confirmText={t("emailApi.remove")}
      />
    </div>
  );
}

/** Step 155: programs that only speak SMTP sign in with "api" and the key. */
function SmtpSettings({ smtp }: { smtp: ApiSmtp }) {
  const t = useXT();
  const rows: [string, string, boolean][] = [
    [t("emailApi.smtp_server"), smtp.host, true],
    ...(smtp.portTls ? ([[t("emailApi.smtp_port_tls"), String(smtp.portTls), false]] as [string, string, boolean][]) : []),
    ...(smtp.portStarttls ? ([[t("emailApi.smtp_port_starttls"), String(smtp.portStarttls), false]] as [string, string, boolean][]) : []),
    [t("emailApi.smtp_login"), smtp.login, true],
    [t("emailApi.smtp_password"), t("emailApi.smtp_password_value"), false],
  ];
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-4" data-testid="email-api-smtp">
      <h2 className="text-sm font-medium">{t("emailApi.smtp_title")}</h2>
      <p className="text-xs text-muted-foreground">{t("emailApi.smtp_intro")}</p>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, value, copy]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="flex items-center gap-2">
              <span className={copy ? "font-mono" : undefined}>{value}</span>
              {copy && <CopyButton value={value} />}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
