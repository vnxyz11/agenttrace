import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Cpu,
  GitFork,
  MessageSquare,
  ShieldAlert,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AuditFinding, AuditReport, TraceStep } from '../types/trace.ts';
import { JsonHighlighter } from './JsonHighlighter.tsx';

interface PayloadInspectorProps {
  step: TraceStep;
  report: AuditReport;
  stepFindings: AuditFinding[];
  onForkFromStep: () => void;
}

const TYPE_META: Record<
  TraceStep['type'],
  { label: string; color: string; icon: React.ComponentType<{ className?: string }> }
> = {
  thought: { label: 'Thought', color: 'text-zinc-200 border-zinc-600/50 bg-zinc-500/10', icon: Brain },
  tool_call: { label: 'Tool / MCP Call', color: 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10', icon: Wrench },
  tool_result: { label: 'Tool Result', color: 'text-sky-300 border-sky-500/40 bg-sky-500/10', icon: Cpu },
  subagent: { label: 'Sub-Agent', color: 'text-violet-300 border-violet-500/40 bg-violet-500/10', icon: GitFork },
  output: { label: 'Final Output', color: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10', icon: MessageSquare },
  error: { label: 'Error', color: 'text-rose-300 border-rose-500/40 bg-rose-500/15', icon: XCircle },
};

const STATUS_BADGE: Record<TraceStep['status'], string> = {
  success: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  retry: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
  error: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

export function PayloadInspector({
  step,
  report,
  stepFindings,
  onForkFromStep,
}: PayloadInspectorProps) {
  const meta = TYPE_META[step.type];
  const Icon = meta.icon;
  const sharePct =
    report.latency.totalMs > 0
      ? Math.round((step.latencyMs / report.latency.totalMs) * 100)
      : 0;

  return (
    <div className="space-y-4 p-4">
      {/* Step Header */}
      <div className="rounded-lg border border-[#232329] bg-[#141419] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono-code shrink-0 rounded bg-[#1E1E26] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">
            #{step.index + 1}
          </span>
          <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.color}`}>
            <Icon className="h-3 w-3" />
            {meta.label}
          </span>
          <span className={`ml-auto shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${STATUS_BADGE[step.status]}`}>
            {step.status}
          </span>
        </div>
        <h3 className="mt-2 font-mono-code break-words text-xs font-semibold text-zinc-100">
          {step.name}
        </h3>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-code text-[10px] text-zinc-400">
          <span>id: {step.id}</span>
          {step.agentId && <span>agent: {step.agentId}</span>}
          <span>+{step.startMs}ms</span>
        </div>
      </div>

      {/* 4-cell Metric Grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[#232329] bg-[#121216] p-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            Latency
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono-code text-sm font-semibold text-zinc-100">
              {step.latencyMs}ms
            </span>
            <span className="font-mono-code text-[10px] text-zinc-400">{sharePct}% share</span>
          </div>
        </div>
        <div className="rounded-lg border border-[#232329] bg-[#121216] p-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            Est. Cost
          </div>
          <div className="mt-1 font-mono-code text-sm font-semibold text-emerald-300">
            ${step.costUsd.toFixed(5)}
          </div>
        </div>
        <div className="col-span-2 rounded-lg border border-[#232329] bg-[#121216] p-2.5">
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-400">
            <span>Token Breakdown</span>
            <span className="font-mono-code text-zinc-200">
              {step.tokens.total.toLocaleString()} total
            </span>
          </div>
          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-[#1E1E26]">
            {step.tokens.total > 0 && (
              <>
                <div
                  className="bg-cyan-400/85"
                  style={{ width: `${(step.tokens.prompt / step.tokens.total) * 100}%` }}
                />
                <div
                  className="bg-emerald-400/85"
                  style={{ width: `${(step.tokens.completion / step.tokens.total) * 100}%` }}
                />
              </>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between font-mono-code text-[10px] text-zinc-300">
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" aria-hidden="true" />
              prompt: {step.tokens.prompt.toLocaleString()}
            </span>
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              completion: {step.tokens.completion.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* Attached Audit Findings */}
      {stepFindings.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-300">
            Alerts On This Step ({stepFindings.length})
          </div>
          {stepFindings.map((f) => (
            <div
              key={f.id}
              className={`rounded-lg border p-2.5 text-[11px] ${
                f.severity === 'critical' || f.severity === 'high'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5 font-semibold">
                {f.severity === 'critical' || f.severity === 'high' ? (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="shrink-0 whitespace-nowrap rounded bg-black/30 px-1 py-px font-mono-code text-[10px] opacity-95">
                  {f.ruleId}
                </span>
                <span className="min-w-0 truncate">{f.title}</span>
              </div>
              {f.evidence && (
                <div className="mt-1.5 overflow-x-auto whitespace-nowrap rounded bg-black/30 px-1.5 py-0.5 font-mono-code text-[10px] opacity-90">
                  {f.evidence}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Input Payload */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Input Payload
          </h4>
        </div>
        <JsonHighlighter value={step.input} maxHeightClass="max-h-56" />
      </section>

      {/* Output Payload */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Output Payload
          </h4>
        </div>
        <JsonHighlighter value={step.output} maxHeightClass="max-h-64" />
      </section>

      {/* Fork Action */}
      <button
        type="button"
        onClick={onForkFromStep}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25"
      >
        <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Fork from Step #{step.index + 1}</span>
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
