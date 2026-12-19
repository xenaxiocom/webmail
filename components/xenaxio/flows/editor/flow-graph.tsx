"use client";

// xenaxio stage E4, part B: the graph of a flow. Steps are cards, transitions
// are arrows: "next" plain, outcomes and "then"/"else" labelled, errors dashed
// in the colour of errors, loops back dashed. The layout is automatic, top to
// bottom. Drag from the bottom of a step to another to connect them; select a
// step or an arrow and press Delete to remove it. Colours are theme tokens only.
import "@xyflow/react/dist/base.css";
import { memo, useCallback, useMemo, type CSSProperties } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type Viewport,
} from "@xyflow/react";
import {
  Brain,
  Clock,
  Columns3,
  Flag,
  Globe,
  Layers,
  MessageSquare,
  PenLine,
  Scale,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Wrench,
  type AppIcon,
} from "@/components/icons";
import { useXT } from "@/lib/xenaxio/i18n";
import { cn } from "@/lib/utils";
import { ACTIONS, actionOf, edgesOf, layout, NODE_HEIGHT, NODE_WIDTH, textIn, type ActionName, type EdgeKind, type FlowEdge, type Step } from "./model";
import type { TestPath } from "./test-panel";

export const ACTION_ICONS: Record<ActionName, AppIcon> = {
  ask: MessageSquare,
  understand: Brain,
  find: Search,
  send: Send,
  wait: Clock,
  decide: Scale,
  set: PenLine,
  tool: Wrench,
  http: Globe,
  agent: Sparkles,
  parallel: Columns3,
  subprocess: Layers,
  if: Shuffle,
  end: Flag,
};

const EDGE_STYLE: Record<EdgeKind, { color: string; dash?: string }> = {
  next: { color: "var(--color-muted-foreground)" },
  on: { color: "var(--color-primary)" },
  then: { color: "var(--color-success)" },
  else: { color: "var(--color-warning)" },
  on_error: { color: "var(--color-destructive)", dash: "6 4" },
  goto: { color: "var(--color-info)", dash: "4 4" },
  on_limit: { color: "var(--color-muted-foreground)", dash: "2 4" },
};

type StepData = {
  id: string;
  action?: ActionName;
  title: string;
  start: boolean;
  errors: number;
  actionLabel: string;
  startLabel: string;
  errorsLabel: string;
  /** Stage E4, part C: where a test run went through this step. */
  path?: TestPath["steps"][string];
};
type StepNode = Node<StepData, "step">;

const StepCard = memo(function StepCard({ data, selected }: NodeProps<StepNode>) {
  const Icon = data.action ? ACTION_ICONS[data.action] : Flag;
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-card-foreground shadow-sm",
        selected ? "border-primary ring-2 ring-primary/40" : data.errors ? "border-destructive" : "border-border",
        !selected && data.path === "visited" && "border-success bg-success/5",
        !selected && data.path === "current" && "border-warning ring-2 ring-warning/50",
        !selected && data.path === "failed" && "border-destructive ring-2 ring-destructive/40",
      )}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      data-testid={`flow-node-${data.id}`}
      data-path={data.path}
    >
      {!data.start && <Handle type="target" position={Position.Top} className="!h-2 !w-2 !rounded-full !border-border !bg-muted-foreground" />}
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md", data.action === "end" ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{data.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {data.actionLabel}
          {data.title !== data.id && <span className="font-mono"> · {data.id}</span>}
        </span>
      </span>
      {data.start && <span className="rounded bg-primary px-1.5 text-[0.625rem] font-medium uppercase text-primary-foreground">{data.startLabel}</span>}
      {data.errors > 0 && (
        <span className="rounded-full bg-destructive px-1.5 text-xs font-medium text-destructive-foreground" title={data.errorsLabel}>
          {data.errors}
        </span>
      )}
      {data.action !== "end" && <Handle type="source" position={Position.Bottom} className="!h-2.5 !w-2.5 !rounded-full !border-border !bg-primary" />}
    </div>
  );
});

const nodeTypes = { step: StepCard };

export interface FlowGraphProps {
  steps: Record<string, Step>;
  start: string;
  language: string;
  selected: string | null;
  errorsByStep: Record<string, number>;
  viewport?: Viewport;
  onSelect: (id: string | null) => void;
  onConnect: (source: string, target: string) => void;
  onRemoveEdge: (edge: FlowEdge) => void;
  onRemoveStep: (id: string) => void;
  onViewport: (v: Viewport) => void;
  /** A double click on a parallel or subprocess step opens its subflow. */
  onOpen: (id: string) => void;
  /** Stage E4, part C: the path of a test run, highlighted. */
  path?: TestPath;
}

function Graph({ steps, start, language, selected, errorsByStep, viewport, onSelect, onConnect, onRemoveEdge, onRemoveStep, onViewport, onOpen, path }: FlowGraphProps) {
  const t = useXT();
  const positions = useMemo(() => layout(steps, start), [steps, start]);
  const flowEdges = useMemo(() => edgesOf(steps), [steps]);
  const nodes: StepNode[] = useMemo(
    () =>
      Object.entries(steps).map(([id, step]) => {
        const action = actionOf(step);
        return {
          id,
          type: "step" as const,
          position: positions[id] ?? { x: 0, y: 0 },
          selected: id === selected,
          data: {
            id,
            action,
            title: textIn(step.label, language) || id,
            start: id === start,
            errors: errorsByStep[id] ?? 0,
            actionLabel: action ? t(`flow_editor.action_${action}`) : t("flow_editor.no_action"),
            startLabel: t("flow_editor.start"),
            errorsLabel: t("flow_editor.step_errors", { count: errorsByStep[id] ?? 0 }),
            path: path?.steps[id],
          },
        };
      }),
    [steps, positions, selected, start, errorsByStep, language, t, path],
  );
  const edges: Edge[] = useMemo(
    () =>
      flowEdges.map((e) => {
        const taken = path?.edges.has(`${e.source}->${e.target}`) ?? false;
        const s = taken ? { color: "var(--color-success)", dash: undefined } : EDGE_STYLE[e.kind];
        const label = e.kind === "on" ? e.outcome : e.kind === "next" ? undefined : t(`flow_editor.edge_${e.kind}`);
        const style: CSSProperties = { stroke: s.color, strokeWidth: taken ? 3 : 1.5, strokeDasharray: s.dash };
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label,
          type: "smoothstep",
          style,
          markerEnd: { type: MarkerType.ArrowClosed, color: s.color },
          labelStyle: { fill: "var(--color-foreground)", fontSize: 11 },
          labelBgStyle: { fill: "var(--color-background)" },
          animated: taken,
          data: { kind: e.kind, outcome: e.outcome },
        };
      }),
    [flowEdges, t, path],
  );
  const connect = useCallback((c: Connection) => c.source && c.target && c.source !== c.target && onConnect(c.source, c.target), [onConnect]);
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      nodesDraggable={false}
      nodesConnectable
      elementsSelectable
      defaultViewport={viewport}
      fitView={!viewport}
      minZoom={0.2}
      maxZoom={2}
      onConnect={connect}
      onNodeClick={(_, n) => onSelect(n.id)}
      onNodeDoubleClick={(_, n) => onOpen(n.id)}
      onPaneClick={() => onSelect(null)}
      onEdgesDelete={(list) => list.forEach((e) => onRemoveEdge({ id: e.id, source: e.source, target: e.target, kind: (e.data as { kind: EdgeKind }).kind, outcome: (e.data as { outcome?: string }).outcome }))}
      onNodesDelete={(list) => list.forEach((n) => onRemoveStep(n.id))}
      onMoveEnd={(_, v) => onViewport(v)}
      proOptions={{ hideAttribution: true }}
      aria-label={t("flow_editor.graph")}
      style={
        {
          "--xy-background-color": "var(--color-background)",
          "--xy-edge-stroke": "var(--color-muted-foreground)",
          "--xy-connectionline-stroke": "var(--color-primary)",
          "--xy-controls-button-background-color": "var(--color-card)",
          "--xy-controls-button-background-color-hover": "var(--color-accent)",
          "--xy-controls-button-color": "var(--color-foreground)",
          "--xy-controls-button-border-color": "var(--color-border)",
        } as CSSProperties
      }
    >
      <Background gap={20} size={1} color="var(--color-border)" />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export function FlowGraph(props: FlowGraphProps) {
  return (
    <ReactFlowProvider>
      <Graph {...props} />
    </ReactFlowProvider>
  );
}

/** The 14 actions; a click adds a step (after the selected step, if one is). */
export function Palette({ onAdd }: { onAdd: (action: ActionName) => void }) {
  const t = useXT();
  return (
    <nav aria-label={t("flow_editor.palette")} className="space-y-1">
      <p className="px-1 text-xs font-medium text-muted-foreground">{t("flow_editor.palette")}</p>
      {ACTIONS.map((a) => {
        const Icon = ACTION_ICONS[a];
        return (
          <button
            key={a}
            type="button"
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
            title={t(`flow_editor.action_${a}_hint`)}
            onClick={() => onAdd(a)}
          >
            <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span className="truncate">{t(`flow_editor.action_${a}`)}</span>
          </button>
        );
      })}
    </nav>
  );
}
