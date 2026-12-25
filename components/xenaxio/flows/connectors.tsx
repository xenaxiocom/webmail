"use client";

// xenaxio step 160: the Connectors tab of Flows. A connector describes someone
// else's API (Lexware Office, a shop, a CRM) as data: its address, how to sign
// in and its actions. The library's connectors come with Xenaxio; any employee
// makes the company's own from an OpenAPI description, with the company's AI
// from documentation, or from a file. The maker or the admin saves new
// versions; the admin switches a connector off for the company's flows. A
// test call uses the key typed here once and keeps it nowhere.
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { ArrowLeft, Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Field, Notice, Spinner, TextField } from "@/components/xenaxio/ui";
import {
  errorText,
  type FlowConnectorCall,
  type FlowConnectorDetail,
  type FlowConnectorDraft,
  type FlowConnectorSchema,
  type FlowConnectorSummary,
  type FlowProblem,
  XenaxioApiError,
  xenaxio,
} from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { CallResult, keyFields, pickText } from "./connector-connection";

type Msg = { kind: "error" | "success" | "info"; text: string } | null;
const select = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const area = "w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono text-xs";
const CONNECTOR_ID = /^[a-z][a-z0-9_-]{1,39}$/;
const AI_LANGUAGES = ["de", "en", "uk", "ru"];

/** The problems a check found, when the error carries them (an invalid connector). */
function problemsOf(err: unknown): FlowProblem[] | null {
  const p = err instanceof XenaxioApiError ? err.details?.problems : undefined;
  return Array.isArray(p) ? (p as FlowProblem[]) : null;
}

function Problems({ problems }: { problems: FlowProblem[] }) {
  if (!problems.length) return null;
  return (
    <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs" role="alert">
      {problems.map((p, i) => (
        <li key={i} className={p.severity === "error" ? "text-destructive" : "text-warning"}>
          <span className="font-mono">{p.path}</span>: {p.message}
        </li>
      ))}
    </ul>
  );
}

function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warning" | "destructive" | "primary" }) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-xs",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "warning" && "bg-warning/10 text-warning",
        tone === "destructive" && "bg-destructive/10 text-destructive",
        tone === "primary" && "bg-primary/10 text-primary",
      )}
    >
      {children}
    </span>
  );
}

/** An input object with every field of the action's schema (defaults or empty), to fill in for a test call. */
function inputSkeleton(schema: FlowConnectorSchema | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(schema?.properties ?? {})) {
    if (p.default !== undefined) out[name] = p.default;
    else if (p.type === "number" || p.type === "integer") out[name] = 0;
    else if (p.type === "boolean") out[name] = false;
    else if (p.type === "array") out[name] = [];
    else if (p.type === "object") out[name] = {};
    else out[name] = "";
  }
  return out;
}

/** Saving a connector: the problems of the check are shown at the form, other errors as a message. */
function useSaving(onError: (m: Msg) => void) {
  const t = useXT();
  const [problems, setProblems] = useState<FlowProblem[]>([]);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setProblems([]);
      onError(null);
      try {
        return await fn();
      } catch (err) {
        const p = problemsOf(err);
        if (p) setProblems(p);
        else onError({ kind: "error", text: errorText(t, err) });
        return null;
      }
    },
    [onError, t],
  );
  return { problems, setProblems, run };
}

type Source = "openapi" | "ai" | "file";

/** A new connector: from an OpenAPI description, written by the AI from documentation, or from a file. */
function NewConnector({ onCreated, onCancel }: { onCreated: (c: FlowConnectorDetail) => void; onCancel: () => void }) {
  const t = useXT();
  const locale = useLocale();
  const [source, setSource] = useState<Source>("openapi");
  const [url, setUrl] = useState("");
  const [fileText, setFileText] = useState("");
  const [description, setDescription] = useState("");
  const [draft, setDraft] = useState<FlowConnectorDraft | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [id, setId] = useState("");
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const { problems, setProblems, run } = useSaving(setMsg);

  const reset = (s: Source) => {
    setSource(s);
    setDraft(null);
    setJson("");
    setProblems([]);
    setMsg(null);
  };
  const showDraft = (d: FlowConnectorDraft) => {
    setDraft(d);
    setProblems(d.problems);
    setJson(JSON.stringify(d.connector, null, 2));
    if (typeof d.connector.connector === "string") setId(d.connector.connector);
  };
  const readFile = (f: File | undefined) => {
    if (!f) return;
    void f.text().then(setFileText);
  };
  const openapiSource = () => (url.trim() ? { url: url.trim() } : { text: fileText });

  const read = async () => {
    setBusy(true);
    const d = await run(() => xenaxio.flows.importOpenApi(openapiSource()));
    setBusy(false);
    if (!d) return;
    showDraft(d);
    setChosen(new Set((d.operations ?? []).filter((o) => !o.skipped).map((o) => o.id)));
  };
  // A new choice of operations (or a new id) builds the draft again from the same description.
  const rebuild = async (only: Set<string>, newId: string) => {
    const d = await run(() => xenaxio.flows.importOpenApi({ ...openapiSource(), only: [...only], ...(CONNECTOR_ID.test(newId) ? { id: newId } : {}) }));
    if (d) {
      setDraft((old) => ({ ...d, operations: old?.operations ?? d.operations }));
      setProblems(d.problems);
      setJson(JSON.stringify(d.connector, null, 2));
    }
  };
  const write = async () => {
    setBusy(true);
    const languages = [...new Set([locale, "en"])].filter((l) => AI_LANGUAGES.includes(l));
    const d = await run(() => xenaxio.flows.writeConnector({ ...(url.trim() ? { url: url.trim() } : {}), ...(description.trim() ? { description: description.trim() } : {}), languages }));
    setBusy(false);
    if (d) showDraft(d);
  };
  const save = async () => {
    const text = source === "file" ? fileText : json;
    let definition: unknown;
    try {
      definition = JSON.parse(text);
    } catch (err) {
      setMsg({ kind: "error", text: t("flow_editor.json_error", { message: err instanceof Error ? err.message : String(err) }) });
      return;
    }
    const origin = source === "file" ? ({ kind: "file" } as const) : { kind: source, ...(/^https:\/\//i.test(url.trim()) ? { url: url.trim() } : {}) };
    setBusy(true);
    const c = await run(() => xenaxio.flows.createConnector(definition, origin));
    setBusy(false);
    if (c) onCreated(c);
  };

  return (
    <section className="space-y-3 rounded-lg border border-border p-4" aria-label={t("connectors.new")}>
      <h2 className="text-lg font-semibold">{t("connectors.new")}</h2>
      <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label={t("connectors.source")}>
        {(["openapi", "ai", "file"] as Source[]).map((s) => (
          <label key={s} className="flex items-center gap-2">
            <input type="radio" name="connector-source" checked={source === s} onChange={() => reset(s)} />
            {t(`connectors.source_${s}`)}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t(`connectors.source_${source}_hint`)}</p>

      {source === "openapi" && (
        <div className="space-y-2">
          <TextField label={t("connectors.openapi_url")} placeholder="https://api.example.com/openapi.json" value={url} onChange={(e) => setUrl(e.target.value)} />
          {!url.trim() && (
            <Field label={t("connectors.openapi_file")} htmlFor="connector-openapi-file">
              <input id="connector-openapi-file" type="file" accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml" className="text-sm" onChange={(e) => readFile(e.target.files?.[0])} />
            </Field>
          )}
          <Button type="button" size="sm" variant="outline" disabled={busy || (!url.trim() && !fileText.trim())} onClick={() => void read()}>
            {busy ? t("connectors.reading") : t("connectors.read")}
          </Button>
        </div>
      )}

      {source === "ai" && (
        <div className="space-y-2">
          <TextField label={t("connectors.docs_url")} hint={t("connectors.docs_url_hint")} placeholder="https://developers.example.com/docs" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Field label={t("connectors.ai_description")} hint={t("connectors.ai_description_hint")} htmlFor="connector-ai-description">
            <textarea id="connector-ai-description" rows={3} maxLength={4000} className={area.replace("font-mono text-xs", "text-sm")} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <Button type="button" size="sm" variant="outline" disabled={busy || (!url.trim() && !description.trim())} onClick={() => void write()}>
            {busy ? t("flows.ai_writing") : t("connectors.ai_write")}
          </Button>
        </div>
      )}

      {source === "file" && (
        <div className="space-y-2">
          <input type="file" accept=".json,application/json" aria-label={t("flows.file_choose")} className="text-sm" onChange={(e) => readFile(e.target.files?.[0])} />
          <Field label={t("flows.file_paste")} htmlFor="connector-file">
            <textarea id="connector-file" rows={10} className={area} value={fileText} onChange={(e) => setFileText(e.target.value)} />
          </Field>
        </div>
      )}

      {draft && source !== "file" && (
        <div className="space-y-3 border-t border-border pt-3">
          {draft.summary && <p className="text-sm">{draft.summary}</p>}
          {draft.notes.map((n, i) => (
            <p key={i} className="text-xs text-muted-foreground">
              {n}
            </p>
          ))}
          {source === "openapi" && (
            <TextField
              label={t("connectors.id")}
              hint={t("connectors.id_hint")}
              value={id}
              onChange={(e) => setId(e.target.value.toLowerCase())}
              onBlur={() => CONNECTOR_ID.test(id) && void rebuild(chosen, id)}
            />
          )}
          {source === "openapi" && (draft.operations ?? []).length > 0 && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">{t("connectors.operations", { n: chosen.size })}</legend>
              <div className="max-h-72 space-y-0.5 overflow-y-auto rounded-md border border-border p-2 text-sm">
                {(draft.operations ?? []).map((o) => {
                  const off = !!o.skipped && o.skipped !== "not chosen";
                  return (
                    <label key={o.id} className={cn("flex items-start gap-2", off && "text-muted-foreground")}>
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4"
                        disabled={off}
                        checked={chosen.has(o.id)}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(o.id);
                          else next.delete(o.id);
                          setChosen(next);
                          void rebuild(next, id);
                        }}
                      />
                      <span className="min-w-0">
                        <span className="font-mono text-xs">
                          {o.method} {o.path}
                        </span>{" "}
                        <Badge tone={o.kind === "write" ? "warning" : "muted"}>{t(`connectors.kind_${o.kind}`)}</Badge>
                        <span className="block text-xs text-muted-foreground">
                          {o.summary}
                          {off ? ` · ${o.skipped}` : ""}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <details>
            <summary className="cursor-pointer text-sm font-medium">{t("connectors.draft_json")}</summary>
            <textarea aria-label={t("connectors.draft_json")} rows={14} spellCheck={false} className={cn(area, "mt-2")} value={json} onChange={(e) => setJson(e.target.value)} />
          </details>
        </div>
      )}

      <Problems problems={problems} />
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={busy || (source === "file" ? !fileText.trim() : !json.trim())} onClick={() => void save()}>
          {t("connectors.save")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t("flows.cancel")}
        </Button>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </section>
  );
}

/** A test call of one action with a key typed here (used once, kept nowhere). */
function TestCall({ detail }: { detail: FlowConnectorDetail }) {
  const t = useXT();
  const locale = useLocale();
  const def = detail.definition;
  const ids = Object.keys(def.actions);
  const [action, setAction] = useState(ids[0] ?? "");
  const [input, setInput] = useState(() => JSON.stringify(inputSkeleton(def.actions[ids[0] ?? ""]?.input), null, 2));
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [write, setWrite] = useState(false);
  const [result, setResult] = useState<FlowConnectorCall | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const a = def.actions[action];
  if (!ids.length) return null;
  if (def.auth.type === "oauth2") return <Notice kind="info">{t("connectors.test_oauth")}</Notice>;
  const call = async () => {
    setMsg(null);
    setResult(null);
    let parsed: unknown;
    try {
      parsed = input.trim() ? JSON.parse(input) : {};
    } catch (err) {
      setMsg({ kind: "error", text: t("flow_editor.json_error", { message: err instanceof Error ? err.message : String(err) }) });
      return;
    }
    setBusy(true);
    try {
      setResult(
        await xenaxio.flows.testConnector(def.connector, {
          version: def.version,
          action,
          input: parsed as Record<string, unknown>,
          settings,
          ...(def.auth.type !== "none" ? { secret } : {}),
          ...(a?.kind === "write" ? { write } : {}),
        }),
      );
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">{t("connectors.test")}</summary>
      <div className="mt-3 space-y-2">
        <p className="text-xs text-muted-foreground">{t("connectors.test_hint")}</p>
        <Field label={t("connectors.action")} htmlFor="connector-test-action">
          <select
            id="connector-test-action"
            className={select}
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setInput(JSON.stringify(inputSkeleton(def.actions[e.target.value]?.input), null, 2));
              setWrite(false);
              setResult(null);
            }}
          >
            {ids.map((id) => (
              <option key={id} value={id}>
                {pickText(def.actions[id]!.label, locale, id)} ({id})
              </option>
            ))}
          </select>
        </Field>
        {Object.entries(def.settings ?? {}).map(([name, s]) => (
          <TextField
            key={name}
            label={pickText(s.label, locale, name)}
            hint={s.hint ? pickText(s.hint, locale) : undefined}
            placeholder={s.example ?? ""}
            value={settings[name] ?? ""}
            onChange={(e) => setSettings({ ...settings, [name]: e.target.value })}
          />
        ))}
        {keyFields(def.auth.type).map(([key, label, type]) => (
          <TextField key={key} label={t(label)} type={type} autoComplete="off" value={secret[key] ?? ""} onChange={(e) => setSecret({ ...secret, [key]: e.target.value })} />
        ))}
        <Field label={t("connectors.input")} hint={a?.description} htmlFor="connector-test-input">
          <textarea id="connector-test-input" rows={6} spellCheck={false} className={area} value={input} onChange={(e) => setInput(e.target.value)} />
        </Field>
        {a?.kind === "write" && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={write} onChange={(e) => setWrite(e.target.checked)} />
            {t("connectors.test_write")}
          </label>
        )}
        <Button type="button" size="sm" variant="outline" disabled={busy || (a?.kind === "write" && !write)} onClick={() => void call()}>
          {busy ? t("flows.checking") : t("connectors.test_run")}
        </Button>
        {result && <CallResult result={result} />}
        {result?.answer !== undefined && result.answer !== null && (
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">{t("connectors.test_answer")}</summary>
            <pre className="mt-1 max-h-60 overflow-auto rounded-md border border-border bg-muted p-2 font-mono text-xs">{typeof result.answer === "string" ? result.answer : JSON.stringify(result.answer, null, 2)}</pre>
          </details>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </div>
    </details>
  );
}

/** One connector: its actions, versions, a new version (JSON or with the AI), a copy, a test call. */
function ConnectorView({ id, item, admin, onChanged, onOpen, onClose }: { id: string; item: FlowConnectorSummary | undefined; admin: boolean; onChanged: () => Promise<void>; onOpen: (id: string) => void; onClose: () => void }) {
  const t = useXT();
  const locale = useLocale();
  const [version, setVersion] = useState<string | undefined>(undefined);
  const [detail, setDetail] = useState<FlowConnectorDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [json, setJson] = useState("");
  const [aiText, setAiText] = useState("");
  const [copyId, setCopyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const { problems, setProblems, run } = useSaving(setMsg);
  const load = useCallback(async () => {
    try {
      setDetail(await xenaxio.flows.connector(id, version));
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    }
  }, [id, version, t]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!detail) return msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : <Spinner label={t("connectors.title")} />;
  const def = detail.definition;
  const latest = detail.versions[0]?.version;
  const saveVersion = async () => {
    let definition: unknown;
    try {
      definition = JSON.parse(json);
    } catch (err) {
      setMsg({ kind: "error", text: t("flow_editor.json_error", { message: err instanceof Error ? err.message : String(err) }) });
      return;
    }
    const d = await run(() => xenaxio.flows.updateConnector(id, definition));
    if (!d) return;
    setVersion(undefined);
    setDetail(d);
    setEditing(false);
    setMsg({ kind: "success", text: t("connectors.version_saved", { version: d.definition.version }) });
    await onChanged();
  };
  const aiChange = async () => {
    setBusy(true);
    const d = await run(() => xenaxio.flows.writeConnector({ current: id, description: aiText.trim(), languages: [...new Set([locale, "en"])].filter((l) => AI_LANGUAGES.includes(l)) }));
    setBusy(false);
    if (!d) return;
    setJson(JSON.stringify(d.connector, null, 2));
    setProblems(d.problems);
    setEditing(true);
    if (d.summary) setMsg({ kind: "info", text: d.summary });
  };
  const copy = async () => {
    const c = await run(() => xenaxio.flows.copyConnector(id, copyId));
    if (!c) return;
    await onChanged();
    onOpen(c.definition.connector);
  };
  return (
    <section className="space-y-4" aria-label={pickText(def.title, locale, def.connector)}>
      <Button size="sm" variant="ghost" onClick={onClose}>
        <ArrowLeft className="mr-1 h-4 w-4" />
        {t("connectors.all")}
      </Button>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-semibold">{pickText(def.title, locale, def.connector)}</h2>
          <Badge tone={detail.source === "library" ? "primary" : "muted"}>{t(`connectors.source_is_${detail.source}`)}</Badge>
          {item?.off && <Badge tone="warning">{t("connectors.off")}</Badge>}
          {item?.blocked && <Badge tone="destructive">{t("connectors.blocked")}</Badge>}
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          {def.connector} · {def.version} · {def.base_url}
        </p>
        {def.description && <p className="text-sm text-muted-foreground">{pickText(def.description, locale)}</p>}
        {def.vendor && <p className="text-xs text-muted-foreground">{t("connectors.vendor", { name: def.vendor.name })}</p>}
        {detail.createdBy && <p className="text-xs text-muted-foreground">{t("connectors.created_by", { name: detail.createdBy })}</p>}
        <p className="text-xs text-muted-foreground">{t(`connectors.auth_${def.auth.type}`)}</p>
      </div>
      {item?.blocked && <Notice kind="error">{t("connectors.blocked_hint")}</Notice>}
      {admin && item && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={!item.off}
            onChange={(e) =>
              void xenaxio.flows
                .setConnectorOff(id, !e.target.checked)
                .then(onChanged)
                .catch((err) => setMsg({ kind: "error", text: errorText(t, err) }))
            }
          />
          {t("connectors.on_for_company")}
        </label>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-medium">{t("connectors.actions", { n: Object.keys(def.actions).length })}</h3>
        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {Object.entries(def.actions).map(([aid, a]) => (
            <li key={aid} className="space-y-0.5 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{pickText(a.label, locale, aid)}</span>
                <Badge tone={a.kind === "write" ? "warning" : "muted"}>{t(`connectors.kind_${a.kind}`)}</Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {aid} · {a.method} {a.path}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">{a.description}</p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">{t("connectors.write_hint")}</p>
      </div>

      {detail.versions.length > 1 && (
        <Field label={t("connectors.version")} htmlFor="connector-version">
          <select id="connector-version" className={`${select} w-48`} value={version ?? latest} onChange={(e) => setVersion(e.target.value === latest ? undefined : e.target.value)}>
            {detail.versions.map((v) => (
              <option key={v.version} value={v.version}>
                {v.version}
                {v.createdBy ? ` · ${v.createdBy}` : ""}
              </option>
            ))}
          </select>
        </Field>
      )}

      <TestCall key={`${def.connector}@${def.version}`} detail={detail} />

      {detail.source === "library" && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField label={t("connectors.copy_id")} hint={t("connectors.copy_hint")} value={copyId} onChange={(e) => setCopyId(e.target.value.toLowerCase())} />
          </div>
          <Button size="sm" variant="outline" disabled={!CONNECTOR_ID.test(copyId)} onClick={() => void copy()}>
            {t("connectors.copy")}
          </Button>
        </div>
      )}

      {detail.mayChange && (
        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-medium">{t("connectors.new_version")}</h3>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <TextField label={t("connectors.ai_change")} hint={t("connectors.ai_change_hint")} value={aiText} maxLength={4000} onChange={(e) => setAiText(e.target.value)} />
            </div>
            <Button size="sm" variant="outline" disabled={busy || !aiText.trim()} onClick={() => void aiChange()}>
              {busy ? t("flows.ai_writing") : t("connectors.ai_write")}
            </Button>
          </div>
          {!editing ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setJson(JSON.stringify(def, null, 2));
                setProblems([]);
                setEditing(true);
              }}
            >
              {t("connectors.edit_json")}
            </Button>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">{t("connectors.edit_json_hint")}</p>
              <textarea aria-label={t("connectors.edit_json")} rows={18} spellCheck={false} className={area} value={json} onChange={(e) => setJson(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void saveVersion()}>
                  {t("connectors.save_version")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  {t("flows.cancel")}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <Problems problems={problems} />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <a href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(def, null, 2))}`} download={`${def.connector}.connector.json`} className="inline-block text-sm underline">
        {t("connectors.download")}
      </a>
    </section>
  );
}

/** The tab: the list of connectors, a new one, one opened (?connector=<id>, the link the tools give). */
export function ConnectorsTab({ admin }: { admin: boolean }) {
  const t = useXT();
  const locale = useLocale();
  const [list, setList] = useState<FlowConnectorSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const reload = useCallback(async () => {
    try {
      setList((await xenaxio.flows.connectors(locale)).connectors);
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    }
  }, [locale, t]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("connector");
    if (c) setOpen(c);
  }, []);
  const show = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("connector", id);
    else url.searchParams.delete("connector");
    window.history.replaceState(window.history.state, "", url.toString());
    setMsg(null);
    setOpen(id);
  };
  const groups = useMemo(() => {
    const all = list ?? [];
    return [
      ["company", all.filter((c) => c.source === "company")],
      ["library", all.filter((c) => c.source === "library")],
    ] as const;
  }, [list]);
  if (open)
    return (
      <div className="space-y-3">
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <ConnectorView key={open} id={open} item={list?.find((c) => c.connector === open)} admin={admin} onChanged={reload} onOpen={show} onClose={() => show(null)} />
      </div>
    );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{t("connectors.intro")}</p>
        {!creating && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="mr-1 h-4 w-4" />
            {t("connectors.new")}
          </Button>
        )}
      </div>
      {creating && (
        <NewConnector
          onCancel={() => setCreating(false)}
          onCreated={(c) => {
            setCreating(false);
            void reload().then(() => {
              show(c.definition.connector);
              setMsg({ kind: "success", text: t("connectors.created", { name: pickText(c.definition.title, locale, c.definition.connector) }) });
            });
          }}
        />
      )}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!list ? (
        !msg && <Spinner label={t("connectors.title")} />
      ) : (
        groups.map(([group, items]) => (
          <section key={group} className="space-y-2">
            <h2 className="text-lg font-semibold">{t(`connectors.group_${group}`)}</h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t(`connectors.none_${group}`)}</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                {items.map((c) => (
                  <li key={c.connector} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => show(c.connector)}>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{c.title}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {c.connector} · {c.version}
                        </span>
                        {c.off && <Badge tone="warning">{t("connectors.off")}</Badge>}
                        {c.blocked && <Badge tone="destructive">{t("connectors.blocked")}</Badge>}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[c.vendor?.name, t("connectors.actions", { n: c.actions.length }), c.createdBy].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                    {admin && (
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={!c.off}
                          aria-label={t("connectors.on_for_company_of", { name: c.title })}
                          onChange={(e) =>
                            void xenaxio.flows
                              .setConnectorOff(c.connector, !e.target.checked)
                              .then(reload)
                              .catch((err) => setMsg({ kind: "error", text: errorText(t, err) }))
                          }
                        />
                        {t("connectors.on")}
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
