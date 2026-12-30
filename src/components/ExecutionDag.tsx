import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Cpu,
  GitFork,
  Maximize2,
  MessageSquare,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AuditReport, TraceStep } from '../types/trace.ts';

interface ExecutionDagProps {
  steps: TraceStep[];
  report: AuditReport;
  selectedStepId: string;
  playheadIndex: number;
  isPlaying: boolean;
  onSelectStep: (stepId: string, syncPlayhead?: boolean) => void;
  onTogglePlay: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onResetReplay: () => void;
}

const NODE_W = 224;
const NODE_H = 82;
const COL_GAP = 64;
const ROW_GAP = 36;
const PAD = 56;

interface LayoutNode {
  step: TraceStep;
  x: number;
  y: number;
  col: number;
  row: number;
}

function getParentIds(step: TraceStep): string[] {
  if (step.parentIds && step.parentIds.length > 0) return step.parentIds;
  return step.parentId ? [step.parentId] : [];
}

function computeDagLayout(steps: TraceStep[]): {
  nodes: LayoutNode[];
  edges: Array<{ from: LayoutNode; to: LayoutNode; isMerge: boolean }>;
  width: number;
  height: number;
} {
  if (steps.length === 0) {
    return { nodes: [], edges: [], width: 400, height: 240 };
  }

  const byId = new Map(steps.map((s) => [s.id, s]));
  const depthMemo = new Map<string, number>();

  const getDepth = (step: TraceStep, stack = new Set<string>()): number => {
    if (depthMemo.has(step.id)) return depthMemo.get(step.id)!;
    if (stack.has(step.id)) return 0;
    stack.add(step.id);

    const parents = getParentIds(step)
      .map((pid) => byId.get(pid))
      .filter((p): p is TraceStep => Boolean(p));

    const d = parents.length === 0 ? 0 : Math.max(...parents.map((p) => getDepth(p, stack) + 1));
    depthMemo.set(step.id, d);
    return d;
  };

  // Group into topological columns
  const cols = new Map<number, TraceStep[]>();
  let maxCol = 0;
  for (const s of steps) {
    const col = getDepth(s);
    maxCol = Math.max(maxCol, col);
    const list = cols.get(col) ?? [];
    list.push(s);
    cols.set(col, list);
  }

  // Keep linear graphs compact and readable by wrapping if > 6 columns and single-lane
  const maxLaneSize = Math.max(...Array.from(cols.values()).map((c) => c.length));
  const shouldWrap = maxLaneSize === 1 && steps.length >= 7;

  const nodes: LayoutNode[] = [];
  const nodeById = new Map<string, LayoutNode>();

  if (shouldWrap) {
    const perRow = 4;
    steps.forEach((step, idx) => {
      const row = Math.floor(idx / perRow);
      const posInRow = idx % perRow;
      // Serpentine order keeps consecutive nodes right next to each other
      const col = row % 2 === 0 ? posInRow : perRow - 1 - posInRow;
      const x = PAD + col * (NODE_W + COL_GAP);
      const y = PAD + row * (NODE_H + ROW_GAP + 28);
      const node = { step, x, y, col, row };
      nodes.push(node);
      nodeById.set(step.id, node);
    });
  } else {
    for (let col = 0; col <= maxCol; col++) {
      const colSteps = cols.get(col) ?? [];
      const colHeight = colSteps.length * NODE_H + Math.max(0, colSteps.length - 1) * ROW_GAP;
      const maxHeight = maxLaneSize * NODE_H + Math.max(0, maxLaneSize - 1) * ROW_GAP;
      const startY = PAD + (maxHeight - colHeight) / 2;

      colSteps.forEach((step, row) => {
        const x = PAD + col * (NODE_W + COL_GAP);
        const y = startY + row * (NODE_H + ROW_GAP);
        const node = { step, x, y, col, row };
        nodes.push(node);
        nodeById.set(step.id, node);
      });
    }
  }

  const edges: Array<{ from: LayoutNode; to: LayoutNode; isMerge: boolean }> = [];
  for (const step of steps) {
    const target = nodeById.get(step.id);
    if (!target) continue;
    const pids = getParentIds(step);
    const isMerge = pids.length > 1;
    for (const pid of pids) {
      const source = nodeById.get(pid);
      if (source) edges.push({ from: source, to: target, isMerge });
    }
  }

  const width = Math.max(...nodes.map((n) => n.x + NODE_W)) + PAD;
  const height = Math.max(...nodes.map((n) => n.y + NODE_H)) + PAD + 64;

  return { nodes, edges, width, height };
}

function getRailColor(type: TraceStep['type'], hasCritical: boolean, hasLoop: boolean): string {
  if (hasCritical) return '#F43F5E';
  if (hasLoop) return '#F59E0B';
  switch (type) {
    case 'tool_call':
      return '#22D3EE';
    case 'tool_result':
      return '#38BDF8';
    case 'subagent':
      return '#A78BFA';
    case 'output':
      return '#10B981';
    case 'error':
      return '#F43F5E';
    default:
      return '#71717A';
  }
}

function StepIcon({ type }: { type: TraceStep['type'] }) {
  const cls = 'h-3 w-3 shrink-0';
  switch (type) {
    case 'thought':
      return <Brain className={`${cls} text-zinc-400`} />;
    case 'tool_call':
      return <Wrench className={`${cls} text-cyan-400`} />;
    case 'tool_result':
      return <Cpu className={`${cls} text-sky-400`} />;
    case 'subagent':
      return <GitFork className={`${cls} text-violet-400`} />;
    case 'output':
      return <MessageSquare className={`${cls} text-emerald-400`} />;
    case 'error':
      return <XCircle className={`${cls} text-rose-400`} />;
  }
}

function buildEdgePath(from: LayoutNode, to: LayoutNode): string {
  // Same row forward (left -> right)
  if (Math.abs(from.y - to.y) < 12 && to.x > from.x) {
    const x1 = from.x + NODE_W;
    const y1 = from.y + NODE_H / 2;
    const x2 = to.x;
    const y2 = to.y + NODE_H / 2;
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  // Same row backward (serpentine right -> left)
  if (Math.abs(from.y - to.y) < 12 && to.x < from.x) {
    const x1 = from.x;
    const y1 = from.y + NODE_H / 2;
    const x2 = to.x + NODE_W;
    const y2 = to.y + NODE_H / 2;
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  // Serpentine drop down to next row
  if (to.y > from.y && Math.abs(from.x - to.x) < 12) {
    const x1 = from.x + NODE_W / 2;
    const y1 = from.y + NODE_H;
    const x2 = to.x + NODE_W / 2;
    const y2 = to.y;
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  // General curved Bezier (parallel fan-out / fan-in)
  const x1 = from.x + NODE_W;
  const y1 = from.y + NODE_H / 2;
  const x2 = to.x;
  const y2 = to.y + NODE_H / 2;
  const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function ExecutionDag({
  steps,
  report,
  selectedStepId,
  playheadIndex,
  isPlaying,
  onSelectStep,
  onTogglePlay,
  onStepBack,
  onStepForward,
  onResetReplay,
}: ExecutionDagProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const dragState = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const layout = useMemo(() => computeDagLayout(steps), [steps]);
  const nodeById = useMemo(
    () => new Map(layout.nodes.map((n) => [n.step.id, n])),
    [layout.nodes],
  );

  const maxLatency = useMemo(
    () => Math.max(1, ...steps.map((s) => s.latencyMs)),
    [steps],
  );

  const severityByStep = useMemo(() => {
    const map = new Map<string, { critical: boolean; warning: boolean; count: number }>();
    for (const f of report.findings) {
      if (f.category === 'bottleneck' || f.category === 'token_waste') continue;
      for (const sid of f.stepIds) {
        const cur = map.get(sid) ?? { critical: false, warning: false, count: 0 };
        if (f.severity === 'critical' || f.severity === 'high') cur.critical = true;
        else cur.warning = true;
        cur.count++;
        map.set(sid, cur);
      }
    }
    return map;
  }, [report.findings]);

  const loopStepSet = useMemo(() => {
    const set = new Set<string>();
    for (const cycle of report.loopCycles) {
      cycle.stepIds.forEach((id) => set.add(id));
    }
    return set;
  }, [report.loopCycles]);

  const handleFit = () => {
    const el = containerRef.current;
    if (!el) {
      setZoom(0.9);
      setPan({ x: 20, y: 20 });
      return;
    }
    const cw = el.clientWidth;
    const ch = el.clientHeight - 70;
    const scale = Math.min(1.15, Math.max(0.45, Math.min(cw / layout.width, ch / layout.height) * 0.94));
    setZoom(Number(scale.toFixed(2)));
    setPan({
      x: Math.max(12, Math.round((cw - layout.width * scale) / 2)),
      y: Math.max(12, Math.round((ch - layout.height * scale) / 2)),
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.07 : 0.07;
      setZoom((z) => Number(Math.max(0.4, Math.min(1.8, z + delta)).toFixed(2)));
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-dag-node="true"]')) return;
    if ((e.target as HTMLElement).closest('[data-dag-controls="true"]')) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    setPan({
      x: dragState.current.origX + (e.clientX - dragState.current.startX),
      y: dragState.current.origY + (e.clientY - dragState.current.startY),
    });
  };

  const handleMouseUp = () => {
    dragState.current.active = false;
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      className="dag-grid relative h-full w-full cursor-grab overflow-hidden select-none active:cursor-grabbing"
    >
      {/* Legend Pill */}
      <div
        data-dag-controls="true"
        className="absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-[#232329] bg-[#121216]/90 px-2.5 py-1.5 text-[10px] text-zinc-400 backdrop-blur"
      >
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-cyan-400" />
          Tool/MCP
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-violet-400" />
          Sub-Agent
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Output
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          Alert / Loop
        </span>
      </div>

      {/* Floating Zoom Controls */}
      <div
        data-dag-controls="true"
        className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-lg border border-[#232329] bg-[#121216]/90 p-1 backdrop-blur"
      >
        <button
          type="button"
          onClick={() => setZoom((z) => Number(Math.max(0.4, z - 0.1).toFixed(2)))}
          className="rounded p-1 text-zinc-400 hover:bg-[#1E1E26] hover:text-zinc-100"
          title="Zoom out"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="w-11 text-center font-mono-code text-[10.5px] text-zinc-300">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Number(Math.min(1.8, z + 0.1).toFixed(2)))}
          className="rounded p-1 text-zinc-400 hover:bg-[#1E1E26] hover:text-zinc-100"
          title="Zoom in"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <div className="mx-0.5 h-4 w-px bg-[#232329]" />
        <button
          type="button"
          onClick={handleFit}
          className="flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium text-zinc-300 hover:bg-[#1E1E26] hover:text-zinc-100"
          title="Fit graph to canvas"
        >
          <Maximize2 className="h-3 w-3" />
          Fit
        </button>
      </div>

      {/* Pan/Zoom Layer */}
      <div
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
          width: layout.width,
          height: layout.height,
        }}
        className="relative"
      >
        {/* SVG Edges Layer */}
        <svg
          width={layout.width}
          height={layout.height}
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <defs>
            <marker
              id="arrow-default"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#475569" />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#22D3EE" />
            </marker>
            <marker
              id="arrow-rose"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#F43F5E" />
            </marker>
          </defs>

          {/* Standard DAG Edges */}
          {layout.edges.map((edge, idx) => {
            const visible = edge.to.step.index <= playheadIndex;
            const targetAlert = severityByStep.get(edge.to.step.id)?.critical;
            const stroke = !visible
              ? '#27272F'
              : targetAlert
                ? '#F43F5E'
                : edge.isMerge
                  ? '#10B981'
                  : '#38BDF8';
            const marker = !visible
              ? 'url(#arrow-default)'
              : targetAlert
                ? 'url(#arrow-rose)'
                : 'url(#arrow-active)';
            return (
              <path
                key={idx}
                d={buildEdgePath(edge.from, edge.to)}
                fill="none"
                stroke={stroke}
                strokeWidth={visible ? 1.8 : 1.2}
                strokeOpacity={visible ? 0.72 : 0.45}
                markerEnd={marker}
              />
            );
          })}

          {/* Loop Cycle Highlight Arcs */}
          {report.loopCycles.map((cycle) => {
            if (cycle.stepIds.length < 2) return null;
            const firstNode = nodeById.get(cycle.stepIds[0]);
            const lastNode = nodeById.get(cycle.stepIds[cycle.stepIds.length - 1]);
            if (!firstNode || !lastNode) return null;

            const x1 = lastNode.x + NODE_W / 2;
            const y1 = lastNode.y + NODE_H;
            const x2 = firstNode.x + NODE_W / 2;
            const y2 = firstNode.y + NODE_H;
            const arcY = Math.max(y1, y2) + 46;
            const path = `M ${x1} ${y1} C ${x1} ${arcY}, ${x2} ${arcY}, ${x2} ${y2 + 4}`;
            const labelX = (x1 + x2) / 2;
            const labelY = arcY - 6;

            return (
              <g key={cycle.id}>
                <path
                  d={path}
                  fill="none"
                  stroke="#F43F5E"
                  strokeWidth={1.8}
                  strokeDasharray="6 4"
                  strokeOpacity={0.85}
                  className="animate-dash-flow"
                  markerEnd="url(#arrow-rose)"
                />
                <rect
                  x={labelX - 58}
                  y={labelY - 12}
                  width={116}
                  height={18}
                  rx={9}
                  fill="#1F0D13"
                  stroke="#F43F5E"
                  strokeOpacity={0.55}
                />
                <text
                  x={labelX}
                  y={labelY + 0.5}
                  textAnchor="middle"
                  fill="#FDA4AF"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  LOOP ×{cycle.iterations} CYCLE
                </text>
              </g>
            );
          })}
        </svg>

        {/* HTML Node Cards */}
        {layout.nodes.map((node) => {
          const { step } = node;
          const isSelected = step.id === selectedStepId;
          const isReached = step.index <= playheadIndex;
          const isPlayhead = step.index === playheadIndex;
          const alert = severityByStep.get(step.id);
          const inLoop = loopStepSet.has(step.id);
          const rail = getRailColor(step.type, Boolean(alert?.critical), inLoop);
          const latencyPct = Math.max(6, Math.round((step.latencyMs / maxLatency) * 100));

          return (
            <button
              key={step.id}
              type="button"
              data-dag-node="true"
              onClick={() => onSelectStep(step.id, true)}
              style={{
                left: node.x,
                top: node.y,
                width: NODE_W,
                height: NODE_H,
              }}
              className={`absolute flex flex-col justify-between overflow-hidden rounded-lg border text-left transition-all duration-150 ${
                isSelected
                  ? 'border-cyan-400/80 bg-[#171B24] shadow-[0_0_0_1px_rgba(34,211,238,0.35),0_8px_24px_rgba(0,0,0,0.45)]'
                  : alert?.critical
                    ? 'border-rose-500/45 bg-[#181216] hover:border-rose-400/70'
                    : inLoop
                      ? 'border-amber-500/40 bg-[#171512] hover:border-amber-400/70'
                      : 'border-[#25252E] bg-[#121216] hover:border-[#3A3A47] hover:bg-[#17171E]'
              } ${isReached ? 'opacity-100' : 'opacity-30'} ${
                isPlayhead ? 'ring-1 ring-cyan-400/50' : ''
              }`}
            >
              {/* Colored left accent rail */}
              <div
                style={{ backgroundColor: rail }}
                className="absolute inset-y-0 left-0 w-1"
              />

              <div className="pl-3 pr-2.5 pt-2">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono-code rounded bg-[#1E1E26] px-1 py-0.2 text-[9px] font-semibold text-zinc-400">
                      #{step.index + 1}
                    </span>
                    <StepIcon type={step.type} />
                    <span className="truncate text-[9.5px] font-medium uppercase tracking-wide text-zinc-500">
                      {step.type.replace('_', ' ')}
                    </span>
                  </div>
                  {alert?.critical ? (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  ) : alert?.warning || inLoop ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  ) : null}
                </div>
                <div className="mt-1 truncate font-mono-code text-[11px] font-semibold text-zinc-100">
                  {step.name}
                </div>
              </div>

              {/* Latency bar + stats */}
              <div className="px-3 pb-2">
                <div className="h-1 w-full overflow-hidden rounded-full bg-[#22222B]">
                  <div
                    style={{ width: `${latencyPct}%`, backgroundColor: rail }}
                    className="h-full rounded-full opacity-80"
                  />
                </div>
                <div className="mt-1 flex items-center justify-between font-mono-code text-[9.5px] text-zinc-400">
                  <span>{step.latencyMs}ms</span>
                  <span>{step.tokens.total.toLocaleString()} tok</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Bottom Floating Time-Travel Bar */}
      <div
        data-dag-controls="true"
        className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[#2A2A33] bg-[#121216]/95 px-3 py-1.5 shadow-xl backdrop-blur"
      >
        <button
          type="button"
          onClick={onResetReplay}
          title="Reset replay"
          className="rounded p-1 text-zinc-400 transition hover:bg-[#1E1E26] hover:text-zinc-100"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onStepBack}
          title="Step back (←)"
          className="rounded p-1 text-zinc-400 transition hover:bg-[#1E1E26] hover:text-zinc-100"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          title="Play / Pause (Space)"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-cyan-500 text-[#0A0A0C] transition hover:bg-cyan-400"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
        </button>
        <button
          type="button"
          onClick={onStepForward}
          title="Step forward (→)"
          className="rounded p-1 text-zinc-400 transition hover:bg-[#1E1E26] hover:text-zinc-100"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>
        <div className="mx-1 h-4 w-px bg-[#232329]" />
        <span className="font-mono-code text-[11px] text-zinc-300">
          Step {playheadIndex + 1} / {steps.length}
        </span>
      </div>
    </div>
  );
}
