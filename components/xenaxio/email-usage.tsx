"use client";

// Step 154, part E: the "Nutzung" tab of the email API — messages today against the company's
// daily limit (the operator sets it) and per day over the last 30 days, failed ones apart.
// Colours only from the theme (rule 11).
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import { type EmailApiUsage, errorText, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

export function Usage() {
  const t = useXT();
  const locale = useLocale();
  const [usage, setUsage] = useState<EmailApiUsage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    xenaxio
      .emailApiUsage()
      .then(setUsage)
      .catch((err) => setError(errorText(t, err)));
  }, [t]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!usage) return <Spinner label={t("common.loading")} />;

  const share = usage.dailyLimit > 0 ? Math.min(100, Math.round((usage.today / usage.dailyLimit) * 100)) : 100;
  const peak = Math.max(1, ...usage.days.map((d) => d.count));
  const total = usage.days.reduce((n, d) => n + d.count, 0);
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", weekday: "short" });

  return (
    <div className="space-y-4">
      <section className="space-y-2 rounded-lg border border-border bg-card p-4" data-testid="usage-today">
        <p className="text-sm font-medium">{t("emailApi.usage_today", { today: usage.today, limit: usage.dailyLimit })}</p>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={usage.today} aria-valuemin={0} aria-valuemax={usage.dailyLimit}>
          <div className={share >= 90 ? "h-full bg-destructive" : share >= 70 ? "h-full bg-warning" : "h-full bg-primary"} style={{ width: `${share}%` }} />
        </div>
        <p className="text-xs text-muted-foreground">{t("emailApi.usage_limit_note")}</p>
        {usage.campaigns && (
          <p className="text-xs text-muted-foreground" data-testid="usage-campaigns">
            {t("emailApi.usage_campaigns", { today: usage.campaigns.today, limit: usage.campaigns.dailyLimit })}
          </p>
        )}
      </section>

      <section className="space-y-2 rounded-lg border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("emailApi.usage_days", { total })}</p>
        <ul className="space-y-1" data-testid="usage-days">
          {[...usage.days].reverse().map((d) => (
            <li key={d.day} className="grid grid-cols-[7rem_1fr_4rem] items-center gap-2 text-xs">
              <span className="text-muted-foreground">{day(d.day)}</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted">
                <span className="block h-full bg-primary" style={{ width: `${Math.round((d.count / peak) * 100)}%` }} />
              </span>
              <span className="text-right tabular-nums">
                {d.count}
                {d.failed > 0 && <span className="text-destructive"> · {d.failed}✕</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
