"use client";

// Domains (T3, C4; step 28: a company can have several). Step 167 D: a domain
// that works is one line, its DNS entries behind a button; a new domain is
// three steps: sign in at the provider, copy the entries, wait for our email.
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { AlertTriangle, CheckCircle, Plus, RefreshCw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { CatchAllSettings } from "@/components/xenaxio/catch-all";
import { CopyButton } from "@/components/xenaxio/copy-button";
import { Notice } from "@/components/xenaxio/ui";
import { type DnsReport, type DnsState, type DomainInfo, errorKey, errorText, type WorkspaceDomain, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { useViewPrefs } from "@/lib/xenaxio/view-prefs";
import { cn } from "@/lib/utils";

const STATE_STYLE: Record<DnsState | "unchecked", string> = {
  ok: "bg-success/15",
  missing: "bg-destructive/15",
  mismatch: "bg-warning/20",
  error: "bg-muted",
  unchecked: "bg-muted",
};

/** Which domains' details the person opened or closed; kept on the platform (rule 10). */
export function parseDomainsView(raw: Record<string, unknown>): { open: Record<string, boolean> } {
  const open = raw.open && typeof raw.open === "object" && !Array.isArray(raw.open) ? Object.entries(raw.open).filter((e): e is [string, boolean] => typeof e[1] === "boolean") : [];
  return { open: Object.fromEntries(open) };
}

/** What the last check says about a connected domain: nothing to do, some entries to look at, or mail at risk. */
export function domainHealth(report: DnsReport | null): { kind: "ok" } | { kind: "look"; count: number } | { kind: "broken" } {
  if (!report) return { kind: "ok" };
  if (!report.mailReady) return { kind: "broken" };
  // The automatic set-up of mail apps is optional; a failed lookup says nothing about the entry.
  const count = report.records.filter((r) => r.purpose !== "autodiscover" && (r.state === "missing" || r.state === "mismatch")).length;
  return count > 0 ? { kind: "look", count } : { kind: "ok" };
}

function Entries({ info, report, short }: { info: DomainInfo; report: DnsReport | null; short: boolean }) {
  const t = useXT();
  return (
    <ul className="space-y-2">
      {info.records.map((record) => {
        const result = report?.records.find((r) => r.name === record.name && r.purpose === record.purpose && r.expected === record.value);
        const state = result?.state ?? "unchecked";
        const values = !short || state === "missing" || state === "mismatch";
        return (
          <li key={`${record.purpose}-${record.name}`} className="space-y-2 rounded-md bg-muted/50 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {t(`domain.purpose_${record.purpose}`)} <span className="text-muted-foreground">({record.type})</span>
              </span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium text-foreground", STATE_STYLE[state])}>{t(`domain.state_${state}`)}</span>
            </div>
            {values && (
              <div className="grid gap-1.5 text-sm">
                {[
                  { label: t("domain.col_name"), value: record.name },
                  { label: t("domain.col_value"), value: record.value, priority: record.priority },
                ].map((row) => (
                  <div key={row.label} className="flex flex-wrap items-start gap-x-2 sm:flex-nowrap">
                    <span className="w-full shrink-0 text-muted-foreground sm:w-20">{row.label}</span>
                    <code className="min-w-0 flex-1 break-all font-mono text-xs leading-5">
                      {row.value}
                      {row.priority !== undefined && <span className="ml-2 text-muted-foreground">({t("domain.priority", { priority: row.priority })})</span>}
                    </code>
                    <CopyButton value={row.value} />
                  </div>
                ))}
              </div>
            )}
            {result && result.state !== "ok" && result.found.length > 0 && <p className="break-all text-xs text-muted-foreground">{t("domain.found", { value: result.found.join(", ") })}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="space-y-2 px-4 py-4">
      <h3 className="font-medium">
        {n}. {title}
      </h3>
      {children}
    </li>
  );
}

/** One domain: a line, and behind it the three steps or the DNS entries. */
function DomainCard({ domain, opened, onOpen, busy, onRemove, onStatus }: { domain: WorkspaceDomain; opened: boolean; onOpen: (open: boolean) => void; busy: boolean; onRemove: () => void; onStatus: () => Promise<void> }) {
  const t = useXT();
  const locale = useLocale();
  const [info, setInfo] = useState<DomainInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [values, setValues] = useState(false);

  useEffect(() => {
    xenaxio
      .domain(domain.id)
      .then(setInfo)
      .catch((err) => setError(t(errorKey(err))));
  }, [t, domain.id]);

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await xenaxio.checkDomain(domain.id);
      setInfo((prev) => (prev ? { ...prev, domain: res.domain, lastCheck: res.report } : prev));
      if (res.domain.status !== domain.status) await onStatus();
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setChecking(false);
    }
  };

  const active = domain.status === "active";
  const report = info?.lastCheck ?? null;
  const health = domainHealth(report);
  const provider = info?.context?.provider;
  const checkRow = (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => void check()} disabled={checking}>
        <RefreshCw className={cn("mr-1.5 h-4 w-4", checking && "animate-spin")} aria-hidden />
        {checking ? t("domain.checking") : t("domain.check")}
      </Button>
      <span className="text-xs text-muted-foreground">{report ? t("domain.last_checked", { time: new Date(report.checkedAt).toLocaleString(locale) }) : t("domain.never_checked")}</span>
    </div>
  );

  return (
    <section aria-label={domain.name} className="divide-y divide-border rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="break-words font-medium">{active ? domain.name : t("domain.pending_title", { domain: domain.name })}</h2>
          {!active ? (
            <p className="text-sm text-muted-foreground">{t("domain.pending_text")}</p>
          ) : info && health.kind === "ok" ? (
            <p className="flex items-start gap-1.5 text-sm">
              <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
              {t("domain.works")}
            </p>
          ) : info && health.kind !== "ok" ? (
            <p className="flex items-start gap-1.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              {health.kind === "look" ? t("domain.works_look", { count: health.count }) : t("domain.broken")}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {t("domain.mailboxes", { count: domain.mailboxes })}
            {domain.primary && ` · ${t("domain.primary")}`}
          </p>
        </div>
        <Button variant="outline" aria-expanded={opened} onClick={() => onOpen(!opened)}>
          {t(active ? (opened ? "domain.details_hide" : "domain.details_show") : opened ? "domain.steps_hide" : "domain.steps_show")}
        </Button>
      </div>
      {error && (
        <div className="px-4 py-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {opened && !info && !error && <p className="px-4 py-3 text-sm text-muted-foreground">{t("common.loading")}</p>}
      {opened && info && !active && (
        <>
          {info.context?.otherMail && (
            <div role="alert" className="flex gap-3 bg-warning/10 px-4 py-4 text-sm">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
              <div className="min-w-0 space-y-1">
                <p className="font-medium">{t("domain.other_mail_title", { domain: domain.name })}</p>
                <p className="break-words">{t("domain.other_mail", { domain: domain.name, mx: info.context.currentMx.join(", ") })}</p>
              </div>
            </div>
          )}
          <ol className="divide-y divide-border">
            <Step n={1} title={provider ? t("domain.step1", { provider }) : t("domain.step1_unknown")}>
              <p className="text-sm text-muted-foreground">{t(provider ? "domain.step1_text" : "domain.step1_text_unknown", { domain: domain.name })}</p>
              {info.context && info.context.nameservers.length > 0 && <p className="break-all font-mono text-xs text-muted-foreground">{t("domain.nameservers", { list: info.context.nameservers.join(", ") })}</p>}
            </Step>
            <Step n={2} title={t("domain.step2")}>
              <p className="text-sm text-muted-foreground">{t("domain.step2_text")}</p>
              <Entries info={info} report={report} short={false} />
              <p className="text-xs text-muted-foreground">{t("domain.name_hint", { domain: domain.name })}</p>
            </Step>
            <Step n={3} title={t("domain.step3")}>
              <p className="text-sm text-muted-foreground">{t("domain.step3_text")}</p>
              {checkRow}
              {report && !report.mailReady && <Notice kind="info">{t("domain.mail_not_ready")}</Notice>}
            </Step>
          </ol>
        </>
      )}
      {opened && info && active && (
        <div className="space-y-3 px-4 py-4">
          <Entries info={info} report={report} short={!values} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {checkRow}
            <Button variant="ghost" size="sm" aria-pressed={values} onClick={() => setValues(!values)}>
              {t(values ? "domain.values_hide" : "domain.values_show")}
            </Button>
          </div>
        </div>
      )}
      {opened && info && (
        <div className="space-y-3 px-4 py-4">
          <CatchAllSettings domain={domain.name} domainId={domain.id} />
          {!domain.primary && (
            <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={onRemove}>
              {t("domain.delete")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

export function DomainsView() {
  const t = useXT();
  const [domains, setDomains] = useState<WorkspaceDomain[] | null>(null);
  const [limit, setLimit] = useState(0);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<WorkspaceDomain | null>(null);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [view, setView] = useViewPrefs("workspace.domains", parseDomainsView);

  const load = useCallback(async () => {
    const res = await xenaxio.domains();
    setDomains(res.domains);
    setLimit(res.limits.maxDomains);
  }, []);

  useEffect(() => {
    load().catch((err) => setNotice({ kind: "error", text: t(errorKey(err)) }));
  }, [load, t]);

  const act = async (run: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      const text = await run();
      await load();
      setNotice({ kind: "success", text });
    } catch (err) {
      setNotice({ kind: "error", text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const domain = await xenaxio.addDomain(name.trim().toLowerCase());
      setName("");
      setAdding(false);
      setView({ open: { ...view.open, [`${domain.id}-${domain.status}`]: true } });
      return t("domain.added", { domain: domain.name });
    });
  };

  if (!domains) return notice ? <Notice kind="error">{notice.text}</Notice> : <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;
  const firstPending = domains.find((d) => d.status !== "active")?.id;
  const full = domains.length >= limit;

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{full ? t("domain.limit_reached", { limit }) : t("domain.count", { count: domains.length, limit })}</span>
        {!full && !adding && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            {t("domain.add")}
          </Button>
        )}
      </div>
      {adding && !full && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-4" noValidate>
          <Input
            autoFocus
            aria-label={t("domain.add_label")}
            placeholder={t("domain.add_placeholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoCapitalize="none"
            spellCheck={false}
            className="min-w-0 flex-1 basis-48"
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            {t("domain.add")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
            {t("common.cancel")}
          </Button>
        </form>
      )}
      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}
      {domains.map((d) => (
        <DomainCard
          // A domain that has just been connected starts anew: one line, closed.
          key={`${d.id}-${d.status}`}
          domain={d}
          // Until the person chooses, only the first domain to connect shows its steps.
          opened={view.open[`${d.id}-${d.status}`] ?? d.id === firstPending}
          onOpen={(open) => setView({ open: { ...view.open, [`${d.id}-${d.status}`]: open } })}
          busy={busy}
          onRemove={() => setRemoving(d)}
          onStatus={() => load().catch(() => undefined)}
        />
      ))}
      <ConfirmDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("domain.delete")}
        message={removing ? t("domain.delete_confirm", { domain: removing.name }) : ""}
        confirmText={t("domain.delete")}
        cancelText={t("common.cancel")}
        variant="destructive"
        onConfirm={() => {
          const domain = removing;
          setRemoving(null);
          if (!domain) return;
          void act(async () => {
            await xenaxio.deleteDomain(domain.id);
            return t("domain.deleted", { domain: domain.name });
          });
        }}
      />
    </div>
  );
}
