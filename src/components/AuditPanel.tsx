import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  KeyRound,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { AuditCategory, AuditFinding, AuditReport, TraceStep } from '../types/trace.ts';

interface AuditPanelProps {
  report: AuditReport;
  steps: TraceStep[];
  onJumpToStep: (stepId: string) => void;
}

const SEVERITY_STYLES: Record<AuditFinding['severity'], string> = {
  critical: 'border-rose-500/50 bg-rose-500/15 text-rose-200',
  high: 'border-rose-500/35 bg-rose-500/10 text-rose-200',
  medium: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  low: 'border-zinc-500/40 bg-zinc-500/10 text-zinc-200',
};

const CATEGORY_LABELS: Record<'all' | AuditCategory, string> = {
  all: 'All',
  prompt_injection: 'Injection',
  secret_leak: 'Secrets',
  loop: 'Loops',
  bottleneck: 'Latency',
  token_waste: 'Tokens',
};

function CategoryIcon({ category }: { category: AuditCategory }) {
  switch (category) {
    case 'prompt_injection':
      return <ShieldAlert className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />;
    case 'secret_leak':
      return <KeyRound className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />;
    case 'loop':
      return <Repeat className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />;
    case 'bottleneck':
      return <Clock className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />;
    case 'token_waste':
      return <Flame className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />;
  }
}

export function AuditPanel({ report, steps, onJumpToStep }: AuditPanelProps) {
  const [filter, setFilter] = useState<'all' | AuditCategory>('all');
  const stepById = useMemo(() => new Map(steps.map((s) => [s.id, s])), [steps]);

  const filteredFindings = useMemo(() => {
    if (filter === 'all') return report.findings;
    return report.findings.filter((f) => f.category === filter);
  }, [filter, report.findings]);

  const scoreColor =
    report.healthScore >= 80
      ? '#10B981'
      : report.healthScore >= 50
        ? '#F59E0B'
        : '#F43F5E';

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (report.healthScore / 100) * circumference;

  const isAlertState = report.healthGrade !== 'Healthy';

  return (
    <div className="space-y-4 p-4">
      {/* Health Score Card with Sonar Pulse Beacon */}
      <div className="flex items-center gap-4 rounded-xl border border-[#232329] bg-[#141419] p-3.5">
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
          <svg className="h-20 w-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="40" r={radius} fill="none" stroke="#232329" strokeWidth="6" />
            <circle
              cx="40"
              cy="40"
              r={radius}
              fill="none"
              stroke={scoreColor}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className="transition-all duration-500"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono-code text-lg font-bold text-zinc-100">
              {report.healthScore}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-zinc-400">score</span>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center" aria-hidden="true">
              {isAlertState && (
                <>
                  <span
                    style={{ borderColor: scoreColor }}
                    className="sonar-ring absolute inset-0 rounded-full border"
                  />
                  <span
                    style={{ borderColor: scoreColor }}
                    className="sonar-ring-delay absolute inset-0 rounded-full border"
                  />
                </>
              )}
              <span
                style={{ backgroundColor: scoreColor }}
                className="relative h-2 w-2 rounded-full"
              />
            </span>
            {report.healthGrade === 'Healthy' ? (
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${report.healthGrade === 'Degraded' ? 'text-amber-400' : 'text-rose-400'}`}
                aria-hidden="true"
              />
            )}
            <span className="text-sm font-semibold text-zinc-100">{report.healthGrade}</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
            {report.findings.length === 0
              ? 'Zero loops, injections, or secret leaks detected across all steps.'
              : `${report.findings.length} finding(s): ${report.countsBySeverity.critical} critical, ${report.countsBySeverity.high} high, ${report.countsBySeverity.medium} medium.`}
          </p>
        </div>
      </div>

      {/* Latency & Token Profiler Summary */}
      <div className="rounded-lg border border-[#232329] bg-[#121216] p-3">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          <Zap className="h-3 w-3 text-cyan-400" aria-hidden="true" />
          <span>Latency &amp; Token Profiler</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded border border-[#232329] bg-[#0D0D11] px-2.5 py-2">
            <div className="text-[10px] uppercase text-zinc-400">P50 / P95</div>
            <div className="mt-0.5 font-mono-code font-semibold text-zinc-100">
              {report.latency.p50Ms} / {report.latency.p95Ms}ms
            </div>
          </div>
          <div className="rounded border border-[#232329] bg-[#0D0D11] px-2.5 py-2">
            <div className="text-[10px] uppercase text-zinc-400">Wasted Retry</div>
            <div
              className={`mt-0.5 font-mono-code font-semibold ${
                report.tokens.wastedRetryTokens > 0 ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {report.tokens.wastedRetryTokens.toLocaleString()} tok (
              {Math.round(report.tokens.wastedRatio * 100)}%)
            </div>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-2 rounded border border-[#232329] bg-[#0D0D11] px-2.5 py-1.5">
            <div className="min-w-0 truncate">
              <span className="text-[10px] uppercase text-zinc-400">Slowest: </span>
              <span className="font-mono-code text-[10.5px] text-zinc-200">
                {report.latency.slowestStepName ?? '—'}
              </span>
            </div>
            {report.latency.slowestStepId && (
              <button
                type="button"
                onClick={() => onJumpToStep(report.latency.slowestStepId!)}
                className="shrink-0 whitespace-nowrap rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono-code text-[10px] text-cyan-300 transition hover:bg-cyan-500/25"
              >
                {report.latency.slowestStepMs}ms →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Category Filter Chips */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter findings by category">
        {(['all', 'prompt_injection', 'secret_leak', 'loop', 'bottleneck', 'token_waste'] as const).map(
          (cat) => {
            const count =
              cat === 'all' ? report.findings.length : report.countsByCategory[cat];
            if (cat !== 'all' && count === 0) return null;
            const active = filter === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(cat)}
                className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition ${
                  active
                    ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                    : 'border-[#232329] bg-[#121216] text-zinc-300 hover:text-white'
                }`}
              >
                {CATEGORY_LABELS[cat]}{' '}
                <span className="font-mono-code opacity-80">{count}</span>
              </button>
            );
          },
        )}
      </div>

      {/* Findings List */}
      <div className="space-y-2.5">
        {filteredFindings.length === 0 ? (
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4 text-center">
            <CheckCircle2 className="mx-auto h-5 w-5 text-emerald-400" aria-hidden="true" />
            <p className="mt-1.5 text-xs font-medium text-emerald-200">
              All clear in this category
            </p>
            <p className="mt-0.5 text-[10.5px] text-zinc-300">
              Deterministic rules passed with zero violations.
            </p>
          </div>
        ) : (
          filteredFindings.map((finding) => (
            <div
              key={finding.id}
              className="rounded-lg border border-[#232329] bg-[#121216] p-3 transition hover:border-[#32323B]"
            >
              <div className="flex items-start gap-2">
                <div className="mt-0.5 shrink-0">
                  <CategoryIcon category={finding.category} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${SEVERITY_STYLES[finding.severity]}`}
                    >
                      {finding.severity}
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-mono-code text-[10px] text-zinc-400">
                      {finding.ruleId}
                    </span>
                  </div>
                  <h4 className="mt-1.5 text-xs font-semibold leading-snug text-zinc-100">
                    {finding.title}
                  </h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
                    {finding.description}
                  </p>
                  {finding.evidence && (
                    <div className="mt-2 overflow-x-auto rounded border border-[#232329] bg-[#0A0A0C] px-2 py-1 font-mono-code text-[10px] text-rose-200">
                      {finding.evidence}
                    </div>
                  )}
                  <p className="mt-2 text-[10.5px] leading-relaxed text-zinc-400">
                    <span className="font-medium text-zinc-200">Fix: </span>
                    {finding.recommendation}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {finding.stepIds.map((sid) => {
                      const s = stepById.get(sid);
                      return (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => onJumpToStep(sid)}
                          className="whitespace-nowrap rounded border border-[#2A2A33] bg-[#18181E] px-1.5 py-0.5 font-mono-code text-[10px] text-cyan-300 transition hover:border-cyan-500/50 hover:bg-cyan-500/10"
                        >
                          {s ? `#${s.index + 1} ${s.name}` : sid}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
