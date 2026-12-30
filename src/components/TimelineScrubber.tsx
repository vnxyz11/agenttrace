import { useMemo } from 'react';
import {
  AlertTriangle,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { AuditReport, TraceStep } from '../types/trace.ts';

interface TimelineScrubberProps {
  steps: TraceStep[];
  report: AuditReport;
  selectedStepId: string;
  playheadIndex: number;
  isPlaying: boolean;
  speed: number;
  onSelectStep: (stepId: string, syncPlayhead?: boolean) => void;
  onScrub: (index: number) => void;
  onTogglePlay: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onResetReplay: () => void;
  onChangeSpeed: (speed: number) => void;
}

const BAR_COLORS: Record<TraceStep['type'], string> = {
  thought: 'bg-zinc-400/80',
  tool_call: 'bg-cyan-400/85',
  tool_result: 'bg-sky-400/85',
  subagent: 'bg-violet-400/85',
  output: 'bg-emerald-400/85',
  error: 'bg-rose-500/90',
};

export function TimelineScrubber({
  steps,
  report,
  selectedStepId,
  playheadIndex,
  isPlaying,
  speed,
  onSelectStep,
  onScrub,
  onTogglePlay,
  onStepBack,
  onStepForward,
  onResetReplay,
  onChangeSpeed,
}: TimelineScrubberProps) {
  const wallClock = Math.max(1, report.latency.wallClockMs);

  const findingBadges = useMemo(() => {
    const map = new Map<string, { critical: boolean; label: string }>();
    for (const f of report.findings) {
      if (f.category === 'bottleneck' || f.category === 'token_waste') continue;
      for (const sid of f.stepIds) {
        if (!map.has(sid) || f.severity === 'critical') {
          map.set(sid, {
            critical: f.severity === 'critical' || f.severity === 'high',
            label: f.ruleId,
          });
        }
      }
    }
    return map;
  }, [report.findings]);

  const activeStep = steps[playheadIndex];
  const playheadPct = activeStep
    ? Math.min(100, ((activeStep.startMs + activeStep.latencyMs) / wallClock) * 100)
    : 0;

  return (
    <div className="flex h-full flex-col bg-[#0A0A0C]">
      {/* Scrubber Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232329] bg-[#101014] px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onResetReplay}
            title="Reset replay"
            className="rounded-md border border-[#232329] bg-[#15151B] p-1.5 text-zinc-400 transition hover:text-zinc-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onStepBack}
            title="Step backward (←)"
            className="rounded-md border border-[#232329] bg-[#15151B] p-1.5 text-zinc-400 transition hover:text-zinc-100"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-[#0A0A0C] transition hover:bg-cyan-400"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={onStepForward}
            title="Step forward (→)"
            className="rounded-md border border-[#232329] bg-[#15151B] p-1.5 text-zinc-400 transition hover:text-zinc-100"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Range Scrubber */}
        <div className="flex min-w-[200px] flex-1 items-center gap-3">
          <span className="font-mono-code text-[11px] text-zinc-400">
            #{playheadIndex + 1}/{steps.length}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, steps.length - 1)}
            value={playheadIndex}
            onChange={(e) => onScrub(Number(e.target.value))}
            className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-[#232329] accent-cyan-400"
          />
          <span className="font-mono-code text-[11px] text-zinc-400">
            {activeStep ? `${activeStep.startMs + activeStep.latencyMs}ms` : '0ms'} /{' '}
            {wallClock}ms
          </span>
        </div>

        {/* Speed Controls */}
        <div className="flex items-center gap-1 rounded-md border border-[#232329] bg-[#141419] p-0.5">
          {[0.5, 1, 2, 4].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChangeSpeed(s)}
              className={`rounded px-2 py-0.5 font-mono-code text-[10px] font-medium transition ${
                speed === s
                  ? 'bg-[#23232C] text-cyan-300'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-[minmax(220px,1.2fr)_minmax(240px,2fr)_72px_76px] items-center gap-3 border-b border-[#232329] bg-[#0D0D11] px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
        <div>Step / Operation</div>
        <div className="flex items-center justify-between font-mono-code">
          <span>0ms</span>
          <span>{Math.round(wallClock * 0.25)}ms</span>
          <span>{Math.round(wallClock * 0.5)}ms</span>
          <span>{Math.round(wallClock * 0.75)}ms</span>
          <span>{wallClock}ms</span>
        </div>
        <div className="text-right">Latency</div>
        <div className="text-right">Tokens</div>
      </div>

      {/* Waterfall Rows */}
      <div className="relative flex-1 overflow-y-auto divide-y divide-[#1A1A20]">
        {steps.map((step) => {
          const isSelected = step.id === selectedStepId;
          const isReached = step.index <= playheadIndex;
          const leftPct = Math.max(0, Math.min(98, (step.startMs / wallClock) * 100));
          const widthPct = Math.max(1.5, Math.min(100 - leftPct, (step.latencyMs / wallClock) * 100));
          const badge = findingBadges.get(step.id);
          const barClass = badge?.critical ? 'bg-rose-500' : BAR_COLORS[step.type];

          return (
            <button
              key={step.id}
              type="button"
              onClick={() => onSelectStep(step.id, true)}
              className={`grid w-full grid-cols-[minmax(220px,1.2fr)_minmax(240px,2fr)_72px_76px] items-center gap-3 px-4 py-2.5 text-left transition ${
                isSelected
                  ? 'bg-[#171A23]'
                  : badge?.critical
                    ? 'bg-rose-500/[0.04] hover:bg-rose-500/[0.09]'
                    : 'hover:bg-[#141419]'
              } ${isReached ? 'opacity-100' : 'opacity-40'}`}
            >
              {/* Name */}
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-mono-code w-6 shrink-0 text-[10px] text-zinc-500">
                  #{step.index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-mono-code text-[11.5px] font-medium text-zinc-100">
                      {step.name}
                    </span>
                    {badge && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.2 font-mono-code text-[9px] font-semibold ${
                          badge.critical
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {badge.critical ? (
                          <ShieldAlert className="h-2.5 w-2.5" />
                        ) : (
                          <AlertTriangle className="h-2.5 w-2.5" />
                        )}
                        {badge.label}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[9.5px] text-zinc-500">
                    <span>{step.type.replace('_', ' ')}</span>
                    {step.agentId && <span>· {step.agentId}</span>}
                  </div>
                </div>
              </div>

              {/* Waterfall Bar */}
              <div className="relative h-5 rounded bg-[#14141A]">
                {/* Gridlines */}
                <div className="pointer-events-none absolute inset-0 flex justify-evenly">
                  <div className="w-px bg-[#232329]/70" />
                  <div className="w-px bg-[#232329]/70" />
                  <div className="w-px bg-[#232329]/70" />
                </div>
                {/* Playhead line */}
                <div
                  style={{ left: `${playheadPct}%` }}
                  className="pointer-events-none absolute inset-y-0 z-10 w-px bg-cyan-400/70"
                />
                {/* Latency span */}
                <div
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`absolute top-1 bottom-1 rounded-sm ${barClass} ${
                    isSelected ? 'ring-1 ring-white/50' : ''
                  }`}
                />
              </div>

              {/* Latency */}
              <div className="font-mono-code text-right text-[11px] text-zinc-300">
                {step.latencyMs}ms
              </div>

              {/* Tokens */}
              <div className="font-mono-code text-right text-[11px] text-zinc-400">
                {step.tokens.total.toLocaleString()}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
