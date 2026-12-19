"use client";

// xenaxio stage E4, part B: the tabs of the flow editor besides the graph —
// the card (fields and directories), the trigger, parameters, texts, the AI's
// skills, connections and the file itself as JSON. Each changes the same flow
// file the graph shows, so a change in one tab is seen in all others at once.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { FlowConnectorSummary } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { isObj, setKey, STEP_ID, type FlowFile, type Json } from "./model";
import { areaCls, inputCls, ListInput, Row, TextInput, TextsInput } from "./inputs";

export type SectionProblems = (prefix: string) => string[];

interface SectionProps {
  file: FlowFile;
  onChange: (file: FlowFile) => void;
  languages: string[];
  problems: SectionProblems;
}

/** Named entries of an object (fields, parameters, skills, …): rename, remove, add. */
function Named({ value, onChange, render, addLabel, emptyLabel, problems, prefix, fresh }: {
  value: unknown;
  onChange: (v: Json | undefined) => void;
  render: (name: string, v: unknown, set: (nv: unknown) => void) => React.ReactNode;
  addLabel: string;
  emptyLabel: string;
  problems: SectionProblems;
  prefix: string;
  fresh: () => unknown;
}) {
  const t = useXT();
  const map = isObj(value) ? value : {};
  const entries = Object.entries(map);
  const [name, setName] = useState("");
  const rename = (from: string, to: string) => {
    if (from === to || !STEP_ID.test(to) || to in map) return;
    onChange(Object.fromEntries(entries.map(([k, v]) => [k === from ? to : k, v])));
  };
  const save = (next: Json) => onChange(Object.keys(next).length ? next : undefined);
  return (
    <div className="space-y-3">
      {entries.length === 0 && <p className="text-sm text-muted-foreground">{emptyLabel}</p>}
      {entries.map(([k, v]) => {
        const p = problems(`${prefix}.${k}`);
        return (
          <div key={k} className={cn("space-y-2 rounded-md border p-3", p.length ? "border-destructive" : "border-border")}>
            <div className="flex items-center gap-2">
              <NameInput name={k} onRename={(to) => rename(k, to)} label={t("flow_editor.name")} />
              <button type="button" className="text-xs text-destructive hover:underline" onClick={() => save(Object.fromEntries(entries.filter(([x]) => x !== k)))}>
                {t("flow_editor.remove")}
              </button>
            </div>
            {render(k, v, (nv) => save({ ...map, [k]: nv }))}
            {p.map((m, i) => (
              <p key={i} role="alert" className="text-xs text-destructive">
                {m}
              </p>
            ))}
          </div>
        );
      })}
      <div className="flex gap-2">
        <input className={cn(inputCls, "max-w-xs font-mono text-xs")} aria-label={addLabel} placeholder={t("flow_editor.name")} value={name} onChange={(e) => setName(e.target.value)} />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!STEP_ID.test(name.trim()) || name.trim() in map}
          onClick={() => {
            onChange({ ...map, [name.trim()]: fresh() });
            setName("");
          }}
        >
          {addLabel}
        </Button>
      </div>
    </div>
  );
}

function NameInput({ name, onRename, label }: { name: string; onRename: (to: string) => void; label: string }) {
  const [v, setV] = useState(name);
  useEffect(() => setV(name), [name]);
  return (
    <input
      aria-label={label}
      className={cn(inputCls, "max-w-xs font-mono text-xs font-medium")}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => (STEP_ID.test(v) ? onRename(v) : setV(name))}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

const SCALARS = ["string", "text", "number", "integer", "boolean", "date", "datetime", "email", "phone", "file", "iban", "person"];

/** The type of a card or directory field: a simple type, a list of values, a row of a directory, or anything else as JSON. */
function FieldType({ value, onChange, directories }: { value: unknown; onChange: (v: unknown) => void; directories: string[] }) {
  const t = useXT();
  const kind = typeof value === "string" ? value : Array.isArray(value) ? "enum" : isObj(value) && value.type === "ref" ? "ref" : "json";
  const [json, setJson] = useState(() => JSON.stringify(value));
  const [bad, setBad] = useState(false);
  return (
    <div className="flex flex-wrap items-start gap-2">
      <select
        aria-label={t("flow_editor.field_type")}
        className={cn(inputCls, "w-60")}
        value={kind}
        onChange={(e) => {
          const k = e.target.value;
          if (k === "enum") onChange(["a", "b"]);
          else if (k === "ref") onChange({ type: "ref", directory: directories[0] ?? "" });
          else if (k === "json") onChange({ type: "list", of: "string" });
          else onChange(k);
        }}
      >
        {!SCALARS.includes(kind) && !["enum", "ref", "json"].includes(kind) && <option value={kind}>{kind}</option>}
        {SCALARS.map((s) => (
          <option key={s} value={s}>
            {t(`flow_editor.type_${s}`)}
          </option>
        ))}
        <option value="enum">{t("flow_editor.type_enum")}</option>
        <option value="ref">{t("flow_editor.type_ref")}</option>
        <option value="json">{t("flow_editor.type_json")}</option>
      </select>
      {kind === "enum" && (
        <div className="min-w-48 flex-1">
          <ListInput values={value} onChange={(v) => onChange(v)} />
        </div>
      )}
      {kind === "ref" && isObj(value) && (
        <select aria-label={t("flow_editor.type_ref")} className={cn(inputCls, "w-48")} value={String(value.directory ?? "")} onChange={(e) => onChange({ ...value, directory: e.target.value })}>
          <option value="">—</option>
          {directories.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      )}
      {kind === "json" && (
        <input
          aria-label={t("flow_editor.type_json")}
          className={cn(inputCls, "min-w-48 flex-1 font-mono text-xs", bad && "border-destructive")}
          value={json}
          onChange={(e) => {
            setJson(e.target.value);
            try {
              onChange(JSON.parse(e.target.value));
              setBad(false);
            } catch {
              setBad(true);
            }
          }}
        />
      )}
    </div>
  );
}

function Fields({ value, onChange, directories, problems, prefix }: { value: unknown; onChange: (v: Json | undefined) => void; directories: string[]; problems: SectionProblems; prefix: string }) {
  const t = useXT();
  const map = isObj(value) ? value : {};
  const [name, setName] = useState("");
  const entries = Object.entries(map);
  return (
    <div className="space-y-1.5">
      {entries.map(([k, v]) => (
        <div key={k} className="space-y-0.5">
          <div className="flex items-start gap-2">
            <NameInput name={k} label={t("flow_editor.name")} onRename={(to) => to !== k && !(to in map) && onChange(Object.fromEntries(entries.map(([x, y]) => [x === k ? to : x, y])))} />
            <FieldType value={v} directories={directories} onChange={(nv) => onChange({ ...map, [k]: nv })} />
            <button type="button" className="mt-1.5 text-xs text-destructive hover:underline" onClick={() => {
              const rest = Object.fromEntries(entries.filter(([x]) => x !== k));
              onChange(Object.keys(rest).length ? rest : undefined);
            }}>
              {t("flow_editor.remove")}
            </button>
          </div>
          {problems(`${prefix}.${k}`).map((m, i) => (
            <p key={i} role="alert" className="text-xs text-destructive">
              {m}
            </p>
          ))}
        </div>
      ))}
      <div className="flex gap-2">
        <input className={cn(inputCls, "max-w-xs font-mono text-xs")} aria-label={t("flow_editor.field_add")} placeholder={t("flow_editor.name")} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="button" size="sm" variant="outline" disabled={!STEP_ID.test(name.trim()) || name.trim() in map} onClick={() => {
          onChange({ ...map, [name.trim()]: "string" });
          setName("");
        }}>
          {t("flow_editor.field_add")}
        </Button>
      </div>
    </div>
  );
}

export function CardSection({ file, onChange, languages, problems }: SectionProps) {
  const t = useXT();
  const directories = isObj(file.directories) ? Object.keys(file.directories) : [];
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{t("flow_editor.card")}</h3>
        <p className="text-xs text-muted-foreground">{t("flow_editor.card_hint")}</p>
        <Fields value={file.card} directories={directories} problems={problems} prefix="card" onChange={(v) => onChange(setKey(file, "card", v ?? {}))} />
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{t("flow_editor.directories")}</h3>
        <p className="text-xs text-muted-foreground">{t("flow_editor.directories_hint")}</p>
        <Named
          value={file.directories}
          prefix="directories"
          problems={problems}
          addLabel={t("flow_editor.directory_add")}
          emptyLabel={t("flow_editor.none")}
          fresh={() => ({ fields: { name: "string" }, key: "name" })}
          onChange={(v) => onChange(setKey(file, "directories", v))}
          render={(dir, v, set) => {
            const d = isObj(v) ? v : {};
            return (
              <div className="space-y-2">
                <Row label={t("flow_editor.key_label")}>
                  <TextsInput value={d.label} languages={languages} onChange={(nv) => set(setKey(d, "label", nv))} />
                </Row>
                <Row label={t("flow_editor.directory_fields")}>
                  <Fields value={d.fields} directories={directories} problems={problems} prefix={`directories.${dir}.fields`} onChange={(nv) => set({ ...d, fields: nv ?? {} })} />
                </Row>
                <Row label={t("flow_editor.directory_key")}>
                  <select className={cn(inputCls, "max-w-xs")} value={String(d.key ?? "")} onChange={(e) => set(setKey(d, "key", e.target.value || undefined))}>
                    <option value="">—</option>
                    {(isObj(d.fields) ? Object.keys(d.fields) : []).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </Row>
              </div>
            );
          }}
        />
      </section>
    </div>
  );
}

const TRIGGERS = ["manual", "message", "mail", "schedule"] as const;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function TriggerSection({ file, onChange, problems }: SectionProps) {
  const t = useXT();
  const trigger = isObj(file.trigger) ? file.trigger : {};
  const kind = Object.keys(trigger)[0] ?? "";
  const body = isObj(trigger[kind]) ? (trigger[kind] as Json) : {};
  const set = (nb: Json) => onChange({ ...file, trigger: { [kind]: nb } });
  const p = problems("trigger");
  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-xs text-muted-foreground">{t("flow_editor.trigger_hint")}</p>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">{t("flow_editor.tab_trigger")}</legend>
        {TRIGGERS.map((k) => (
          <label key={k} className={cn("flex cursor-pointer gap-2 rounded-md border p-3", kind === k ? "border-primary" : "border-border")}>
            <input
              type="radio"
              name="flow-trigger"
              className="mt-1"
              checked={kind === k}
              onChange={() => onChange({ ...file, trigger: { [k]: k === "manual" ? { fields: [] } : k === "mail" ? { mailbox: "" } : k === "schedule" ? { every: "1d" } : {} } })}
            />
            <span>
              <span className="block text-sm font-medium">{t(`flow_editor.trigger_${k}`)}</span>
              <span className="block text-xs text-muted-foreground">{t(`flow_editor.trigger_${k}_hint`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {kind === "manual" && (
        <Row label={t("flow_editor.trigger_fields")} hint={t("flow_editor.trigger_fields_hint")}>
          <ListInput values={body.fields} list="field" onChange={(v) => set({ ...body, fields: v })} />
        </Row>
      )}
      {kind === "message" && (
        <Row label={t("flow_editor.key_channel")}>
          <TextInput value={body.channel} placeholder="telegram" onChange={(v) => set(setKey(body, "channel", v))} />
        </Row>
      )}
      {kind === "mail" && (
        <>
          <Row label={t("flow_editor.trigger_mailbox")} hint={t("flow_editor.trigger_mailbox_hint")}>
            <TextInput value={body.mailbox} list="param" mono onChange={(v) => set({ ...body, mailbox: v })} />
          </Row>
          <Row label={t("flow_editor.trigger_from")}>
            <TextInput value={body.from} onChange={(v) => set(setKey(body, "from", v))} />
          </Row>
          <Row label={t("flow_editor.trigger_subject")}>
            <TextInput value={body.subject} onChange={(v) => set(setKey(body, "subject", v))} />
          </Row>
        </>
      )}
      {kind === "schedule" && (
        <>
          <Row label={t("flow_editor.trigger_every")} hint={t("flow_editor.trigger_every_hint")}>
            <TextInput value={body.every} placeholder="1d" onChange={(v) => set(setKey(body, "every", v))} />
          </Row>
          <Row label={t("flow_editor.trigger_at")}>
            <TextInput value={body.at} placeholder="08:00" onChange={(v) => set(setKey(body, "at", v))} />
          </Row>
          <Row label={t("flow_editor.trigger_days")}>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d) => {
                const days = Array.isArray(body.days) ? (body.days as string[]) : [];
                return (
                  <label key={d} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={days.includes(d)} onChange={(e) => set(setKey(body, "days", e.target.checked ? [...days, d] : days.filter((x) => x !== d)))} />
                    {t(`flow_editor.day_${d}`)}
                  </label>
                );
              })}
            </div>
          </Row>
        </>
      )}
      {kind && !(TRIGGERS as readonly string[]).includes(kind) && <p className="text-sm text-muted-foreground">{t("flow_editor.trigger_other", { kind })}</p>}
      {p.map((m, i) => (
        <p key={i} role="alert" className="text-xs text-destructive">
          {m}
        </p>
      ))}
    </div>
  );
}

const PARAM_TYPES = ["string", "text", "number", "integer", "boolean", "duration", "email", "person", "role", "mailbox", "channel", "confirm_mode", "enum"];

export function ParamsSection({ file, onChange, languages, problems }: SectionProps) {
  const t = useXT();
  return (
    <div className="max-w-3xl space-y-2">
      <p className="text-xs text-muted-foreground">{t("flow_editor.params_hint")}</p>
      <Named
        value={file.params}
        prefix="params"
        problems={problems}
        addLabel={t("flow_editor.param_add")}
        emptyLabel={t("flow_editor.none")}
        fresh={() => ({ type: "string" })}
        onChange={(v) => onChange(setKey(file, "params", v))}
        render={(_, v, set) => {
          const d = isObj(v) ? v : {};
          const type = String(d.type ?? "string");
          return (
            <div className="grid gap-2 sm:grid-cols-2">
              <Row label={t("flow_editor.field_type")}>
                <select className={inputCls} value={type} onChange={(e) => set({ ...d, type: e.target.value })}>
                  {PARAM_TYPES.map((p) => (
                    <option key={p} value={p}>
                      {t(`flow_editor.ptype_${p}`)}
                    </option>
                  ))}
                </select>
              </Row>
              <Row label={t("flow_editor.param_default")}>
                {type === "boolean" ? (
                  <input type="checkbox" className="h-4 w-4" checked={d.default === true} onChange={(e) => set({ ...d, default: e.target.checked })} />
                ) : (
                  <TextInput
                    value={d.default}
                    onChange={(nv) => set(setKey(d, "default", ["number", "integer"].includes(type) && nv !== "" && !Number.isNaN(Number(nv)) ? Number(nv) : nv))}
                  />
                )}
              </Row>
              {type === "enum" && (
                <div className="sm:col-span-2">
                  <Row label={t("flow_editor.param_values")}>
                    <ListInput values={d.values} onChange={(nv) => set(setKey(d, "values", nv))} />
                  </Row>
                </div>
              )}
              <Row label={t("flow_editor.key_label")}>
                <TextsInput value={d.label} languages={languages} onChange={(nv) => set(setKey(d, "label", nv))} />
              </Row>
              <Row label={t("flow_editor.key_note")}>
                <TextsInput value={d.note} languages={languages} onChange={(nv) => set(setKey(d, "note", nv))} />
              </Row>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={d.required === true} onChange={(e) => set(setKey(d, "required", e.target.checked || undefined))} />
                {t("flow_editor.param_required")}
              </label>
            </div>
          );
        }}
      />
    </div>
  );
}

export function TextsSection({ file, onChange, languages, problems }: SectionProps) {
  const t = useXT();
  return (
    <div className="max-w-3xl space-y-6">
      <section className="space-y-3">
        <h3 className="text-sm font-medium">{t("flow_editor.about")}</h3>
        {(["title", "description", "run_label"] as const).map((k) => (
          <Row key={k} label={t(`flow_editor.about_${k}`)} problems={problems(k)}>
            <TextsInput value={file[k]} languages={languages} multiline={k === "description"} onChange={(v) => onChange(setKey(file, k, v))} />
          </Row>
        ))}
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{t("flow_editor.texts")}</h3>
        <p className="text-xs text-muted-foreground">{t("flow_editor.texts_hint")}</p>
        <Named
          value={file.texts}
          prefix="texts"
          problems={problems}
          addLabel={t("flow_editor.text_add")}
          emptyLabel={t("flow_editor.none")}
          fresh={() => Object.fromEntries(languages.slice(0, 1).map((l) => [l, ""]))}
          onChange={(v) => onChange(setKey(file, "texts", v))}
          render={(_, v, set) => <TextsInput value={v} languages={languages} multiline onChange={(nv) => set(nv ?? "")} />}
        />
      </section>
    </div>
  );
}

export function SkillsSection({ file, onChange, languages, problems }: SectionProps) {
  const t = useXT();
  return (
    <div className="max-w-3xl space-y-2">
      <p className="text-xs text-muted-foreground">{t("flow_editor.skills_hint")}</p>
      <Named
        value={file.skills}
        prefix="skills"
        problems={problems}
        addLabel={t("flow_editor.skill_add")}
        emptyLabel={t("flow_editor.none")}
        fresh={() => ({ description: "", instructions: "" })}
        onChange={(v) => onChange(setKey(file, "skills", v))}
        render={(_, v, set) => {
          const d = isObj(v) ? v : {};
          return (
            <div className="space-y-2">
              <Row label={t("flow_editor.skill_description")}>
                <TextsInput value={d.description} languages={languages} onChange={(nv) => set({ ...d, description: nv ?? "" })} />
              </Row>
              <Row label={t("flow_editor.skill_instructions")}>
                <TextsInput value={d.instructions} languages={languages} multiline onChange={(nv) => set({ ...d, instructions: nv ?? "" })} />
              </Row>
            </div>
          );
        }}
      />
    </div>
  );
}

export function ConnectionsSection({ file, onChange, languages, problems, connectors = [] }: SectionProps & { connectors?: FlowConnectorSummary[] }) {
  const t = useXT();
  return (
    <div className="max-w-3xl space-y-2">
      <p className="text-xs text-muted-foreground">{t("flow_editor.connections_hint")}</p>
      <Named
        value={file.connections}
        prefix="connections"
        problems={problems}
        addLabel={t("flow_editor.connection_add")}
        emptyLabel={t("flow_editor.none")}
        fresh={() => {
          const usable = connectors.find((c) => !c.off && !c.blocked);
          return usable ? { connector: usable.connector, version: Number(usable.version.split(".")[0]) } : { kind: "http", hosts: [], auth: "api_key" };
        }}
        onChange={(v) => onChange(setKey(file, "connections", v))}
        render={(name, v, set) => {
          const d = isObj(v) ? v : {};
          const cid = (part: string) => `flow-connection-${name}-${part}`;
          // Step 159: a connection to a connector names the connector and its major version; the connector knows hosts and sign-in.
          const isConnector = typeof d.connector === "string";
          const texts = { ...(d.label !== undefined ? { label: d.label } : {}), ...(d.note !== undefined ? { note: d.note } : {}) };
          const kindSelect = (
            <Row label={t("flow_editor.connection_kind")} htmlFor={cid("kind")}>
              <select
                id={cid("kind")}
                className={inputCls}
                value={isConnector ? "connector" : String(d.kind ?? "http")}
                onChange={(e) => {
                  const kind = e.target.value;
                  if (kind === "connector") set({ connector: connectors.find((c) => !c.off && !c.blocked)?.connector ?? "", version: 1, ...texts });
                  else if (isConnector) set({ kind, hosts: [], auth: "api_key", ...texts });
                  else set({ ...d, kind });
                }}
              >
                <option value="connector">{t("flow_editor.connection_connector")}</option>
                <option value="http">{t("flow_editor.connection_http")}</option>
                <option value="mcp">{t("flow_editor.connection_mcp")}</option>
              </select>
            </Row>
          );
          if (isConnector) {
            const chosen = connectors.find((c) => c.connector === d.connector);
            return (
              <div className="grid gap-2 sm:grid-cols-2">
                {kindSelect}
                <Row label={t("flow_editor.connection_connector")} hint={chosen ? chosen.actions.map((a) => a.id).join(", ") : undefined} htmlFor={cid("connector")}>
                  <select id={cid("connector")} className={inputCls} value={String(d.connector)} onChange={(e) => set({ ...d, connector: e.target.value, version: Number((connectors.find((c) => c.connector === e.target.value)?.version ?? "1").split(".")[0]) })}>
                    {!chosen && <option value={String(d.connector)}>{String(d.connector) || "—"}</option>}
                    {connectors.map((c) => (
                      <option key={c.connector} value={c.connector}>
                        {c.title} ({c.connector}){c.off ? ` · ${t("connectors.off")}` : c.blocked ? ` · ${t("connectors.blocked")}` : ""}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label={t("flow_editor.connection_version")} hint={t("flow_editor.connection_version_hint")} htmlFor={cid("version")}>
                  <input id={cid("version")} type="number" min={1} className={inputCls} value={typeof d.version === "number" ? d.version : 1} onChange={(e) => set({ ...d, version: Math.max(1, Number(e.target.value) || 1) })} />
                </Row>
                <div />
                <Row label={t("flow_editor.key_label")}>
                  <TextsInput value={d.label} languages={languages} onChange={(nv) => set(setKey(d, "label", nv))} />
                </Row>
                <Row label={t("flow_editor.key_note")}>
                  <TextsInput value={d.note} languages={languages} onChange={(nv) => set(setKey(d, "note", nv))} />
                </Row>
              </div>
            );
          }
          return (
            <div className="grid gap-2 sm:grid-cols-2">
              {kindSelect}
              <Row label={t("flow_editor.connection_auth")}>
                <select className={inputCls} value={String(d.auth ?? "none")} onChange={(e) => set({ ...d, auth: e.target.value })}>
                  {["none", "api_key", "basic", "bearer", "oauth2"].map((a) => (
                    <option key={a} value={a}>
                      {t(`flow_editor.auth_${a}`)}
                    </option>
                  ))}
                </select>
              </Row>
              <div className="sm:col-span-2">
                <Row label={t("flow_editor.connection_hosts")} hint={t("flow_editor.connection_hosts_hint")}>
                  <ListInput values={d.hosts} placeholder="api.example.com" onChange={(nv) => set({ ...d, hosts: nv })} />
                </Row>
              </div>
              <Row label={t("flow_editor.key_label")}>
                <TextsInput value={d.label} languages={languages} onChange={(nv) => set(setKey(d, "label", nv))} />
              </Row>
              <Row label={t("flow_editor.key_note")}>
                <TextsInput value={d.note} languages={languages} onChange={(nv) => set(setKey(d, "note", nv))} />
              </Row>
            </div>
          );
        }}
      />
    </div>
  );
}

/**
 * The flow file as text. A change that is valid JSON goes to the other tabs at
 * once; while the text is not JSON, the place of the mistake is shown and
 * nothing is saved.
 */
export function JsonSection({ file, onChange, problems }: { file: FlowFile; onChange: (file: FlowFile) => void; problems: { path: string; message: string; severity: string }[] }) {
  const t = useXT();
  const shown = useRef(file);
  const [text, setText] = useState(() => JSON.stringify(file, null, 2));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // A change from another tab: show it, unless it is the one this text made.
    if (file !== shown.current) {
      shown.current = file;
      setText(JSON.stringify(file, null, 2));
      setError(null);
    }
  }, [file]);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <textarea
        aria-label={t("flow_editor.tab_json")}
        spellCheck={false}
        className={cn(areaCls, "min-h-[24rem] flex-1 resize-none font-mono text-xs", error && "border-destructive")}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          try {
            const parsed: unknown = JSON.parse(e.target.value);
            if (!isObj(parsed)) throw new Error(t("flows.file_not_json"));
            setError(null);
            shown.current = parsed;
            onChange(parsed);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }}
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t("flow_editor.json_error", { message: error })}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">
          {problems.map((p, i) => (
            <li key={i} className={p.severity === "error" ? "text-destructive" : "text-warning"}>
              <span className="font-mono">{p.path}</span>: {p.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
