"use client";

// xenaxio stage E4, part C (platform step 157): the test run of a draft. The
// author starts it with the form (or the words, or a mail) of the trigger, then
// answers for whoever the run waits for and moves time on; nothing is sent and
// nobody is asked. The path shows on the graph and here, with the card fields
// each step set; what the run would have sent is listed. Theme colours only.
import { useState } from "react";
import { ChevronsRight, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/xenaxio/ui";
import { errorText, type FlowTestRun, type FlowTestRunPart, type FlowTestStart, type FlowTraceEntry, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { inputCls } from "./inputs";
import { isObj, textIn, type FlowFile } from "./model";

type Trigger = NonNullable<FlowTestStart["trigger"]>;
const TRIGGERS: Trigger[] = ["manual", "message", "mail", "schedule", "webhook"];
const textareaCls = "w-full rounded-md border border-input bg-background px-2 py-1 text-sm";

/** Which steps the run went through, where it stands and which arrows it took — for the graph. */
export interface TestPath {
  steps: Record<string, "visited" | "current" | "failed">;
  edges: Set<string>;
}

/** The path of the parts of a test run that ran in a scope: the run itself (main) or its branches (a subflow). */
export function pathOf(parts: FlowTestRunPart[]): TestPath {
  const steps: TestPath["steps"] = {};
  const edges = new Set<string>();
  for (const part of parts) {
    const seq = part.trace;
    seq.forEach((e, i) => {
      if (steps[e.step] !== "failed") steps[e.step] = e.error || e.out === "error" ? "failed" : "visited";
      const next = seq[i + 1];
      if (next && next.step !== e.step) edges.add(`${e.step}->${next.step}`);
    });
    if (part.status === "waiting" && part.wait?.kind !== "children") steps[part.step] = "current";
  }
  return { steps, edges };
}

export function TestPanel({
  flowId,
  file,
  language,
  run,
  onRun,
  onSelectStep,
  onClose,
  beforeStart,
  disabled,
}: {
  flowId: string;
  file: FlowFile;
  language: string;
  run: FlowTestRun | null;
  onRun: (run: FlowTestRun | null) => void;
  onSelectStep: (step: string) => void;
  onClose: () => void;
  /** Saves what is still unsaved: the test starts on the draft as it is. */
  beforeStart: () => Promise<void>;
  disabled?: string;
}) {
  const t = useXT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (fn: () => Promise<FlowTestRun>) => {
    setBusy(true);
    setError(null);
    try {
      onRun(await fn());
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const parts: FlowTestRunPart[] = run ? [run, ...run.branches] : [];
  const waiting = parts.filter((p) => p.status === "waiting" && p.wait && p.wait.kind !== "children");
  const sent = parts.flatMap((p) => p.sent.map((s) => ({ ...s, run: p.number })));
  const optionLabel = (o: string) => textIn(isObj(file.texts) ? file.texts[`option_${o}`] : undefined, language) || o;

  return (
    <div className="space-y-4" data-testid="flow-test">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{run ? t("flow_editor.test_run", { number: run.number }) : t("flow_editor.test_title")}</h2>
          {run && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {t(`flow_editor.test_status_${run.status}`)}
              {run.result ? ` · ${t("flow_editor.test_result", { result: run.result })}` : ""}
            </p>
          )}
        </div>
        <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={onClose} title={t("flow_editor.test_close")} aria-label={t("flow_editor.test_close")}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("flow_editor.test_note")}</p>
      {error && <Notice kind="error">{error}</Notice>}

      {!run ? (
        <StartForm
          file={file}
          busy={busy}
          disabled={disabled}
          onStart={(body) =>
            void act(async () => {
              await beforeStart();
              return xenaxio.flows.test(flowId, body);
            })
          }
        />
      ) : (
        <>
          {waiting.map((p) => (
            <WaitCard
              key={p.id}
              part={p}
              branch={p.id === run.id ? undefined : p.number}
              optionLabel={optionLabel}
              busy={busy}
              onAnswer={(body) => void act(() => xenaxio.flows.testAnswer(run.id, { ...body, ...(p.id === run.id ? {} : { branch: p.id }) }))}
              onForward={() => void act(() => xenaxio.flows.testForward(run.id))}
            />
          ))}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onRun(null)}>
            {t("flow_editor.test_again")}
          </Button>

          <section aria-label={t("flow_editor.test_sent")} className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground">{t("flow_editor.test_sent")}</h3>
            {sent.length === 0 && <p className="text-sm text-muted-foreground">{t("flow_editor.test_sent_none")}</p>}
            <ul className="space-y-2">
              {sent.map((s, i) => (
                <li key={i} className="rounded-md border border-border bg-muted/40 p-2 text-sm" data-testid="flow-test-sent">
                  <p className="text-xs text-muted-foreground">
                    {t(`flow_editor.test_kind_${s.kind}`)} · <span className="font-mono">{s.step}</span>
                    {s.to?.length ? ` · ${t("flow_editor.test_to", { to: s.to.join(", ") })}` : ""}
                  </p>
                  {s.subject && <p className="font-medium">{s.subject}</p>}
                  <p className="whitespace-pre-wrap break-words">{s.text}</p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label={t("flow_editor.test_path")} className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground">{t("flow_editor.test_path")}</h3>
            {parts.map((p) =>
              p.trace.length ? (
                <div key={p.id}>
                  {p.id !== run.id && <p className="pt-1 text-xs text-muted-foreground">{t("flow_editor.test_branch", { number: p.number })}</p>}
                  <ol className="space-y-1">
                    {p.trace.map((e, i) => (
                      <TraceRow key={i} entry={e} onSelect={() => onSelectStep(e.step)} />
                    ))}
                  </ol>
                </div>
              ) : null,
            )}
          </section>

          <section aria-label={t("flow_editor.test_card")} className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground">{t("flow_editor.test_card")}</h3>
            <Values values={run.card} />
          </section>
        </>
      )}
    </div>
  );
}

function StartForm({ file, busy, disabled, onStart }: { file: FlowFile; busy: boolean; disabled?: string; onStart: (body: FlowTestStart) => void }) {
  const t = useXT();
  const triggers = TRIGGERS.filter((k) => isObj(file.trigger) && k in file.trigger);
  const [trigger, setTrigger] = useState<Trigger | undefined>(triggers[0]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [text, setText] = useState("");
  const [subject, setSubject] = useState("");
  const tr = isObj(file.trigger) ? file.trigger : {};
  const manual = isObj(tr.manual) ? tr.manual : {};
  const fields = Array.isArray(manual.fields) ? (manual.fields as unknown[]).filter((f): f is string => typeof f === "string") : [];
  const card = isObj(file.card) ? file.card : {};

  const submit = () => {
    if (trigger === "manual") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(values)) if (v !== "" && v !== undefined) out[k] = card[k] === "number" ? Number(v) : v;
      onStart({ trigger, card: out });
    } else if (trigger === "message") onStart({ trigger, text });
    else if (trigger === "mail") onStart({ trigger, subject, text });
    else onStart({ trigger });
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {triggers.length > 1 && (
        <label className="block space-y-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t("flow_editor.tab_trigger")}</span>
          <select className={inputCls} value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)}>
            {triggers.map((k) => (
              <option key={k} value={k}>
                {t(`flow_editor.trigger_${k === "webhook" ? "other" : k}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {trigger === "manual" &&
        fields.map((name) => {
          const type = card[name];
          const v = values[name];
          const set = (x: unknown) => setValues((cur) => ({ ...cur, [name]: x }));
          return (
            <label key={name} className="block space-y-1 text-sm">
              <span className="font-mono text-xs text-muted-foreground">{name}</span>
              {type === "boolean" ? (
                <input type="checkbox" className="block" checked={v === true} onChange={(e) => set(e.target.checked)} />
              ) : Array.isArray(type) ? (
                <select className={inputCls} value={String(v ?? "")} onChange={(e) => set(e.target.value)}>
                  <option value="" />
                  {type.map((o) => (
                    <option key={String(o)} value={String(o)}>
                      {String(o)}
                    </option>
                  ))}
                </select>
              ) : (
                <input className={inputCls} type={type === "number" ? "number" : type === "date" ? "date" : "text"} value={String(v ?? "")} onChange={(e) => set(e.target.value)} />
              )}
            </label>
          );
        })}
      {trigger === "mail" && (
        <label className="block space-y-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t("flow_editor.test_subject")}</span>
          <input className={inputCls} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
      )}
      {(trigger === "message" || trigger === "mail") && (
        <label className="block space-y-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t(trigger === "mail" ? "flow_editor.test_mail_text" : "flow_editor.test_text")}</span>
          <textarea className={textareaCls} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      {(trigger === "schedule" || trigger === "webhook") && <p className="text-sm text-muted-foreground">{t("flow_editor.test_no_input")}</p>}
      {disabled && <p className="text-sm text-destructive">{disabled}</p>}
      <Button type="submit" size="sm" disabled={busy || !!disabled || !trigger || (trigger === "message" && !text.trim())}>
        {t("flow_editor.test_start")}
      </Button>
    </form>
  );
}

function WaitCard({
  part,
  branch,
  optionLabel,
  busy,
  onAnswer,
  onForward,
}: {
  part: FlowTestRunPart;
  branch?: string;
  optionLabel: (o: string) => string;
  busy: boolean;
  onAnswer: (body: { option?: string; comment?: string; text?: string }) => void;
  onForward: () => void;
}) {
  const t = useXT();
  const [text, setText] = useState("");
  const w = part.wait!;
  const who = (w.who ?? []).join(", ");
  const timer = part.timers.filter((x) => x.key.startsWith(`${w.id}|`)).sort((a, b) => a.at.localeCompare(b.at))[0];
  return (
    <section className="space-y-2 rounded-md border border-warning bg-warning/10 p-3" aria-label={t("flow_editor.test_waits")} data-testid="flow-test-wait">
      <p className="text-sm font-medium">
        {branch && <span className="mr-1 text-xs text-muted-foreground">{t("flow_editor.test_branch", { number: branch })} ·</span>}
        {w.kind === "time"
          ? t("flow_editor.test_wait_time", { at: timer ? new Date(timer.at).toLocaleString() : "—" })
          : t(`flow_editor.test_wait_${w.kind}`, { who: who || "—" })}
        <span className="ml-1 font-mono text-xs text-muted-foreground">{part.step}</span>
      </p>
      {w.kind === "confirm" && w.draft && (
        <div className="rounded border border-border bg-background p-2 text-sm">
          <p className="text-xs text-muted-foreground">{t("flow_editor.test_to", { to: w.draft.to.join(", ") })}</p>
          {w.draft.subject && <p className="font-medium">{w.draft.subject}</p>}
          <p className="whitespace-pre-wrap break-words">{w.draft.text}</p>
        </div>
      )}
      {(w.kind === "decide" || w.kind === "confirm") && (
        <>
          <p className="text-xs text-muted-foreground">{t("flow_editor.test_answer_as", { who: who || "—" })}</p>
          <div className="flex flex-wrap gap-2">
            {(w.options ?? []).map((o) => {
              const needsText = o === "edit" || o === "question";
              return (
                <Button key={o} size="sm" variant={o === "send" ? "default" : "outline"} disabled={busy || (needsText && !text.trim())} onClick={() => onAnswer({ option: o, ...(text.trim() ? { comment: text.trim() } : {}) })}>
                  {w.kind === "confirm" ? t(`flow_editor.test_confirm_${o}`) : optionLabel(o)}
                </Button>
              );
            })}
          </div>
          <input className={inputCls} placeholder={t("flow_editor.test_comment")} aria-label={t("flow_editor.test_comment")} value={text} onChange={(e) => setText(e.target.value)} />
        </>
      )}
      {(w.kind === "ask" || w.kind === "message" || w.kind === "reply") && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            onAnswer({ text: text.trim() });
            setText("");
          }}
        >
          <textarea className={textareaCls} rows={3} aria-label={t("flow_editor.test_answer_as", { who: who || "—" })} placeholder={t("flow_editor.test_answer_as", { who: who || "—" })} value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>
            {t("flow_editor.test_reply")}
          </Button>
        </form>
      )}
      {(w.kind === "time" || timer) && (
        <Button size="sm" variant={w.kind === "time" ? "default" : "outline"} disabled={busy || !timer} onClick={onForward}>
          <ChevronsRight className="mr-1 h-4 w-4" />
          {t("flow_editor.test_forward")}
        </Button>
      )}
    </section>
  );
}

function TraceRow({ entry, onSelect }: { entry: FlowTraceEntry; onSelect: () => void }) {
  const failed = !!entry.error || entry.out === "error";
  return (
    <li className={cn("rounded-md border px-2 py-1 text-sm", failed ? "border-destructive" : "border-border")}>
      <button type="button" className="flex w-full items-baseline gap-2 text-left hover:underline" onClick={onSelect}>
        <span className="font-mono text-xs">{entry.step}</span>
        <span className={cn("text-xs", failed ? "text-destructive" : "text-muted-foreground")}>→ {entry.out}</span>
      </button>
      {entry.error && <p className="text-xs text-destructive">{entry.error}</p>}
      {entry.set && <Values values={entry.set} />}
    </li>
  );
}

function Values({ values }: { values: Record<string, unknown> }) {
  const entries = Object.entries(values);
  if (entries.length === 0) return <p className="text-xs text-muted-foreground">—</p>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-xs">
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-mono text-muted-foreground">{k}</dt>
          <dd className="min-w-0 truncate" title={show(v)}>
            {show(v)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A value as a person reads it: a person or a row by its name, a row as "field: value" pairs. */
function show(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map((x) => show(x, depth + 1)).join(", ");
  if (isObj(v)) {
    if (typeof v.name === "string") return v.name;
    if (depth > 1) return "…";
    return Object.entries(v)
      .filter(([k]) => !k.startsWith("_"))
      .map(([k, x]) => `${k}: ${show(x, depth + 1)}`)
      .join(", ");
  }
  return JSON.stringify(v);
}
