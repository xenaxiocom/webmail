"use client";

// xenaxio stage E4, part B: the form of one step, on the right of the graph.
// Each action has its own fields; transitions, confirmation and alarms are the
// same for every step. Values are kept as the format writes them, and the
// problems the platform's check found are shown at the field they belong to.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "next-intl";
import type { FlowConnectorAction, FlowConnectorSchema } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { ACTIONS, actionOf, changeAction, isObj, setKey, STEP_ID, type ActionName, type Json, type Step } from "./model";
import { inputCls, ListInput, MapInput, Row, TextInput, TextsInput, type ListKind } from "./inputs";

type Kind =
  | { k: "text"; list?: ListKind; mono?: boolean }
  | { k: "list"; list?: ListKind }
  | { k: "map"; keyList?: ListKind; valueList?: ListKind }
  | { k: "select"; options: string[] }
  | { k: "number" }
  | { k: "bool" };

/** The fields of each action, in the order of the form; `req` marks what the check requires. */
const FIELDS: Record<Exclude<ActionName, "if" | "end" | "set">, [key: string, kind: Kind, req?: boolean][]> = {
  ask: [
    ["until", { k: "list", list: "field" }, true],
    ["also", { k: "list", list: "field" }],
    ["to", { k: "text", list: "expr", mono: true }],
    ["channel", { k: "text" }],
    ["skill", { k: "text", list: "skill" }],
    ["text", { k: "text", list: "text" }],
    ["max_questions", { k: "number" }],
  ],
  understand: [
    ["skill", { k: "text", list: "skill" }, true],
    ["input", { k: "list", list: "expr" }],
    ["into", { k: "list", list: "field" }],
    ["compare", { k: "list", list: "expr" }],
    ["profile", { k: "select", options: ["", "fast", "smart"] }],
  ],
  find: [
    ["directory", { k: "text", list: "directory" }, true],
    ["where", { k: "text", list: "expr", mono: true }],
    ["into", { k: "text", list: "field" }, true],
    ["many", { k: "bool" }],
  ],
  send: [
    ["to", { k: "text", list: "expr", mono: true }, true],
    ["channel", { k: "text" }],
    ["from", { k: "text", list: "expr", mono: true }],
    ["subject", { k: "text", list: "text" }],
    ["text", { k: "text", list: "text" }],
    ["skill", { k: "text", list: "skill" }],
    ["attach", { k: "list", list: "expr" }],
  ],
  wait: [
    ["until", { k: "text", list: "expr", mono: true }],
    ["reply", { k: "text", list: "expr", mono: true }],
    ["message", { k: "text", list: "expr", mono: true }],
    ["attachment", { k: "text" }],
    ["into", { k: "text", list: "field" }],
    ["timeout", { k: "text" }],
    ["remind", { k: "text" }],
  ],
  decide: [
    ["by", { k: "text", list: "expr", mono: true }, true],
    ["options", { k: "list" }, true],
    ["show", { k: "list", list: "field" }],
    ["text", { k: "text", list: "text" }],
    ["skill", { k: "text", list: "skill" }],
    ["timeout", { k: "text" }],
    ["remind", { k: "text" }],
  ],
  tool: [
    ["call", { k: "text", list: "tool", mono: true }, true],
    ["input", { k: "map", valueList: "expr" }],
    ["save", { k: "text", list: "field" }],
    ["as", { k: "text", list: "expr", mono: true }],
  ],
  http: [
    ["connection", { k: "text", list: "connection" }, true],
    ["method", { k: "select", options: ["GET", "POST", "PUT", "PATCH", "DELETE"] }],
    ["path", { k: "text", mono: true }, true],
    ["query", { k: "map", valueList: "expr" }],
    ["body", { k: "map", valueList: "expr" }],
    ["save", { k: "text", list: "field" }],
  ],
  agent: [
    ["goal", { k: "text", list: "text" }, true],
    ["skills", { k: "list", list: "skill" }],
    ["tools", { k: "list", list: "tool" }],
    ["into", { k: "list", list: "field" }],
    ["answer", { k: "text", list: "field" }],
    ["changes", { k: "select", options: ["", "none", "levels", "confirm"] }],
    ["without_confirm", { k: "list", list: "tool" }],
    ["as", { k: "text", list: "expr", mono: true }],
    ["profile", { k: "select", options: ["", "fast", "smart"] }],
  ],
  parallel: [
    ["for_each", { k: "text", list: "expr", mono: true }, true],
    ["as", { k: "text" }, true],
    ["run", { k: "text", list: "subflow" }, true],
    ["wait", { k: "select", options: ["", "all", "first"] }],
    ["collect", { k: "text", list: "field" }],
    ["max_concurrent", { k: "number" }],
  ],
  subprocess: [
    ["run", { k: "text", list: "subflow" }, true],
    ["input", { k: "map", valueList: "expr" }],
    ["collect", { k: "text", list: "field" }],
  ],
};

export interface StepFormProps {
  id: string;
  step: Step;
  /** The other steps of the scope (targets of transitions). */
  stepIds: string[];
  isStart: boolean;
  languages: string[];
  /** Problems at this step: the rest of the path ("send.to") → messages. */
  problems: { rest: string; message: string }[];
  onChange: (step: Step) => void;
  onRename: (to: string) => boolean;
  onRemove: () => void;
  onMakeStart: () => void;
  /** Opens a subflow (parallel and subprocess steps). */
  onOpenSubflow?: (name: string) => void;
  /** Step 160: "<connection>.<action>" of the flow's connectors → the action (its input fields). */
  connectorCalls?: Record<string, FlowConnectorAction>;
}

function textOf(v: unknown, locale: string, fallback: string): string {
  if (typeof v === "string") return v;
  if (isObj(v)) {
    const o = v as Record<string, unknown>;
    const s = o[locale] ?? o.en ?? Object.values(o)[0];
    if (typeof s === "string") return s;
  }
  return fallback;
}

/**
 * Step 163: a start for a field that is an object or a list of objects — the
 * fields the schema needs, each "…" to be replaced by an expression
 * ({ contactId: … }). The flow's check names every "…" left until it is.
 */
export function inputSkeleton(schema: FlowConnectorSchema | undefined, depth = 0): string | undefined {
  if (!schema || depth > 3) return undefined;
  const type = schema.type ?? (schema.properties ? "object" : undefined);
  if (type === "array") {
    const item = inputSkeleton(schema.items, depth + 1);
    return item ? `[ ${item} ]` : undefined;
  }
  if (type !== "object" || !schema.properties) return undefined;
  const names = Object.keys(schema.properties);
  const wanted = (schema.required ?? []).filter((n) => names.includes(n));
  const shown = wanted.length ? wanted : names.slice(0, 1);
  if (!shown.length) return undefined;
  return `{ ${shown.map((n) => `${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n) ? n : JSON.stringify(n)}: ${inputSkeleton(schema.properties![n], depth + 1) ?? "…"}`).join(", ")} }`;
}

/** Step 160: the input of a connector's action, one field per property of its schema (values are expressions). */
function ConnectorInput({ id, call, action, value, problems, onChange }: { id: string; call: string; action: FlowConnectorAction; value: unknown; problems: (rest: string) => string[]; onChange: (v: Json | undefined) => void }) {
  const t = useXT();
  const locale = useLocale();
  const input: Json = isObj(value) ? value : {};
  const props = action.input?.properties ?? {};
  const required = new Set(action.input?.required ?? []);
  const extra = Object.keys(input).filter((k) => !(k in props));
  return (
    <div className="space-y-2 rounded-md border border-border p-2">
      <p className="text-xs">
        <span className="font-medium">{textOf(action.label, locale, call)}</span>
        {" · "}
        <span className={action.kind === "write" ? "text-warning" : "text-muted-foreground"}>{t(`flow_editor.connector_${action.kind}`)}</span>
      </p>
      <p className="text-xs text-muted-foreground">{action.description}</p>
      {Object.keys(props).length === 0 && <p className="text-xs text-muted-foreground">{t("flow_editor.connector_no_input")}</p>}
      {Object.entries(props).map(([name, p]) => {
        const fid = `${id}-in-${name}`;
        const hint = [p.description, p.enum ? p.enum.join(" | ") : undefined, p.type].filter(Boolean).join(" · ");
        const skeleton = inputSkeleton(p);
        return (
          <Row key={name} label={name + (required.has(name) ? " *" : "")} hint={hint} htmlFor={fid} problems={problems(`tool.input.${name}`)}>
            <TextInput
              id={fid}
              value={input[name]}
              list="expr"
              mono
              placeholder={skeleton}
              onChange={(v) => {
                const next = setKey(input, name, v || undefined);
                onChange(Object.keys(next).length ? next : undefined);
              }}
            />
            {skeleton && (input[name] === undefined || input[name] === "") && (
              <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => onChange(setKey(input, name, skeleton))}>
                {t("flow_editor.connector_insert_fields")}
              </button>
            )}
          </Row>
        );
      })}
      {extra.length > 0 && <p className="text-xs text-warning">{t("flow_editor.connector_extra", { names: extra.join(", ") })}</p>}
    </div>
  );
}

export function StepForm({ id, step, stepIds, isStart, languages, problems, onChange, onRename, onRemove, onMakeStart, onOpenSubflow, connectorCalls = {} }: StepFormProps) {
  const t = useXT();
  const action = actionOf(step);
  const [name, setName] = useState(id);
  const [nameBad, setNameBad] = useState(false);
  useEffect(() => {
    setName(id);
    setNameBad(false);
  }, [id]);
  const at = (rest: string) => problems.filter((p) => p.rest === rest || p.rest.startsWith(`${rest}.`)).map((p) => p.message);
  const set = (key: string, value: unknown) => onChange(setKey(step, key, value));
  const body = action ? step[action] : undefined;
  const setBody = (key: string, value: unknown) => onChange({ ...step, [action!]: setKey(isObj(body) ? body : {}, key, value) });
  const fid = (key: string) => `flow-step-${id}-${key}`;
  const targets = stepIds.filter((s) => s !== id);
  const target = (key: string, value: unknown, change: (v: string | undefined) => void) => (
    <select id={fid(key)} className={inputCls} value={typeof value === "string" ? value : ""} onChange={(e) => change(e.target.value || undefined)}>
      <option value="">{t("flow_editor.no_step")}</option>
      {typeof value === "string" && value && !stepIds.includes(value) && <option value={value}>{value}</option>}
      {targets.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
  const own = problems.filter((p) => p.rest === "").map((p) => p.message);
  const decideOptions = action === "decide" && isObj(body) && Array.isArray(body.options) ? (body.options as unknown[]).filter((o): o is string => typeof o === "string") : [];
  const outcomes = [...new Set([...decideOptions, ...(isObj(step.on) ? Object.keys(step.on) : []), ...(["ask", "wait", "decide"].includes(action ?? "") ? ["timeout"] : [])])];
  const confirm = isObj(step.confirm) ? step.confirm : undefined;
  const alarms = Array.isArray(step.alarms) ? (step.alarms as unknown[]).filter(isObj) : [];

  return (
    <div className="space-y-4" data-testid="flow-step-form">
      <div className="space-y-2">
        <Row label={t("flow_editor.step_id")} htmlFor={fid("id")} problems={nameBad ? [t("flow_editor.step_id_bad")] : undefined}>
          <input
            id={fid("id")}
            className={inputCls + " font-mono text-xs"}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameBad(false);
            }}
            onBlur={() => {
              if (name !== id && !(STEP_ID.test(name) && onRename(name))) setNameBad(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
        </Row>
        <Row label={t("flow_editor.action")} htmlFor={fid("action")}>
          <select id={fid("action")} className={inputCls} value={action ?? ""} onChange={(e) => onChange(changeAction(step, e.target.value as ActionName))}>
            {!action && <option value="">—</option>}
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {t(`flow_editor.action_${a}`)}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t("flow_editor.key_label")} htmlFor={fid("label")} problems={at("label")}>
          <TextsInput id={fid("label")} value={step.label} languages={languages} onChange={(v) => set("label", v)} />
        </Row>
        {own.map((m, i) => (
          <p key={i} role="alert" className="text-xs text-destructive">
            {m}
          </p>
        ))}
        <div className="flex flex-wrap gap-2">
          {isStart ? (
            <span className="rounded bg-primary/10 px-2 py-1 text-xs text-primary">{t("flow_editor.is_start")}</span>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={onMakeStart}>
              {t("flow_editor.make_start")}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={onRemove}>
            {t("flow_editor.remove_step")}
          </Button>
        </div>
      </div>

      {action && (
        <fieldset className="space-y-3 border-t border-border pt-3">
          <legend className="sr-only">{t(`flow_editor.action_${action}`)}</legend>
          <p className="text-xs text-muted-foreground">{t(`flow_editor.action_${action}_hint`)}</p>
          {action === "if" && (
            <Row label={t("flow_editor.key_condition")} htmlFor={fid("if")} problems={at("if")}>
              <TextInput id={fid("if")} value={step.if} list="expr" mono onChange={(v) => onChange({ ...step, if: v })} invalid={at("if").length > 0} />
            </Row>
          )}
          {action === "end" && (
            <Row label={t("flow_editor.key_result")} htmlFor={fid("end")} problems={at("end")}>
              <TextInput id={fid("end")} value={step.end} onChange={(v) => onChange({ ...step, end: v })} />
            </Row>
          )}
          {action === "set" && (
            <Row label={t("flow_editor.key_set")} problems={at("set")}>
              <MapInput value={step.set} keyList="field" valueList="expr" keyLabel={t("flow_editor.map_field")} valueLabel={t("flow_editor.map_value")} onChange={(v) => onChange({ ...step, set: v })} />
            </Row>
          )}
          {action !== "if" && action !== "end" && action !== "set" &&
            FIELDS[action].map(([key, kind, req]) => {
              const p = at(`${action}.${key}`);
              const v = isObj(body) ? body[key] : undefined;
              const label = t(`flow_editor.key_${key}`) + (req ? " *" : "");
              const call = action === "tool" && isObj(body) && typeof body.call === "string" ? body.call : "";
              if (key === "input" && connectorCalls[call])
                return <ConnectorInput key={key} id={fid(key)} call={call} action={connectorCalls[call]} value={v} problems={at} onChange={(nv) => setBody(key, nv)} />;
              return (
                <Row key={key} label={label} htmlFor={fid(key)} problems={p}>
                  {kind.k === "text" && <TextInput id={fid(key)} value={v} list={kind.list} mono={kind.mono} invalid={p.length > 0} onChange={(nv) => setBody(key, nv)} />}
                  {kind.k === "list" && <ListInput id={fid(key)} values={v} list={kind.list} onChange={(nv) => setBody(key, nv)} />}
                  {kind.k === "map" && (
                    <MapInput value={v} keyList={kind.keyList} valueList={kind.valueList} keyLabel={t("flow_editor.map_name")} valueLabel={t("flow_editor.map_value")} onChange={(nv) => setBody(key, Object.keys(nv).length ? nv : undefined)} />
                  )}
                  {kind.k === "select" && (
                    <select id={fid(key)} className={inputCls} value={typeof v === "string" ? v : ""} onChange={(e) => setBody(key, e.target.value || undefined)}>
                      {kind.options.map((o) => (
                        <option key={o} value={o}>
                          {o || t("flow_editor.default")}
                        </option>
                      ))}
                    </select>
                  )}
                  {kind.k === "number" && (
                    <input id={fid(key)} type="number" min={1} className={inputCls} value={typeof v === "number" ? v : ""} onChange={(e) => setBody(key, e.target.value === "" ? undefined : Number(e.target.value))} />
                  )}
                  {kind.k === "bool" && <input id={fid(key)} type="checkbox" className="h-4 w-4" checked={v === true} onChange={(e) => setBody(key, e.target.checked || undefined)} />}
                </Row>
              );
            })}
          {(action === "parallel" || action === "subprocess") && isObj(body) && typeof body.run === "string" && body.run && onOpenSubflow && (
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenSubflow(body.run as string)}>
              {t("flow_editor.open_subflow", { name: body.run })}
            </Button>
          )}
        </fieldset>
      )}

      {action !== "end" && (
        <fieldset className="space-y-3 border-t border-border pt-3">
          <legend className="text-sm font-medium">{t("flow_editor.transitions")}</legend>
          {action === "if" ? (
            <>
              <Row label={t("flow_editor.key_then")} htmlFor={fid("then")} problems={at("then")}>
                {target("then", step.then, (v) => set("then", v))}
              </Row>
              <Row label={t("flow_editor.key_else")} htmlFor={fid("else")} problems={at("else")}>
                {target("else", step.else, (v) => set("else", v))}
              </Row>
            </>
          ) : step.goto === undefined ? (
            <Row label={t("flow_editor.key_next")} htmlFor={fid("next")} problems={at("next")}>
              {target("next", step.next, (v) => set("next", v))}
            </Row>
          ) : null}
          {outcomes.map((o) => (
            <Row key={o} label={t("flow_editor.key_on", { outcome: o })} htmlFor={fid(`on-${o}`)} problems={at(`on.${o}`)}>
              {target(`on-${o}`, isObj(step.on) ? step.on[o] : undefined, (v) => {
                const on = setKey(isObj(step.on) ? step.on : {}, o, v);
                set("on", Object.keys(on).length ? on : undefined);
              })}
            </Row>
          ))}
          <Row label={t("flow_editor.key_on_error")} htmlFor={fid("on_error")} problems={at("on_error")}>
            {target("on_error", step.on_error, (v) => set("on_error", v))}
          </Row>
          {action !== "if" && (
            <details open={step.goto !== undefined}>
              <summary className="cursor-pointer text-xs text-muted-foreground">{t("flow_editor.loop")}</summary>
              <div className="mt-2 space-y-2">
                <Row label={t("flow_editor.key_goto")} htmlFor={fid("goto")} problems={at("goto")}>
                  {target("goto", step.goto, (v) => {
                    const next: Json = setKey(step, "goto", v);
                    if (v) {
                      delete next.next;
                      if (next.max_rounds === undefined) next.max_rounds = 3;
                    } else {
                      delete next.max_rounds;
                      delete next.on_limit;
                    }
                    onChange(next);
                  })}
                </Row>
                {step.goto !== undefined && (
                  <>
                    <Row label={t("flow_editor.key_max_rounds")} htmlFor={fid("max_rounds")} problems={at("max_rounds")}>
                      <input id={fid("max_rounds")} type="number" min={1} className={inputCls} value={typeof step.max_rounds === "number" ? step.max_rounds : ""} onChange={(e) => set("max_rounds", e.target.value === "" ? undefined : Number(e.target.value))} />
                    </Row>
                    <Row label={t("flow_editor.key_on_limit")} htmlFor={fid("on_limit")} problems={at("on_limit")}>
                      {target("on_limit", step.on_limit, (v) => set("on_limit", v))}
                    </Row>
                  </>
                )}
              </div>
            </details>
          )}
        </fieldset>
      )}

      {action && !["if", "end", "set"].includes(action) && (
        <details className="border-t border-border pt-3" open={confirm !== undefined || at("confirm").length > 0}>
          <summary className="cursor-pointer text-sm font-medium">{t("flow_editor.confirm")}</summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs text-muted-foreground">{t("flow_editor.confirm_hint")}</p>
            <Row label={t("flow_editor.key_confirm_when")} htmlFor={fid("confirm-when")} problems={at("confirm.when")}>
              <TextInput id={fid("confirm-when")} value={confirm?.when} list="expr" mono placeholder="new_recipient" onChange={(v) => {
                const c = setKey(confirm ?? {}, "when", v);
                set("confirm", Object.keys(c).length ? c : undefined);
              }} />
            </Row>
            <Row label={t("flow_editor.key_confirm_by")} htmlFor={fid("confirm-by")} problems={at("confirm.by")}>
              <TextInput id={fid("confirm-by")} value={confirm?.by} list="expr" mono onChange={(v) => {
                const c = setKey(confirm ?? {}, "by", v);
                set("confirm", Object.keys(c).length ? c : undefined);
              }} />
            </Row>
            {at("confirm").filter((m) => !at("confirm.when").includes(m) && !at("confirm.by").includes(m)).map((m, i) => (
              <p key={i} role="alert" className="text-xs text-destructive">
                {m}
              </p>
            ))}
          </div>
        </details>
      )}

      <details className="border-t border-border pt-3" open={alarms.length > 0}>
        <summary className="cursor-pointer text-sm font-medium">{t("flow_editor.alarms")}</summary>
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted-foreground">{t("flow_editor.alarms_hint")}</p>
          {alarms.map((a, i) => (
            <div key={i} className="space-y-1 rounded border border-border p-2">
              <TextInput value={a.if} list="expr" mono placeholder={t("flow_editor.key_condition")} onChange={(v) => set("alarms", alarms.map((x, j) => (j === i ? { ...x, if: v } : x)))} />
              <TextInput value={a.text} list="text" placeholder={t("flow_editor.key_text")} onChange={(v) => set("alarms", alarms.map((x, j) => (j === i ? { ...x, text: v } : x)))} />
              <button type="button" className="text-xs text-destructive hover:underline" onClick={() => set("alarms", alarms.filter((_, j) => j !== i))}>
                {t("flow_editor.remove")}
              </button>
            </div>
          ))}
          {at("alarms").map((m, i) => (
            <p key={i} role="alert" className="text-xs text-destructive">
              {m}
            </p>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => set("alarms", [...alarms, { if: "", text: "" }])}>
            {t("flow_editor.alarm_add")}
          </Button>
        </div>
      </details>

      <Row label={t("flow_editor.key_note")} htmlFor={fid("note")} problems={at("note")}>
        <TextsInput id={fid("note")} value={step.note} languages={languages} multiline onChange={(v) => set("note", v)} />
      </Row>
    </div>
  );
}
