"use client";

// Platform step 167, part D: "Administration → Advanced → Limits and models":
// the settings of the company's AI that need technical knowledge, moved here
// from the AI page: model, model profiles, long tasks, numbers for scheduled
// tasks, the speech server, the anonymous numbers and the use in tokens.
import { useLocale } from "next-intl";
import { useAiAdmin, useAiChange, percentOf, UsageBar } from "@/components/xenaxio/ai-overview";
import { AnswerSettings } from "@/components/xenaxio/answer-settings";
import { ModelProfiles } from "@/components/xenaxio/model-profiles";
import { ScheduleSettings } from "@/components/xenaxio/schedule-settings";
import { TranscriptionSettings } from "@/components/xenaxio/transcription-settings";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import { type AiAdmin, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

/** The month's use in tokens, for the company and per person. */
function TokenUsage({ data }: { data: AiAdmin }) {
  const t = useXT();
  const locale = useLocale();
  const n = (v: number) => v.toLocaleString(locale);
  const own = data.provider === "custom";
  const month = new Date(`${data.month}-01T12:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const warnPercent = data.warnShare * 100;
  const company = own ? t("aiadmin.usage_custom", { used: n(data.tenantTokens) }) : t("aiadmin.usage_company", { used: n(data.tenantTokens), limit: n(data.limits.tenantMonthlyTokens) });
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <h2 className="font-medium">{t("aiadmin.usage", { month })}</h2>
      <p className="text-sm">{company}</p>
      {!own && <UsageBar percent={percentOf(data.tenantTokens, data.limits.tenantMonthlyTokens)} warnPercent={warnPercent} label={company} />}
      <ul className="divide-y divide-border">
        {data.users
          .filter((u) => u.aiEnabled || u.tokens > 0)
          .map((u) => {
            const used = own ? t("aiadmin.usage_custom_person", { used: n(u.tokens) }) : t("aiadmin.usage_person", { used: n(u.tokens), limit: n(data.limits.userMonthlyTokens) });
            return (
              <li key={u.id} className="space-y-1 py-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{u.displayName}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{used}</span>
                </div>
                {!own && <UsageBar percent={percentOf(u.tokens, data.limits.userMonthlyTokens)} warnPercent={warnPercent} label={`${u.displayName}: ${used}`} />}
              </li>
            );
          })}
      </ul>
      {!own && <p className="text-xs text-muted-foreground">{t("aiadmin.limit_note")}</p>}
    </section>
  );
}

export function AiLimits() {
  const t = useXT();
  const { data, error, load } = useAiAdmin();
  const { busy, message, change } = useAiChange(load);

  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Spinner label={t("common.loading")} />;

  const own = data.provider === "custom";
  return (
    <div className="max-w-2xl space-y-6">
      <p className="text-sm text-muted-foreground">{t("aiadmin.limits_intro")}</p>
      {(message || error) && <Notice kind={error ? "error" : (message?.kind ?? "error")}>{error ?? message?.text}</Notice>}

      {!own && data.platformConfigured && (
        <section className="space-y-2 rounded-lg border border-border bg-card p-4">
          <label htmlFor="ai-model" className="font-medium">
            {t("aiadmin.model")}
          </label>
          <p className="text-sm text-muted-foreground">{t("aiadmin.model_hint")}</p>
          <select
            id="ai-model"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={data.model}
            disabled={busy}
            onChange={(e) => {
              const model = e.target.value;
              void change(() => xenaxio.setAiAdmin({ model }));
            }}
          >
            {data.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </section>
      )}
      {data.profiles && <ModelProfiles value={data.profiles} companyModel={own ? (data.custom?.model ?? "") : data.model} onSaved={load} />}
      {data.answers && <AnswerSettings value={data.answers} onSaved={load} />}
      {data.schedules && <ScheduleSettings value={data.schedules} onSaved={load} />}
      {data.transcription && <TranscriptionSettings value={data.transcription} hasOwnServer={!!data.custom} onSaved={load} />}
      {/* Step 146: the company's part in the platform's anonymous numbers. */}
      {data.qualityStats !== undefined && (
        <section className="space-y-2 rounded-lg border border-border bg-card p-4">
          <h2 className="font-medium">{t("quality.company_title")}</h2>
          <p className="text-sm text-muted-foreground">{t("quality.company_intro")}</p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={data.qualityStats}
              disabled={busy}
              onChange={(e) => {
                const on = e.target.checked;
                void change(() => xenaxio.setQualityStats(on));
              }}
            />
            {t("quality.company_switch")}
          </label>
        </section>
      )}
      <TokenUsage data={data} />
    </div>
  );
}
