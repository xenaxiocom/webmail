"use client";

// xenaxio stage E4, part B (platform step 158): the editor of a flow. The graph
// of the steps with a palette of the 14 actions and the form of the selected
// step; tabs for the card, the trigger, parameters, texts, skills, connections
// and the file as JSON — all of them change one flow file. The draft is saved
// on the platform by itself; the platform's check says what is wrong and the
// editor shows it at the step or field. Only a checked draft is switched on.
// How the editor looks (tab, width of the step panel, zoom) is kept on the
// platform (rule 10); colours are theme tokens only (rule 11). Part C: "Testen"
// runs the draft without sending anything; its path shows on the graph.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Viewport } from "@xyflow/react";
import { ArrowLeft, FlaskConical, Sparkles, Undo } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import {
  errorText,
  type FlowConnectorAction,
  type FlowConnectorDef,
  type FlowConnectorSummary,
  type FlowDetail,
  type FlowProblem,
  type FlowTemplateJson,
  type FlowTestRun,
  type FlowWritten,
  xenaxio,
} from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { useViewPrefs } from "@/lib/xenaxio/view-prefs";
import { cn } from "@/lib/utils";
import { needsText } from "../flow-versions";
import { FlowGraph, Palette } from "./flow-graph";
import { Datalists, inputCls, type ListKind } from "./inputs";
import {
  actionOf,
  addStep,
  cardFields,
  connect,
  disconnect,
  isObj,
  keysOf,
  MAIN,
  problemPlace,
  removeStep,
  renameStep,
  scopeOf,
  STEP_ID,
  subflowNames,
  withScope,
  type ActionName,
  type FlowFile,
  type Scope,
} from "./model";
import { CardSection, ConnectionsSection, JsonSection, ParamsSection, SkillsSection, TextsSection, TriggerSection } from "./sections";
import { StepForm } from "./step-form";
import { DescribeBar, WrittenView } from "./describe";
import { pathOf, TestPanel } from "./test-panel";

export const EDITOR_TABS = ["flow", "card", "trigger", "params", "texts", "skills", "connections", "json"] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];
const LANGUAGES = ["de", "en", "uk", "ru"];
const SAVE_AFTER_MS = 800;
const UNDO_MAX = 50;
const PANEL_MIN = 280;
const PANEL_MAX = 640;

type View = { tab: EditorTab; panel: number };
const parseView = (raw: Record<string, unknown>): View => ({
  tab: EDITOR_TABS.includes(raw.tab as EditorTab) ? (raw.tab as EditorTab) : "flow",
  panel: typeof raw.panel === "number" ? Math.min(PANEL_MAX, Math.max(PANEL_MIN, raw.panel)) : 360,
});
type Vp = { x?: number; y?: number; zoom?: number };
const parseViewport = (raw: Record<string, unknown>): Vp =>
  typeof raw.x === "number" && typeof raw.y === "number" && typeof raw.zoom === "number" ? { x: raw.x, y: raw.y, zoom: raw.zoom } : {};

/** Which tab shows a part of the file. */
function tabOf(section: string): EditorTab {
  if (section === "card" || section === "directories") return "card";
  if (section === "trigger") return "trigger";
  if (section === "params") return "params";
  if (["texts", "title", "description", "run_label"].includes(section)) return "texts";
  if (section === "skills") return "skills";
  if (section === "connections") return "connections";
  if (section === "steps" || section === "subflows") return "flow";
  return "json";
}

type Status = "saved" | "saving" | "unsaved" | "error";

export function FlowEditor({ id, onClose, written: firstWritten = null }: { id: string; onClose: () => void; written?: FlowWritten | null }) {
  const t = useXT();
  const [view, setView] = useViewPrefs("flows.editor", parseView);
  const [vp, setVp] = useViewPrefs(`flows.editor.${id}`, parseViewport);
  const [flow, setFlow] = useState<FlowDetail | null>(null);
  const [file, setFile] = useState<FlowFile | null>(null);
  const [problems, setProblems] = useState<FlowProblem[]>([]);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>("saved");
  const [msg, setMsg] = useState<{ kind: "error" | "success" | "info"; text: string } | null>(null);
  const [scope, setScope] = useState<Scope>(MAIN);
  const [selected, setSelected] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [tools, setTools] = useState<string[]>([]);
  // Step 160: the connectors the company sees, and the descriptions of those the flow's connections use.
  const [connectors, setConnectors] = useState<FlowConnectorSummary[]>([]);
  const [defs, setDefs] = useState<Record<string, FlowConnectorDef | null>>({});
  const [undo, setUndo] = useState<FlowFile[]>([]);
  // The test run is an action, not a way the page looks: it stays in this window only.
  const [testOpen, setTestOpen] = useState(false);
  const [testRun, setTestRun] = useState<FlowTestRun | null>(null);
  // Part D: "change in words" and what the model wrote last (from the new-flow form, or here).
  const [describeOpen, setDescribeOpen] = useState(false);
  const [written, setWritten] = useState<FlowWritten | null>(firstWritten);
  const draftVersionRef = useRef<number | null>(null);
  const fileRef = useRef<FlowFile | null>(null);
  const pending = useRef<FlowFile | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let off = false;
    Promise.all([xenaxio.flows.flow(id), xenaxio.flows.draft(id)])
      .then(([f, d]) => {
        if (off) return;
        setFlow(f);
        const tpl = d.draft?.template ?? d.active?.template ?? null;
        fileRef.current = tpl;
        setFile(tpl);
        setProblems(d.draft?.problems ?? []);
        setDraftVersion(d.draft?.version ?? null);
        draftVersionRef.current = d.draft?.version ?? null;
      })
      .catch((err) => !off && setMsg({ kind: "error", text: errorText(t, err) }));
    // Tools of Xenaxio the person may use, as suggestions for "tool" steps.
    xenaxio
      .toolPermissions()
      .then((p) => !off && setTools(p.tools.filter((x) => x.level !== "deny").map((x) => x.name)))
      .catch(() => undefined);
    xenaxio.flows
      .connectors()
      .then((r) => !off && setConnectors(r.connectors))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [id, t]);

  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    if (!next) return saving.current;
    pending.current = null;
    setStatus("saving");
    saving.current = saving.current.then(async () => {
      try {
        const r = await xenaxio.flows.saveDraft(id, next as FlowTemplateJson);
        setProblems(r.draft?.problems ?? []);
        setDraftVersion(r.draft?.version ?? null);
        draftVersionRef.current = r.draft?.version ?? null;
        setStatus(pending.current ? "unsaved" : "saved");
      } catch (err) {
        setStatus("error");
        setMsg({ kind: "error", text: errorText(t, err) });
      }
    });
    return saving.current;
  }, [id, t]);

  // Whatever is still unsaved goes to the platform when the editor closes.
  useEffect(() => () => void save(), [save]);

  const change = useCallback(
    (next: FlowFile) => {
      const prev = fileRef.current;
      if (prev) setUndo((u) => [...u.slice(-(UNDO_MAX - 1)), prev]);
      fileRef.current = next;
      setFile(next);
      pending.current = next;
      setStatus("unsaved");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [save],
  );

  const back = () => {
    const prev = undo[undo.length - 1];
    if (!prev) return;
    setUndo(undo.slice(0, -1));
    fileRef.current = prev;
    setFile(prev);
    pending.current = prev;
    setStatus("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
  };

  const activate = async () => {
    setMsg(null);
    await save();
    if (draftVersionRef.current === null) return;
    try {
      const r = await xenaxio.flows.activate(id, draftVersionRef.current);
      const needs = needsText(t, r.needs);
      setFlow(r);
      setDraftVersion(null);
      draftVersionRef.current = null;
      setProblems([]);
      setMsg({ kind: needs ? "info" : "success", text: [t("flows.version_activated", { version: r.version }), needs].filter(Boolean).join(" ") });
    } catch (err) {
      setMsg({ kind: "error", text: errorText(t, err) });
    }
  };

  const language = flow?.language ?? "de";
  const languages = useMemo(() => [language, ...LANGUAGES.filter((l) => l !== language)], [language]);
  const errors = problems.filter((p) => p.severity === "error");
  const { steps, start } = useMemo(() => (file ? scopeOf(file, scope) : { steps: {}, start: "" }), [file, scope]);
  const errorsByStep = useMemo(() => {
    const out: Record<string, number> = {};
    for (const p of errors) {
      const place = problemPlace(p.path);
      if ("step" in place && place.scope === scope) out[place.step] = (out[place.step] ?? 0) + 1;
    }
    return out;
  }, [errors, scope]);
  const stepProblems = useMemo(() => {
    if (!selected) return [];
    return problems.flatMap((p) => {
      const place = problemPlace(p.path);
      return "step" in place && place.scope === scope && place.step === selected ? [{ rest: place.rest, message: p.message }] : [];
    });
  }, [problems, scope, selected]);
  const testPath = useMemo(() => (testRun ? pathOf(scope === MAIN ? [testRun] : testRun.branches) : undefined), [testRun, scope]);
  const sectionProblems = useCallback(
    (prefix: string) => problems.filter((p) => p.path === prefix || p.path.startsWith(`${prefix}.`)).map((p) => p.message),
    [problems],
  );

  // Step 160: "<connector>@<major>" of each connection to a connector.
  const usedConnectors = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [name, c] of Object.entries(isObj(file?.connections) ? file!.connections : {})) {
      if (isObj(c) && typeof c.connector === "string" && c.connector) out[name] = `${c.connector}@${typeof c.version === "number" ? c.version : 1}`;
    }
    return out;
  }, [file]);
  useEffect(() => {
    for (const key of new Set(Object.values(usedConnectors))) {
      if (key in defs) continue;
      setDefs((d) => ({ ...d, [key]: null }));
      const [connector, major] = key.split("@") as [string, string];
      void xenaxio.flows
        .connector(connector)
        .then(async (d) => {
          if (d.definition.version.split(".")[0] === major) return d.definition;
          const v = d.versions.find((x) => x.version.split(".")[0] === major);
          return v ? (await xenaxio.flows.connector(connector, v.version)).definition : null;
        })
        .then((def) => setDefs((d) => ({ ...d, [key]: def })))
        .catch(() => undefined);
    }
  }, [usedConnectors, defs]);
  /** "<connection>.<action>" → the action, for the tool step's fields. */
  const connectorCalls = useMemo(() => {
    const out: Record<string, FlowConnectorAction> = {};
    for (const [name, key] of Object.entries(usedConnectors)) {
      for (const [aid, a] of Object.entries(defs[key]?.actions ?? {})) out[`${name}.${aid}`] = a;
    }
    return out;
  }, [usedConnectors, defs]);

  const lists = useMemo((): Record<ListKind, string[]> => {
    if (!file) return { expr: [], field: [], text: [], skill: [], directory: [], connection: [], subflow: [], tool: [], step: [], param: [] };
    const fields = cardFields(file, scope);
    const params = keysOf(file, "params").map((p) => `params.${p}`);
    const mcp = Object.entries(isObj(file.connections) ? file.connections : {})
      .filter(([, c]) => isObj(c) && c.kind === "mcp")
      .map(([n]) => `mcp.${n}.`);
    return {
      expr: [...fields, ...params, "initiator", "initiator.id", "run.id", "decision.by", "decision.comment"],
      field: fields,
      text: keysOf(file, "texts"),
      skill: keysOf(file, "skills"),
      directory: keysOf(file, "directories"),
      connection: keysOf(file, "connections"),
      subflow: subflowNames(file),
      tool: ["web.fetch", "web.search", ...mcp, ...Object.keys(connectorCalls), ...tools],
      step: Object.keys(steps),
      param: params,
    };
  }, [file, scope, steps, tools, connectorCalls]);

  if (!file || !flow) {
    return (
      <div className="p-6">
        {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : <Spinner label={t("flow_editor.title")} />}
        <Button className="mt-4" size="sm" variant="outline" onClick={onClose}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t("flow_editor.close")}
        </Button>
      </div>
    );
  }

  const setSteps = (next: { steps: Record<string, unknown>; start: string }) => change(withScope(file, scope, next.steps as Record<string, Record<string, unknown>>, next.start));
  const addAction = (action: ActionName) => {
    const r = addStep(steps, start, action, selected ?? undefined);
    setSteps(r);
    setSelected(r.id);
  };
  const openSubflow = (name: string) => {
    if (!subflowNames(file).includes(name)) {
      if (!STEP_ID.test(name)) return;
      const subflows = isObj(file.subflows) ? file.subflows : {};
      change({ ...file, subflows: { ...subflows, [name]: { start: "done", steps: { done: { end: "done" } } } } });
    }
    setScope(name);
    setSelected(null);
  };
  const goTo = (p: FlowProblem) => {
    const place = problemPlace(p.path);
    if ("step" in place) {
      setView({ tab: "flow" });
      setScope(place.scope);
      setSelected(place.step);
    } else setView({ tab: tabOf(place.section) });
    setShowProblems(false);
  };
  const selStep = selected ? steps[selected] : undefined;
  const showStep = (step: string) => {
    const where = [MAIN, ...subflowNames(file)].find((s) => step in scopeOf(file, s).steps);
    if (where === undefined) return;
    setScope(where);
    setSelected(step);
  };
  const sectionProps = { file, onChange: change, languages, problems: sectionProblems };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="flow-editor">
      <Datalists lists={lists} />
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Button size="sm" variant="ghost" onClick={() => void save().then(onClose)}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t("flow_editor.close")}
        </Button>
        <h1 className="min-w-0 truncate text-base font-semibold">{flow.title}</h1>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {draftVersion ? t("flow_editor.draft_n", { version: draftVersion }) : flow.version ? t("flow_editor.active_n", { version: flow.version }) : ""}
          {" · "}
          {t(`flow_editor.status_${status}`)}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" disabled={undo.length === 0} onClick={back} title={t("flow_editor.undo")}>
            <Undo className="mr-1 h-4 w-4" />
            {t("flow_editor.undo")}
          </Button>
          <Button size="sm" variant={errors.length ? "outline" : "ghost"} className={cn(errors.length > 0 && "text-destructive")} onClick={() => setShowProblems((v) => !v)} aria-expanded={showProblems}>
            {errors.length ? t("flow_editor.problems_n", { count: errors.length }) : t("flow_editor.problems_none")}
          </Button>
          <Button size="sm" variant="outline" aria-pressed={describeOpen} title={t("flow_editor.describe_hint")} onClick={() => setDescribeOpen((v) => !v)}>
            <Sparkles className="mr-1 h-4 w-4" />
            {t("flow_editor.describe")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-pressed={testOpen}
            title={t("flow_editor.test_hint")}
            onClick={() => {
              setView({ tab: "flow" });
              setTestOpen(true);
            }}
          >
            <FlaskConical className="mr-1 h-4 w-4" />
            {t("flow_editor.test")}
          </Button>
          <Button size="sm" disabled={!draftVersion || errors.length > 0 || status === "saving"} onClick={() => void activate()} title={errors.length ? t("flow_editor.activate_errors") : undefined}>
            {t("flow_editor.activate")}
          </Button>
        </div>
      </header>
      {describeOpen && (
        <DescribeBar
          id={id}
          before={() => save()}
          onClose={() => setDescribeOpen(false)}
          onWritten={(r) => {
            const tpl = r.draft?.template ?? null;
            // The model's draft is one more step back for "Rückgängig".
            const prev = fileRef.current;
            if (prev) setUndo((u) => [...u.slice(-(UNDO_MAX - 1)), prev]);
            fileRef.current = tpl;
            if (tpl) setFile(tpl);
            setProblems(r.draft?.problems ?? []);
            setDraftVersion(r.draft?.version ?? null);
            draftVersionRef.current = r.draft?.version ?? null;
            setStatus("saved");
            setWritten(r.written);
            setTestRun(null);
          }}
        />
      )}
      {msg && (
        <div className="px-4 pt-2">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}
      {written && (
        <div className="px-4 pt-2">
          <WrittenView written={written} onClose={() => setWritten(null)} />
        </div>
      )}
      {showProblems && (
        <ul className="max-h-48 space-y-0.5 overflow-y-auto border-b border-border px-4 py-2 text-sm" aria-label={t("flow_editor.problems")}>
          {problems.length === 0 && <li className="text-muted-foreground">{t("flow_editor.problems_none")}</li>}
          {problems.map((p, i) => (
            <li key={i}>
              <button type="button" className={cn("text-left hover:underline", p.severity === "error" ? "text-destructive" : "text-warning")} onClick={() => goTo(p)}>
                <span className="font-mono text-xs">{p.path}</span> — {p.message}
              </button>
            </li>
          ))}
        </ul>
      )}
      <nav role="tablist" aria-label={t("flow_editor.title")} className="flex gap-1 overflow-x-auto border-b border-border px-4">
        {EDITOR_TABS.map((tab) => (
          <button
            key={tab}
            role="tab"
            type="button"
            aria-selected={view.tab === tab}
            className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm", view.tab === tab ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
            onClick={() => setView({ tab })}
          >
            {t(`flow_editor.tab_${tab}`)}
          </button>
        ))}
      </nav>
      {view.tab === "flow" ? (
        <div className="flex min-h-0 flex-1">
          <aside className="w-44 shrink-0 space-y-4 overflow-y-auto border-r border-border p-2">
            <Palette onAdd={addAction} />
            <div className="space-y-1">
              <p className="px-1 text-xs font-medium text-muted-foreground">{t("flow_editor.scopes")}</p>
              {[MAIN, ...subflowNames(file)].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={cn("block w-full truncate rounded-md px-2 py-1 text-left text-sm", scope === s ? "bg-accent text-accent-foreground" : "hover:bg-accent")}
                  onClick={() => {
                    setScope(s);
                    setSelected(null);
                  }}
                >
                  {s === MAIN ? t("flow_editor.scope_main") : s}
                </button>
              ))}
              <NewSubflow onAdd={openSubflow} taken={subflowNames(file)} />
            </div>
          </aside>
          <div className="relative min-w-0 flex-1">
            {Object.keys(steps).length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">{t("flow_editor.empty_scope")}</p>
            ) : (
              <FlowGraph
                key={scope}
                steps={steps}
                start={start}
                language={language}
                selected={selected}
                errorsByStep={errorsByStep}
                viewport={scope === MAIN && vp.zoom !== undefined ? (vp as Viewport) : undefined}
                onSelect={setSelected}
                onConnect={(a, b) => setSteps({ steps: connect(steps, a, b), start })}
                onRemoveEdge={(e) => setSteps({ steps: disconnect(steps, e), start })}
                onRemoveStep={(s) => {
                  setSteps(removeStep(steps, start, s));
                  if (selected === s) setSelected(null);
                }}
                onViewport={(v) => scope === MAIN && setVp({ x: Math.round(v.x), y: Math.round(v.y), zoom: Math.round(v.zoom * 100) / 100 })}
                onOpen={(s) => {
                  const st = steps[s];
                  const a = actionOf(st);
                  if ((a === "parallel" || a === "subprocess") && isObj(st?.[a]) && typeof (st[a] as { run?: unknown }).run === "string") openSubflow((st[a] as { run: string }).run);
                }}
                path={testPath}
              />
            )}
          </div>
          {testOpen ? (
            <>
              <Resizer width={view.panel} onWidth={(panel) => setView({ panel })} label={t("flow_editor.panel_width")} />
              <aside className="shrink-0 overflow-y-auto border-l border-border p-4" style={{ width: view.panel }} aria-label={t("flow_editor.test_title")}>
                <TestPanel
                  flowId={id}
                  file={file}
                  language={language}
                  run={testRun}
                  onRun={setTestRun}
                  onSelectStep={showStep}
                  onClose={() => {
                    setTestOpen(false);
                    setTestRun(null);
                  }}
                  beforeStart={save}
                  disabled={errors.length ? t("flow_editor.test_errors") : undefined}
                />
              </aside>
            </>
          ) : (
            selected &&
            selStep && (
            <>
              <Resizer width={view.panel} onWidth={(panel) => setView({ panel })} label={t("flow_editor.panel_width")} />
              <aside className="shrink-0 overflow-y-auto border-l border-border p-4" style={{ width: view.panel }} aria-label={t("flow_editor.step")}>
                <StepForm
                  key={`${scope}:${selected}`}
                  id={selected}
                  step={selStep}
                  stepIds={Object.keys(steps)}
                  isStart={selected === start}
                  languages={languages}
                  problems={stepProblems}
                  onChange={(s) => setSteps({ steps: { ...steps, [selected]: s }, start })}
                  onRename={(to) => {
                    const r = renameStep(steps, start, selected, to);
                    if (!r) return false;
                    setSteps(r);
                    setSelected(to);
                    return true;
                  }}
                  onRemove={() => {
                    setSteps(removeStep(steps, start, selected));
                    setSelected(null);
                  }}
                  onMakeStart={() => setSteps({ steps, start: selected })}
                  onOpenSubflow={openSubflow}
                  connectorCalls={connectorCalls}
                />
              </aside>
            </>
            )
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {view.tab === "card" && <CardSection {...sectionProps} />}
          {view.tab === "trigger" && <TriggerSection {...sectionProps} />}
          {view.tab === "params" && <ParamsSection {...sectionProps} />}
          {view.tab === "texts" && <TextsSection {...sectionProps} />}
          {view.tab === "skills" && <SkillsSection {...sectionProps} />}
          {view.tab === "connections" && <ConnectionsSection {...sectionProps} connectors={connectors} />}
          {view.tab === "json" && <JsonSection file={file} onChange={change} problems={problems} />}
        </div>
      )}
    </div>
  );
}

function NewSubflow({ onAdd, taken }: { onAdd: (name: string) => void; taken: string[] }) {
  const t = useXT();
  const [name, setName] = useState("");
  const ok = STEP_ID.test(name.trim()) && !taken.includes(name.trim());
  return (
    <form
      className="flex gap-1 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        onAdd(name.trim());
        setName("");
      }}
    >
      <input className={cn(inputCls, "h-7 font-mono text-xs")} aria-label={t("flow_editor.subflow_add")} placeholder={t("flow_editor.subflow_add")} value={name} onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="sm" variant="outline" className="h-7 px-2" disabled={!ok}>
        +
      </Button>
    </form>
  );
}

/** The edge between the graph and the step panel: drag (or arrow keys) to change the panel's width. */
function Resizer({ width, onWidth, label }: { width: number; onWidth: (w: number) => void; label: string }) {
  const clamp = (w: number) => Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, w)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      tabIndex={0}
      className="w-1 shrink-0 cursor-col-resize bg-border hover:bg-primary focus:bg-primary focus:outline-none"
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onWidth(clamp(width + 20));
        if (e.key === "ArrowRight") onWidth(clamp(width - 20));
      }}
      onPointerDown={(e) => {
        const x0 = e.clientX;
        const w0 = width;
        let last = w0;
        const move = (ev: PointerEvent) => {
          last = clamp(w0 + (x0 - ev.clientX));
          (e.target as HTMLElement).parentElement?.querySelector<HTMLElement>("aside[style]")?.style.setProperty("width", `${last}px`);
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          if (last !== w0) onWidth(last);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
    />
  );
}
