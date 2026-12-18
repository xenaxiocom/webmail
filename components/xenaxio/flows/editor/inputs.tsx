"use client";

// xenaxio stage E4, part B: small inputs of the flow editor. Suggestions come
// from the flow and the company through <datalist>s the editor renders once
// (ids from `listId`); any value may still be typed, the check says what is wrong.
import { useId, useState } from "react";
import { X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { isObj, type Json } from "./model";

export const inputCls = "h-8 w-full rounded-md border border-input bg-background px-2 text-sm";
export const areaCls = "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm";

/** Kinds of suggestions the editor offers. */
export type ListKind = "expr" | "field" | "text" | "skill" | "directory" | "connection" | "subflow" | "tool" | "step" | "param";
export const listId = (kind: ListKind) => `flow-editor-list-${kind}`;

export function Datalists({ lists }: { lists: Record<ListKind, string[]> }) {
  return (
    <>
      {(Object.keys(lists) as ListKind[]).map((k) => (
        <datalist key={k} id={listId(k)}>
          {lists[k].map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ))}
    </>
  );
}

/** A labelled row with the problems the check found at this place. */
export function Row({ label, hint, problems, children, htmlFor }: { label: string; hint?: string; problems?: string[]; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {problems?.map((p, i) => (
        <p key={i} role="alert" className="text-xs text-destructive">
          {p}
        </p>
      ))}
    </div>
  );
}

/** A text input that reports its value on every key; empty means "not set". */
export function TextInput({ id, value, onChange, list, placeholder, mono, invalid }: { id?: string; value: unknown; onChange: (v: string) => void; list?: ListKind; placeholder?: string; mono?: boolean; invalid?: boolean }) {
  return (
    <input
      id={id}
      className={cn(inputCls, mono && "font-mono text-xs", invalid && "border-destructive")}
      value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
      list={list ? listId(list) : undefined}
      placeholder={placeholder}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** A list of short values (card fields, options, tools, …) as chips plus an input. */
export function ListInput({ id, values, onChange, list, placeholder }: { id?: string; values: unknown; onChange: (v: string[]) => void; list?: ListKind; placeholder?: string }) {
  const t = useXT();
  const items = Array.isArray(values) ? values.filter((v): v is string => typeof v === "string") : [];
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (!v || items.includes(v)) return setDraft("");
    onChange([...items, v]);
    setDraft("");
  };
  return (
    <div className="space-y-1.5">
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {items.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              {v}
              <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={t("flow_editor.remove_value", { value: v })} onClick={() => onChange(items.filter((x) => x !== v))}>
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-1">
        <input
          id={id}
          className={cn(inputCls, "font-mono text-xs")}
          value={draft}
          list={list ? listId(list) : undefined}
          placeholder={placeholder ?? t("flow_editor.add_value")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" size="sm" variant="outline" onClick={add} disabled={!draft.trim()}>
          {t("flow_editor.add")}
        </Button>
      </div>
    </div>
  );
}

/** Name → value rows (the `set` of a step, the input of a tool, query and body of a request). */
export function MapInput({ value, onChange, keyList, valueList, keyLabel, valueLabel }: { value: unknown; onChange: (v: Json) => void; keyList?: ListKind; valueList?: ListKind; keyLabel: string; valueLabel: string }) {
  const t = useXT();
  const base = useId();
  const map = isObj(value) ? value : {};
  const rows = Object.entries(map);
  const [newKey, setNewKey] = useState("");
  const setRow = (i: number, k: string, v: string) => {
    const next: Json = {};
    rows.forEach(([rk, rv], j) => {
      if (j === i) next[k] = v;
      else next[rk] = rv;
    });
    onChange(next);
  };
  return (
    <div className="space-y-1.5">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-center gap-1">
          <input aria-label={keyLabel} className={cn(inputCls, "w-2/5 font-mono text-xs")} list={keyList ? listId(keyList) : undefined} value={k} onChange={(e) => setRow(i, e.target.value, String(v ?? ""))} />
          <span className="text-muted-foreground">=</span>
          <input aria-label={valueLabel} className={cn(inputCls, "font-mono text-xs")} list={valueList ? listId(valueList) : undefined} value={typeof v === "string" ? v : JSON.stringify(v)} onChange={(e) => setRow(i, k, e.target.value)} />
          <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={t("flow_editor.remove_value", { value: k })} onClick={() => onChange(Object.fromEntries(rows.filter((_, j) => j !== i)))}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      <div className="flex gap-1">
        <input
          id={`${base}-new`}
          aria-label={keyLabel}
          className={cn(inputCls, "font-mono text-xs")}
          list={keyList ? listId(keyList) : undefined}
          placeholder={keyLabel}
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!newKey.trim() || newKey.trim() in map}
          onClick={() => {
            onChange({ ...map, [newKey.trim()]: "" });
            setNewKey("");
          }}
        >
          {t("flow_editor.add")}
        </Button>
      </div>
    </div>
  );
}

/**
 * A text of the flow in one language or several ("Texts"): a plain string, or
 * one input per language once the author adds a second language.
 */
export function TextsInput({ id, value, onChange, languages, multiline }: { id?: string; value: unknown; onChange: (v: unknown) => void; languages: string[]; multiline?: boolean }) {
  const t = useXT();
  const field = (val: string, set: (v: string) => void, label?: string, inputId?: string) =>
    multiline ? (
      <textarea id={inputId} aria-label={label} rows={3} className={areaCls} value={val} onChange={(e) => set(e.target.value)} />
    ) : (
      <input id={inputId} aria-label={label} className={inputCls} value={val} onChange={(e) => set(e.target.value)} />
    );
  if (!isObj(value)) {
    const s = typeof value === "string" ? value : "";
    return (
      <div className="space-y-1">
        {field(s, (v) => onChange(v || undefined), undefined, id)}
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => onChange({ [languages[0] ?? "en"]: s })}>
          {t("flow_editor.texts_by_language")}
        </button>
      </div>
    );
  }
  const entries = Object.entries(value);
  const missing = languages.filter((l) => !(l in value));
  return (
    <div className="space-y-1">
      {entries.map(([lang, v], i) => (
        <div key={lang} className="flex items-start gap-1">
          <span className="mt-1.5 w-7 shrink-0 font-mono text-xs uppercase text-muted-foreground">{lang}</span>
          {field(typeof v === "string" ? v : "", (nv) => onChange({ ...value, [lang]: nv }), lang, i === 0 ? id : undefined)}
          <button type="button" className="mt-1.5 text-muted-foreground hover:text-foreground" aria-label={t("flow_editor.remove_value", { value: lang })} onClick={() => {
            const rest = Object.fromEntries(entries.filter(([l]) => l !== lang));
            onChange(Object.keys(rest).length ? rest : undefined);
          }}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      {missing.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {missing.map((l) => (
            <button key={l} type="button" className="rounded border border-border px-1.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => onChange({ ...value, [l]: "" })}>
              + {l.toUpperCase()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
