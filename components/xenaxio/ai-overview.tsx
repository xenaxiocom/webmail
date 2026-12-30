"use client";

// Platform step 167, part D: "Administration → AI → Overview" in everyday
// terms: on or off, how much of the month is used, who can use it and what it
// may do. Models, limits in numbers and the speech server are on their own
// pages under Advanced (ai-limits.tsx, ai-own-model.tsx).
import { type ReactNode, useCallback, useEffect, useId, useState } from "react";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ToggleSwitch } from "@/components/settings/settings-section";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { CustomModelHealth } from "@/components/xenaxio/custom-model-list";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import { type AiAdmin, errorText, type ScheduleSettings, type TranscriptionMode, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";

/** From this many people on, the list gets a search field. */
const SEARCH_FROM = 10;

/** The company's AI settings, loaded again after every change. */
export function useAiAdmin() {
  const t = useXT();
  const [data, setData] = useState<AiAdmin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await xenaxio.aiAdmin());
      setError(null);
    } catch (err) {
      setError(errorText(t, err));
    }
  }, [t]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, load };
}

/** What a change is doing and how it ended, for the settings that save at once. */
export function useAiChange(load: () => Promise<void>) {
  const t = useXT();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const change = async (run: () => Promise<unknown>, done?: (result: unknown) => string) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await run();
      setMessage({ kind: "success", text: done?.(result) ?? t("aiadmin.saved") });
      await load();
    } catch (err) {
      setMessage({ kind: "error", text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, change };
}

export const percentOf = (used: number, limit: number) => (limit > 0 ? Math.round((used / limit) * 100) : 0);

export function UsageBar({ percent, warnPercent, label }: { percent: number; warnPercent: number; label: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)}>
      <div className={cn("h-full rounded-full", percent >= 100 ? "bg-destructive" : percent >= warnPercent ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

function SwitchRow({ title, text, checked, disabled, onChange }: { title: string; text?: ReactNode; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        {text && <div className="text-sm text-muted-foreground">{text}</div>}
      </div>
      <ToggleSwitch checked={checked} disabled={disabled} ariaLabel={title} onChange={onChange} />
    </div>
  );
}

/**
 * Where voice messages are turned into text when it is switched on here: with
 * an own model on the company's own server if one is set up, else at Xenaxio.
 * Null: there is nothing yet that could do it.
 */
export function transcriptionWhenOn(data: Pick<AiAdmin, "provider" | "transcription">): TranscriptionMode | null {
  const v = data.transcription;
  if (!v) return null;
  if (v.mode !== "off") return v.mode;
  const own: TranscriptionMode | null = v.ownServer?.check?.ok ? "own_server" : v.customModel ? "custom" : null;
  const platform: TranscriptionMode | null = v.platformModel ? "xenaxio" : null;
  return data.provider === "custom" ? (own ?? platform) : (platform ?? own);
}

function MayDo({ data, busy, change }: { data: AiAdmin; busy: boolean; change: ReturnType<typeof useAiChange>["change"] }) {
  const t = useXT();
  const [asking, setAsking] = useState(false);
  const { schedules, transcription, translation } = data;
  const saveSchedules = (part: Partial<ScheduleSettings>) => {
    if (!schedules) return;
    const { enabled, sendAllowed, maxPerUser, runsPerDay, minIntervalMinutes } = schedules;
    void change(
      () => xenaxio.saveScheduleSettings({ enabled, sendAllowed, maxPerUser, runsPerDay, minIntervalMinutes, ...part }),
      (res) => {
        const { paused } = res as { paused: number };
        return paused > 0 ? t("aiadmin.can_schedule_paused", { count: paused }) : t("aiadmin.saved");
      },
    );
  };
  const speech = transcriptionWhenOn(data);

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t("aiadmin.can_title")}</h2>
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {schedules && (
          <SwitchRow
            title={t("aiadmin.can_schedule")}
            text={schedules.active > 0 ? t("aiadmin.can_schedule_active", { count: schedules.active }) : t("aiadmin.can_schedule_text")}
            checked={schedules.enabled}
            disabled={busy}
            onChange={(on) => (on || schedules.active === 0 ? saveSchedules({ enabled: on }) : setAsking(true))}
          />
        )}
        {schedules && (
          <SwitchRow
            title={t("aiadmin.can_send")}
            text={t(schedules.sendAllowed ? "aiadmin.can_send_on" : "aiadmin.can_send_off")}
            checked={schedules.sendAllowed}
            disabled={busy || !schedules.enabled}
            onChange={(sendAllowed) => saveSchedules({ sendAllowed })}
          />
        )}
        {transcription && (
          <SwitchRow
            title={t("aiadmin.can_transcribe")}
            text={
              speech === null ? (
                <>
                  {t("aiadmin.can_transcribe_none")}{" "}
                  <Link href="/workspace/ai/limits" className="text-primary underline underline-offset-4">
                    {t("aiadmin.limits_title")}
                  </Link>
                </>
              ) : (
                t(speech === "xenaxio" ? "aiadmin.can_transcribe_xenaxio" : "aiadmin.can_transcribe_own")
              )
            }
            checked={transcription.mode !== "off"}
            disabled={busy || speech === null}
            onChange={(on) => void change(() => xenaxio.setTranscription({ mode: on && speech ? speech : "off" }))}
          />
        )}
        {translation && (
          <SwitchRow title={t("aiadmin.can_translate")} text={t("aiadmin.can_translate_text")} checked={translation.enabled} disabled={busy} onChange={(on) => void change(() => xenaxio.setTranslation(on))} />
        )}
      </div>
      <Link href="/workspace/ai/permissions" className="inline-block text-sm text-primary underline underline-offset-4">
        {t("aiadmin.can_more")}
      </Link>
      <ConfirmDialog
        isOpen={asking}
        onClose={() => setAsking(false)}
        title={t("aiadmin.can_schedule_off_title")}
        message={t("aiadmin.can_schedule_off", { count: schedules?.active ?? 0 })}
        confirmText={t("aiadmin.switch_off")}
        cancelText={t("common.cancel")}
        onConfirm={() => {
          setAsking(false);
          saveSchedules({ enabled: false });
        }}
      />
    </section>
  );
}

function WhoCanUse({ data, busy, change }: { data: AiAdmin; busy: boolean; change: ReturnType<typeof useAiChange>["change"] }) {
  const t = useXT();
  const locale = useLocale();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const own = data.provider === "custom";
  const people = data.users.filter((u) => u.status === "active").sort((a, b) => b.tokens - a.tokens || a.displayName.localeCompare(b.displayName, locale));
  const asked = query.trim().toLowerCase();
  const shown = people.filter((u) => `${u.displayName} ${u.email}`.toLowerCase().includes(asked));

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t("aiadmin.who_title")}</h2>
      {people.length > SEARCH_FROM && (
        <div>
          <label htmlFor={searchId} className="sr-only">
            {t("users.find")}
          </label>
          <Input id={searchId} type="search" placeholder={t("users.find_hint")} value={query} onChange={(e) => setQuery(e.target.value)} className="sm:max-w-xs" />
        </div>
      )}
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {shown.map((u) => {
          const percent = percentOf(u.tokens, data.limits.userMonthlyTokens);
          return (
            <li key={u.id} className="flex items-center gap-4 px-4 py-2.5">
              <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                <span className="block min-w-0 flex-1 truncate">{u.displayName}</span>
                {!own && u.tokens > 0 && (
                  <span className={cn("block shrink-0 text-sm", percent >= 100 ? "text-destructive" : "text-muted-foreground")}>
                    {percent >= 100 ? t("aiadmin.who_paused") : percent < 1 ? t("aiadmin.who_share_low") : t("aiadmin.who_share", { percent })}
                  </span>
                )}
              </div>
              <ToggleSwitch checked={u.aiEnabled} disabled={busy} ariaLabel={t("aiadmin.who_switch", { name: u.displayName })} onChange={(on) => void change(() => xenaxio.setUserAi(u.id, on))} />
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-4 py-3 text-sm text-muted-foreground">{t("users.none")}</li>}
      </ul>
    </section>
  );
}

export function AiOverview() {
  const t = useXT();
  const locale = useLocale();
  const { data, error, load } = useAiAdmin();
  const { busy, message, change } = useAiChange(load);

  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Spinner label={t("common.loading")} />;

  const own = data.provider === "custom";
  const percent = percentOf(data.tenantTokens, data.limits.tenantMonthlyTokens);
  const [year, month] = data.month.split("-").map(Number);
  const restart = new Date(Date.UTC(year, month, 1)).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <div className="max-w-2xl space-y-8">
      {(message || error) && <Notice kind={error ? "error" : (message?.kind ?? "error")}>{error ?? message?.text}</Notice>}
      {!data.configured && (
        <Notice kind="info">
          {t("aiadmin.not_configured")}{" "}
          <Link href="/workspace/ai/own-model" className="underline underline-offset-4">
            {t("ownmodel.title")}
          </Link>
        </Notice>
      )}
      {own && data.custom?.health.status === "down" && <CustomModelHealth health={data.custom.health} />}

      <section className="divide-y divide-border rounded-lg border border-border bg-card">
        <SwitchRow
          title={t("aiadmin.company")}
          text={t(data.companyEnabled ? "aiadmin.company_on" : "aiadmin.company_off")}
          checked={data.companyEnabled}
          disabled={busy}
          onChange={(enabled) => void change(() => xenaxio.setAiAdmin({ enabled }))}
        />
        <div className="space-y-2 px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-medium">{t("aiadmin.month_used")}</h2>
            {!own && <span className="tabular-nums">{t("aiadmin.month_percent", { percent })}</span>}
          </div>
          {own ? (
            <p className="text-sm text-muted-foreground">{t("aiadmin.usage_custom", { used: data.tenantTokens.toLocaleString(locale) })}</p>
          ) : (
            <>
              <UsageBar percent={percent} warnPercent={data.warnShare * 100} label={t("aiadmin.month_used")} />
              <p className={cn("text-sm", percent >= 100 ? "text-destructive" : "text-muted-foreground")}>{t(percent >= 100 ? "aiadmin.month_paused" : "aiadmin.month_note", { date: restart })}</p>
            </>
          )}
        </div>
      </section>

      <WhoCanUse data={data} busy={busy} change={change} />
      <MayDo data={data} busy={busy} change={change} />

      <p className="text-sm text-muted-foreground">
        {own ? t("aiadmin.data_own", { model: data.custom?.model ?? "" }) : data.platformConfigured && t("aiadmin.data_xenaxio")}{" "}
        <Link href="/workspace/ai/own-model" className="text-primary underline underline-offset-4">
          {t(own ? "aiadmin.data_own_link" : "aiadmin.data_xenaxio_link")}
        </Link>
      </p>
    </div>
  );
}
