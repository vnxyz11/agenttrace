import {
  Activity,
  Clock,
  Coins,
  GitBranch,
  GitFork,
  Keyboard,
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
  onOpenShortcuts: () => void;
}

export function TopBar({
  trace,
  report,
  canvasMode,
  onChangeCanvasMode,
  onOpenAuditTab,
  onOpenShortcuts,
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
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#232329] bg-[#0D0D11] px-3 sm:px-4">
      {/* Left: Brand & Active Trace */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10">
            <Activity className="h-4 w-4 text-cyan-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold tracking-tight text-zinc-100">AgentTrace</span>
            <span className="hidden rounded border border-[#232329] bg-[#15151B] px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-zinc-300 2xl:inline-block">
              CLIENT-SIDE • ZERO BACKEND
            </span>
          </div>
        </div>

        <div className="hidden h-4 w-px shrink-0 bg-[#232329] sm:block" aria-hidden="true" />

        <div className="hidden min-w-0 items-center gap-2 sm:flex">
          <span
            className="truncate text-xs font-medium text-zinc-100"
            title={trace.name}
          >
            {trace.name}
          </span>
          {trace.isFork && (
            <span className="flex shrink-0 items-center gap-1 rounded border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
              <GitFork className="h-2.5 w-2.5" aria-hidden="true" />
              Fork
            </span>
          )}
          <span className="hidden shrink-0 rounded border border-[#232329] bg-[#14141A] px-1.5 py-0.5 font-mono-code text-[10px] text-zinc-300 xl:inline-block">
            {trace.model}
          </span>
        </div>
      </div>

      {/* Center: KPI Pills */}
      <div className="hidden shrink-0 items-center gap-1.5 md:flex">
        <button
          type="button"
          onClick={onOpenAuditTab}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition hover:brightness-110 ${scoreTone}`}
          title="Open Security & Anomaly Audit panel"
          aria-label={`Agent health score ${score} out of 100, ${report.healthGrade}. Open audit panel.`}
        >
          {isHealthy ? (
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          ) : isDegraded ? (
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="font-mono-code">{score}/100</span>
          <span className="hidden text-[10px] font-normal opacity-90 xl:inline">
            {report.healthGrade}
          </span>
        </button>

        <div className="hidden items-center gap-1 whitespace-nowrap rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-200 lg:flex">
          <Layers className="h-3 w-3 text-zinc-400" aria-hidden="true" />
          <span className="font-mono-code">{trace.steps.length}</span>
          <span className="text-[10px] text-zinc-400">steps</span>
        </div>

        <div className="hidden items-center gap-1 whitespace-nowrap rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-200 xl:flex">
          <Coins className="h-3 w-3 text-zinc-400" aria-hidden="true" />
          <span className="font-mono-code">{report.tokens.totalTokens.toLocaleString()}</span>
          <span className="text-[10px] text-zinc-400">tok</span>
        </div>

        <div className="hidden items-center gap-1 whitespace-nowrap rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-200 2xl:flex">
          <span className="font-mono-code text-emerald-300">
            ${report.tokens.totalCostUsd.toFixed(4)}
          </span>
        </div>

        <div className="flex items-center gap-1 whitespace-nowrap rounded-md border border-[#232329] bg-[#121216] px-2 py-1 text-[11px] text-zinc-200">
          <Timer className="h-3 w-3 text-zinc-400" aria-hidden="true" />
          <span className="text-[10px] text-zinc-400">P95</span>
          <span className="font-mono-code">{report.latency.p95Ms}ms</span>
        </div>

        {report.findings.length > 0 && (
          <button
            type="button"
            onClick={onOpenAuditTab}
            className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium transition hover:brightness-110 ${
              criticalOrHigh > 0
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            <span className="font-mono-code">{report.findings.length}</span>
            <span className="text-[10px]">
              alert{report.findings.length === 1 ? '' : 's'}
            </span>
          </button>
        )}
      </div>

      {/* Right: Shortcuts & Canvas View Mode Toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          aria-label="Open keyboard shortcuts dialog"
          className="hidden h-7 w-7 items-center justify-center rounded-md border border-[#232329] bg-[#121216] text-zinc-300 transition hover:border-[#32323B] hover:text-white sm:flex"
        >
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <div
          role="group"
          aria-label="Canvas visualization mode"
          className="flex shrink-0 items-center rounded-lg border border-[#232329] bg-[#121216] p-0.5"
        >
          <button
            type="button"
            aria-pressed={canvasMode === 'dag'}
            onClick={() => onChangeCanvasMode('dag')}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              canvasMode === 'dag'
                ? 'bg-[#202028] text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
            title="Execution DAG (shortcut: 1)"
          >
            <GitBranch className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            <span>DAG</span>
          </button>
          <button
            type="button"
            aria-pressed={canvasMode === 'timeline'}
            onClick={() => onChangeCanvasMode('timeline')}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              canvasMode === 'timeline'
                ? 'bg-[#202028] text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
            title="Timeline Waterfall Scrubber (shortcut: 2)"
          >
            <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>Timeline</span>
          </button>
        </div>
      </div>
    </header>
  );
}
