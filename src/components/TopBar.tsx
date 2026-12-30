import {
  Activity,
  Clock,
  Coins,
  GitBranch,
  GitFork,
  Layers,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Timer,
} from 'lucide-react';
import type { AgentTrace, AuditReport } from '../types/trace.ts';

export type CanvasMode = 'dag' | 'timeline';

interface TopBarProps {
  trace: AgentTrace;
  report: AuditReport;
  canvasMode: CanvasMode;
  onChangeCanvasMode: (mode: CanvasMode) => void;
  onOpenAuditTab: () => void;
}

export function TopBar({
  trace,
  report,
  canvasMode,
  onChangeCanvasMode,
  onOpenAuditTab,
}: TopBarProps) {
  const score = report.healthScore;
  const isHealthy = report.healthGrade === 'Healthy';
  const isDegraded = report.healthGrade === 'Degraded';

  const scoreTone = isHealthy
    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
    : isDegraded
      ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
      : 'border-rose-500/40 bg-rose-500/15 text-rose-300';

  const criticalOrHigh = report.countsBySeverity.critical + report.countsBySeverity.high;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#232329] bg-[#0D0D11] px-4">
      {/* Left: Brand & Active Trace */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10">
            <Activity className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold tracking-tight text-zinc-100">AgentTrace</span>
            <span className="hidden rounded border border-[#232329] bg-[#15151B] px-1.5 py-0.5 text-[9px] font-medium tracking-wider text-zinc-400 xl:inline-block">
              CLIENT-SIDE • ZERO BACKEND
            </span>
          </div>
        </div>

        <div className="h-4 w-px bg-[#232329] shrink-0" />

        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-medium text-zinc-200">{trace.name}</span>
          {trace.isFork && (
            <span className="flex shrink-0 items-center gap-1 rounded border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
              <GitFork className="h-2.5 w-2.5" />
              Fork
            </span>
          )}
          <span className="hidden shrink-0 rounded border border-[#232329] bg-[#14141A] px-1.5 py-0.5 font-mono-code text-[10px] text-zinc-400 lg:inline-block">
            {trace.model}
          </span>
        </div>
      </div>

      {/* Center: KPI Pills */}
      <div className="hidden items-center gap-1.5 md:flex">
        <button
          type="button"
          onClick={onOpenAuditTab}
          className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition hover:brightness-110 ${scoreTone}`}
          title="Open Security & Anomaly Audit panel"
        >
          {isHealthy ? (
            <ShieldCheck className="h-3.5 w-3.5" />
          ) : isDegraded ? (
            <ShieldAlert className="h-3.5 w-3.5" />
          ) : (
            <ShieldX className="h-3.5 w-3.5" />
          )}
          <span className="font-mono-code">{score}/100</span>
          <span className="hidden text-[10px] font-normal opacity-80 xl:inline">
            {report.healthGrade}
          </span>
        </button>

        <div className="flex items-center gap-1 rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-300">
          <Layers className="h-3 w-3 text-zinc-500" />
          <span className="font-mono-code">{trace.steps.length}</span>
          <span className="text-[10px] text-zinc-500">steps</span>
        </div>

        <div className="flex items-center gap-1 rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-300">
          <Coins className="h-3 w-3 text-zinc-500" />
          <span className="font-mono-code">{report.tokens.totalTokens.toLocaleString()}</span>
          <span className="text-[10px] text-zinc-500">tok</span>
        </div>

        <div className="hidden items-center gap-1 rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-300 lg:flex">
          <span className="font-mono-code text-emerald-300/90">
            ${report.tokens.totalCostUsd.toFixed(4)}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-300">
          <Timer className="h-3 w-3 text-zinc-500" />
          <span className="text-[10px] text-zinc-500">P95</span>
          <span className="font-mono-code">{report.latency.p95Ms}ms</span>
        </div>

        {report.findings.length > 0 && (
          <button
            type="button"
            onClick={onOpenAuditTab}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition hover:brightness-110 ${
              criticalOrHigh > 0
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            <span className="font-mono-code">{report.findings.length}</span>
            <span className="text-[10px]">
              alert{report.findings.length === 1 ? '' : 's'}
            </span>
          </button>
        )}
      </div>

      {/* Right: Canvas View Mode Toggle */}
      <div className="flex shrink-0 items-center rounded-lg border border-[#232329] bg-[#121216] p-0.5">
        <button
          type="button"
          onClick={() => onChangeCanvasMode('dag')}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
            canvasMode === 'dag'
              ? 'bg-[#202028] text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
          title="Execution DAG (shortcut: 1)"
        >
          <GitBranch className="h-3.5 w-3.5 text-cyan-400" />
          <span>DAG</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeCanvasMode('timeline')}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
            canvasMode === 'timeline'
              ? 'bg-[#202028] text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
          title="Timeline Waterfall Scrubber (shortcut: 2)"
        >
          <Clock className="h-3.5 w-3.5 text-amber-400" />
          <span>Timeline</span>
        </button>
      </div>
    </header>
  );
}
