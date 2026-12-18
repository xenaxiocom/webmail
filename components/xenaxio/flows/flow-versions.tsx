"use client";

// xenaxio stage E4 (platform step 157): a flow a person builds. "Neuer Vorgang"
// starts a run with the form of a manual trigger (or in words for a flow that
// starts on a message); the versions of a flow — the draft, the active one and
// earlier ones to go back to — and switching one on.
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Notice } from "@/components/xenaxio/ui";
import { withBasePath } from "@/lib/browser-navigation";
import { errorText, type FlowDetail, type FlowFormField, type FlowNeeds, type FlowVersion, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

type Msg = { kind: "error" | "success" | "info"; text: string } | null;
export type FlowStart = FlowDetail["start"];

/** A label for a card field: "delivery_date" → "Delivery date". */
export function fieldLabel(name: string): string {
  const s = name.replace(/[_-]+/g, " ").trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : name;
}

/** The value of one form field as the API wants it; empty fields are left out. */
export function formValue(type: unknown, raw: string | boolean): unknown {
  if (typeof raw === "boolean") return raw;
  if (raw.trim() === "") return undefined;
  if (type === "number") return Number(raw.replace(",", "."));
  if (type === "integer") return Number.parseInt(raw, 10);
  if (type === "datetime") return new Date(raw).toISOString();
  return raw;
}

function FieldInput({ field, value, onChange }: { field: FlowFormField; value: string | boolean; onChange: (v: string | boolean) => void }) {
  const id = `flow-field-${field.name}`;
  const type = field.type;
  if (Array.isArray(type)) {
    return (
      <select id={id} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={String(value)} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {type.map((o) => (
          <option key={String(o)} value={String(o)}>
            {String(o)}
          </option>
        ))}
      </select>
    );
  }
  if (type === "boolean") return <input id={id} type="checkbox" className="h-4 w-4" checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  if (type === "text") {
    return <textarea id={id} rows={3} className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm" value={String(value)} onChange={(e) => onChange(e.target.value)} />;
  }
  const inputType =
    type === "number" || type === "integer" ? "number" : type === "date" ? "date" : type === "datetime" ? "datetime-local" : type === "email" ? "email" : type === "phone" ? "tel" : "text";
  return <Input id={id} type={inputType} step={type === "number" ? "any" : undefined} value={String(value)} onChange={(e) => onChange(e.target.value)} />;
}

/**
 * "Neuer Vorgang": a person of the flow starts a run — with the form of a
 * manual trigger, or in words for a flow that starts on a message.
 */
export function NewRun({ flowId, start, onStarted }: { flowId: string; start: FlowStart; onStarted: () => void }) {
  const t = useXT();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  if (!start || (start.kind !== "manual" && start.kind !== "message")) return null;
  const fields = start.kind === "manual" ? start.fields.filter((f) => f.type !== "file") : [];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const card: Record<string, unknown> = {};
      for (const f of fields) {
        const v = formValue(f.type, values[f.name] ?? (f.type === "boolean" ? false : ""));
        if (v !== undefined) card[f.name] = v;
      }
      const run = await xenaxio.flows.startRun(flowId, start.kind === "manual" ? { card } : { text: text.trim() });
      setMsg({ kind: "success", text: t("flows.run_started", { number: run.number }) });
      setValues({});
      setText("");
      setOpen(false);
      onStarted();
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {!open ? (
        <Button size="sm" onClick={() => setOpen(true)}>
          {t("flows.run_new")}
        </Button>
      ) : (
        <form onSubmit={submit} className="space-y-3 rounded-md border border-border p-3">
          <h4 className="text-sm font-medium">{t("flows.run_new")}</h4>
          {start.kind === "message" ? (
            <Field label={t("flows.run_new_text")} htmlFor="flow-run-text">
              <textarea id="flow-run-text" rows={3} required className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          ) : fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("flows.run_new_no_fields")}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((f) => (
                <Field key={f.name} label={fieldLabel(f.name)} htmlFor={`flow-field-${f.name}`}>
                  <FieldInput field={f} value={values[f.name] ?? (f.type === "boolean" ? false : "")} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />
                </Field>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {t("flows.run_new_start")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {t("flows.cancel")}
            </Button>
          </div>
        </form>
      )}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </div>
  );
}

/** What a version still needs before the flow can run, in words. */
export function needsText(t: ReturnType<typeof useXT>, needs: FlowNeeds): string | null {
  const parts = [
    ...(needs.params.length ? [t("flows.needs_params", { names: needs.params.join(", ") })] : []),
    ...(needs.connections.length ? [t("flows.needs_connections", { names: needs.connections.join(", ") })] : []),
    ...(needs.telegram ? [t("flows.needs_telegram")] : []),
  ];
  return parts.length ? parts.join(" ") : null;
}

/** The versions of a flow: switch the draft on, go back to an earlier one, drop the draft, download any as a file. */
export function Versions({ flow, onChanged }: { flow: FlowDetail; onChanged: () => Promise<void> }) {
  const t = useXT();
  const locale = useLocale();
  const [list, setList] = useState<FlowVersion[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const load = useCallback(async () => {
    try {
      setList((await xenaxio.flows.versions(flow.id)).versions);
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    }
  }, [flow.id, t]);
  useEffect(() => {
    void load();
  }, [load, flow.version, flow.draft?.version, flow.draft?.updatedAt]);
  const activate = async (v: FlowVersion) => {
    if (v.state === "archived" && !window.confirm(t("flows.version_back_confirm", { version: v.version }))) return;
    setMsg(null);
    try {
      const r = await xenaxio.flows.activate(flow.id, v.version);
      const needs = needsText(t, r.needs);
      setMsg({ kind: needs ? "info" : "success", text: [t("flows.version_activated", { version: v.version }), needs].filter(Boolean).join(" ") });
      await onChanged();
      await load();
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    }
  };
  const discard = async () => {
    if (!window.confirm(t("flows.draft_discard_confirm"))) return;
    setMsg(null);
    try {
      await xenaxio.flows.discardDraft(flow.id);
      await onChanged();
      await load();
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    }
  };
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale) : "—");
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{t("flows.versions")}</h3>
      <p className="text-xs text-muted-foreground">{t("flows.versions_hint")}</p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-border text-sm">
          {list.map((v) => (
            <li key={v.version} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="font-medium">{t("flows.version_n", { version: v.version })}</span> · <span className={v.state === "active" ? "text-success" : "text-muted-foreground"}>{t(`flows.version_${v.state}`)}</span>
                {v.state === "draft" && flow.draft && flow.draft.errors > 0 && <span className="ml-2 text-xs text-destructive">{t("flows.draft_errors", { count: flow.draft.errors })}</span>}
                <span className="block text-xs text-muted-foreground">
                  {v.createdBy ?? "—"} · {v.state === "draft" ? t("flows.version_changed", { when: when(v.updatedAt) }) : t("flows.version_since", { when: when(v.activatedAt) })}
                </span>
              </span>
              <span className="flex flex-wrap gap-1">
                {v.state === "draft" && (
                  <>
                    <Button size="sm" disabled={!!flow.draft && flow.draft.errors > 0} onClick={() => void activate(v)}>
                      {t("flows.version_activate")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void discard()}>
                      {t("flows.draft_discard")}
                    </Button>
                  </>
                )}
                {v.state === "archived" && (
                  <Button size="sm" variant="outline" onClick={() => void activate(v)}>
                    {t("flows.version_back")}
                  </Button>
                )}
                {v.state !== "draft" && (
                  <a className="inline-flex h-8 items-center rounded-md px-2 text-sm text-primary hover:bg-accent" href={withBasePath(xenaxio.flows.templateFileUrl(flow.id, v.version))} download>
                    {t("flows.version_file")}
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
