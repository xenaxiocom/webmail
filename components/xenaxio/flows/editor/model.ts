// xenaxio stage E4, part B: what the flow editor reads from and changes in a
// flow file (the JSON format of the platform's flows). Pure functions, no React:
// the graph of a scope (the main flow or a subflow), its layout, and the changes
// made with the mouse — add, remove, rename, connect and disconnect steps.
// Whatever the editor does not know (keys of a newer format) stays untouched.
import dagre from "@dagrejs/dagre";

export type Json = Record<string, unknown>;
export type FlowFile = Json;
export type Step = Json;

/** The 14 actions of the format, in the order of the palette. */
export const ACTIONS = ["ask", "understand", "find", "send", "wait", "decide", "set", "tool", "http", "agent", "parallel", "subprocess", "if", "end"] as const;
export type ActionName = (typeof ACTIONS)[number];

/** A step id: letters, digits and "_", not starting with a digit (as the format's check wants). */
export const STEP_ID = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** "main" or the name of a subflow. */
export type Scope = string;
export const MAIN: Scope = "main";

export type EdgeKind = "next" | "on" | "then" | "else" | "on_error" | "goto" | "on_limit";
export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  /** The outcome of an `on` edge. */
  outcome?: string;
}

export const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export function actionOf(step: unknown): ActionName | undefined {
  if (!isObj(step)) return undefined;
  return ACTIONS.find((a) => step[a] !== undefined);
}

/** The steps and the start of a scope. */
export function scopeOf(file: FlowFile, scope: Scope): { steps: Record<string, Step>; start: string } {
  const holder = scope === MAIN ? file : isObj(file.subflows) && isObj(file.subflows[scope]) ? (file.subflows[scope] as Json) : {};
  const steps = isObj(holder.steps) ? (holder.steps as Record<string, Step>) : {};
  return { steps, start: typeof holder.start === "string" ? holder.start : "" };
}

/** The file with a scope's steps and start replaced. */
export function withScope(file: FlowFile, scope: Scope, steps: Record<string, Step>, start: string): FlowFile {
  if (scope === MAIN) return { ...file, start, steps };
  const subflows = isObj(file.subflows) ? file.subflows : {};
  const sub = isObj(subflows[scope]) ? (subflows[scope] as Json) : {};
  return { ...file, subflows: { ...subflows, [scope]: { ...sub, start, steps } } };
}

export function subflowNames(file: FlowFile): string[] {
  return isObj(file.subflows) ? Object.keys(file.subflows) : [];
}

/** The transitions between the steps of a scope (only to steps that exist). */
export function edgesOf(steps: Record<string, Step>): FlowEdge[] {
  const out: FlowEdge[] = [];
  for (const [id, step] of Object.entries(steps)) {
    if (!isObj(step)) continue;
    const add = (kind: EdgeKind, target: unknown, outcome?: string) => {
      if (typeof target !== "string" || !steps[target]) return;
      out.push({ id: `${id}:${kind}${outcome !== undefined ? `:${outcome}` : ""}`, source: id, target, kind, outcome });
    };
    add("next", step.next);
    if (actionOf(step) === "if") {
      add("then", step.then);
      add("else", step.else);
    }
    if (isObj(step.on)) for (const [k, v] of Object.entries(step.on)) add("on", v, k);
    add("on_error", step.on_error);
    add("goto", step.goto);
    add("on_limit", step.on_limit);
  }
  return out;
}

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 68;

/** Positions of the steps, top to bottom (the start first). */
export function layout(steps: Record<string, Step>, start: string): Record<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "TB", nodesep: 40, ranksep: 56, marginx: 16, marginy: 16 });
  g.setDefaultEdgeLabel(() => ({}));
  // The start goes in first so it ends up at the top.
  const ids = Object.keys(steps).sort((a, b) => (a === start ? -1 : b === start ? 1 : 0));
  for (const id of ids) g.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  // Loops back do not pull steps up: they are left out of the ranking.
  for (const e of edgesOf(steps)) if (e.kind !== "goto") g.setEdge(e.source, e.target);
  dagre.layout(g);
  const out: Record<string, { x: number; y: number }> = {};
  for (const id of ids) {
    const n = g.node(id) as { x: number; y: number } | undefined;
    out[id] = n ? { x: n.x - NODE_WIDTH / 2, y: n.y - NODE_HEIGHT / 2 } : { x: 0, y: 0 };
  }
  return out;
}

/** What a new step of an action holds before the author fills it in. */
export function newAction(action: ActionName): unknown {
  switch (action) {
    case "ask":
      return { until: [] };
    case "understand":
      return { skill: "" };
    case "find":
      return { directory: "", into: "" };
    case "send":
      return { to: "" };
    case "wait":
      return { until: "1d" };
    case "decide":
      return { by: "", options: ["yes", "no"] };
    case "set":
      return {};
    case "tool":
      return { call: "" };
    case "http":
      return { connection: "", method: "GET", path: "/" };
    case "agent":
      return { goal: "" };
    case "parallel":
      return { for_each: "", as: "item", run: "" };
    case "subprocess":
      return { run: "" };
    case "if":
      return "";
    case "end":
      return "done";
  }
}

/** A free step id like "send", "send_2", … */
export function freeId(steps: Record<string, Step>, base: string): string {
  const clean = base.replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1").slice(0, 56) || "step";
  if (!steps[clean]) return clean;
  for (let i = 2; ; i++) if (!steps[`${clean}_${i}`]) return `${clean}_${i}`;
}

/**
 * Adds a step of an action. With `after`, the new step takes that step's
 * `next` and the step goes on to the new one; without, it is added unlinked
 * (or becomes the start of an empty scope).
 */
export function addStep(steps: Record<string, Step>, start: string, action: ActionName, after?: string): { steps: Record<string, Step>; start: string; id: string } {
  const id = freeId(steps, action);
  const step: Step = { [action]: newAction(action) };
  const next = { ...steps };
  const prev = after ? steps[after] : undefined;
  if (prev && action !== "end" && typeof prev.next === "string") step.next = prev.next;
  if (prev && actionOf(prev) !== "end" && prev.goto === undefined) next[after!] = { ...prev, next: id };
  next[id] = step;
  return { steps: next, start: start && steps[start] ? start : id, id };
}

const REF_KEYS = ["next", "then", "else", "on_error", "goto", "on_limit"] as const;

/** Removes a step and every transition to it. The start moves to the step it went on to. */
export function removeStep(steps: Record<string, Step>, start: string, id: string): { steps: Record<string, Step>; start: string } {
  const gone = steps[id];
  const next: Record<string, Step> = {};
  for (const [k, s] of Object.entries(steps)) {
    if (k === id) continue;
    next[k] = dropRefs(s, id);
  }
  let newStart = start;
  if (start === id) newStart = (typeof gone?.next === "string" && next[gone.next] ? gone.next : Object.keys(next)[0]) ?? "";
  return { steps: next, start: newStart };
}

function dropRefs(step: Step, id: string): Step {
  if (!isObj(step)) return step;
  let out = step;
  for (const key of REF_KEYS) {
    if (out[key] === id) {
      if (out === step) out = { ...step };
      delete out[key];
    }
  }
  if (isObj(step.on) && Object.values(step.on).includes(id)) {
    if (out === step) out = { ...step };
    out.on = Object.fromEntries(Object.entries(step.on).filter(([, v]) => v !== id));
  }
  return out;
}

/** Renames a step everywhere it is named in its scope. Returns null when the name is taken or not a valid id. */
export function renameStep(steps: Record<string, Step>, start: string, from: string, to: string): { steps: Record<string, Step>; start: string } | null {
  if (from === to) return { steps, start };
  if (!STEP_ID.test(to) || steps[to] || !steps[from]) return null;
  const next: Record<string, Step> = {};
  for (const [k, s] of Object.entries(steps)) {
    let step = s;
    if (isObj(step)) {
      for (const key of REF_KEYS) if (step[key] === from) step = { ...step, [key]: to };
      if (isObj(step.on) && Object.values(step.on).includes(from)) step = { ...step, on: Object.fromEntries(Object.entries(step.on).map(([o, v]) => [o, v === from ? to : v])) };
    }
    next[k === from ? to : k] = step;
  }
  return { steps: next, start: start === from ? to : start };
}

/**
 * Connects two steps with the mouse: an "if" fills "then", then "else"; a
 * decision gives the first option without a step; any other step goes on with
 * "next" (a loop back keeps its "goto" and changes where the limit leads).
 */
export function connect(steps: Record<string, Step>, source: string, target: string): Record<string, Step> {
  const step = steps[source];
  if (!isObj(step) || !steps[target] || actionOf(step) === "end") return steps;
  const action = actionOf(step);
  let changed: Step;
  if (action === "if") {
    if (step.then === undefined) changed = { ...step, then: target };
    else changed = { ...step, else: target };
  } else if (action === "decide") {
    const options = isObj(step.decide) && Array.isArray(step.decide.options) ? (step.decide.options as unknown[]).filter((o): o is string => typeof o === "string") : [];
    const on = isObj(step.on) ? step.on : {};
    const free = options.find((o) => on[o] === undefined);
    changed = free ? { ...step, on: { ...on, [free]: target } } : { ...step, next: target };
  } else if (step.goto !== undefined) {
    changed = { ...step, on_limit: target };
  } else {
    changed = { ...step, next: target };
  }
  return { ...steps, [source]: changed };
}

/** Removes one transition (the edge the author deleted). */
export function disconnect(steps: Record<string, Step>, edge: Pick<FlowEdge, "source" | "kind" | "outcome">): Record<string, Step> {
  const step = steps[edge.source];
  if (!isObj(step)) return steps;
  const changed: Step = { ...step };
  if (edge.kind === "on") {
    if (isObj(step.on)) changed.on = Object.fromEntries(Object.entries(step.on).filter(([k]) => k !== edge.outcome));
    if (isObj(changed.on) && Object.keys(changed.on).length === 0) delete changed.on;
  } else delete changed[edge.kind];
  if (edge.kind === "goto") delete changed.max_rounds;
  return { ...steps, [edge.source]: changed };
}

/** Changes the action of a step (its transitions and label stay). */
export function changeAction(step: Step, action: ActionName): Step {
  const out: Step = {};
  for (const [k, v] of Object.entries(step)) if (!(ACTIONS as readonly string[]).includes(k)) out[k] = v;
  if (action !== "if") {
    delete out.then;
    delete out.else;
  }
  out[action] = newAction(action);
  return out;
}

/**
 * Where a problem of the check points: the scope, the step and the rest of the
 * path ("steps.ask.ask.until" → main, ask, "ask.until"); or a part of the file
 * ("card.total" → section "card").
 */
export function problemPlace(path: string): { scope: Scope; step: string; rest: string } | { section: string } {
  const m = /^steps\.([^.]+)(?:\.(.*))?$/.exec(path) ?? null;
  if (m) return { scope: MAIN, step: m[1]!, rest: m[2] ?? "" };
  const s = /^subflows\.([^.]+)\.steps\.([^.]+)(?:\.(.*))?$/.exec(path);
  if (s) return { scope: s[1]!, step: s[2]!, rest: s[3] ?? "" };
  const section = path.split(".")[0] || "steps";
  return { section: section === "start" ? "steps" : section };
}

/** Card field names of the flow (and of a subflow's own card). */
export function cardFields(file: FlowFile, scope: Scope = MAIN): string[] {
  const names = new Set(isObj(file.card) ? Object.keys(file.card) : []);
  if (scope !== MAIN && isObj(file.subflows) && isObj(file.subflows[scope])) {
    const card = (file.subflows[scope] as Json).card;
    if (isObj(card)) for (const n of Object.keys(card)) names.add(n);
  }
  return [...names];
}

export function keysOf(file: FlowFile, key: "params" | "directories" | "connections" | "skills" | "texts"): string[] {
  const v = file[key];
  return isObj(v) ? Object.keys(v) : [];
}

/** The text of a "Texts" value in a language (or the first one there is). */
export function textIn(v: unknown, language: string): string {
  if (typeof v === "string") return v;
  if (!isObj(v)) return "";
  const pick = v[language] ?? v.en ?? Object.values(v)[0];
  return typeof pick === "string" ? pick : "";
}

/** Sets or removes (empty value) a key of an object, keeping the others in place. */
export function setKey<T extends Json>(obj: T, key: string, value: unknown): T {
  const out = { ...obj } as Json;
  if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) delete out[key];
  else out[key] = value;
  return out as T;
}
