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

  // Chapter markers for anomalous steps along the scrubber
  const anomalyMarkers = useMemo(() => {
    const maxIdx = Math.max(1, steps.length - 1);
    return steps
      .filter((s) => findingBadges.has(s.id))
      .map((s) => {
        const badge = findingBadges.get(s.id)!;
        return {
          stepId: s.id,
          index: s.index,
          name: s.name,
          pct: (s.index / maxIdx) * 100,
          critical: badge.critical,
          label: badge.label,
        };
      });
  }, [steps, findingBadges]);

  const activeStep = steps[playheadIndex];
  const playheadPct = activeStep
    ? Math.min(100, ((activeStep.startMs + activeStep.latencyMs) / wallClock) * 100)
    : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#0A0A0C]">
      {/* Scrubber Toolbar */}
      <div className="flex flex-col gap-2.5 border-b border-[#232329] bg-[#101014] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Transport controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onResetReplay}
              title="Reset replay"
              aria-label="Reset replay to step 1"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#232329] bg-[#15151B] text-zinc-300 transition hover:border-[#32323B] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onStepBack}
              title="Step backward (←)"
              aria-label="Step backward"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#232329] bg-[#15151B] text-zinc-300 transition hover:border-[#32323B] hover:text-white"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-pressed={isPlaying}
              className="flex h-7 items-center gap-1.5 rounded-md bg-cyan-500 px-3 text-xs font-semibold text-[#0A0A0C] transition hover:bg-cyan-400"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={onStepForward}
              title="Step forward (→)"
              aria-label="Step forward"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#232329] bg-[#15151B] text-zinc-300 transition hover:border-[#32323B] hover:text-white"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Timing Readout (non-wrapping) */}
          <div
            className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono-code text-[11px] text-zinc-300"
            aria-live="polite"
          >
            <span className="rounded border border-[#232329] bg-[#15151B] px-1.5 py-0.5 text-[10.5px] font-semibold text-cyan-300">
              #{playheadIndex + 1}/{steps.length}
            </span>
            <span className="text-zinc-200">
              {activeStep ? `${activeStep.startMs + activeStep.latencyMs}ms` : '0ms'}
              <span className="text-zinc-500"> / {wallClock}ms</span>
            </span>
          </div>

          {/* Transport Speed Selector */}
          <div
            role="group"
            aria-label="Replay speed"
            className="flex shrink-0 items-center gap-0.5 rounded-md border border-[#232329] bg-[#141419] p-0.5"
          >
            {[0.5, 1, 2, 4].map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={speed === s}
                onClick={() => onChangeSpeed(s)}
                className={`min-h-6 rounded px-2 py-0.5 font-mono-code text-[10px] font-medium whitespace-nowrap transition ${
                  speed === s
                    ? 'bg-[#23232C] text-cyan-300'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>

        {/* Range Scrubber + Anomaly Chapter Markers */}
        <div className="space-y-1.5">
          <div className="relative flex items-center">
            <input
              type="range"
              aria-label="Timeline step scrubber"
              min={0}
              max={Math.max(0, steps.length - 1)}
              value={playheadIndex}
              onChange={(e) => onScrub(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#232329] accent-cyan-400"
            />
            {anomalyMarkers.map((marker) => (
              <button
                key={marker.stepId}
                type="button"
                title={`Jump to alert #${marker.index + 1} (${marker.label}: ${marker.name})`}
                aria-label={`Jump to alert step ${marker.index + 1}: ${marker.label}`}
                aria-pressed={playheadIndex === marker.index}
                onClick={() => onScrub(marker.index)}
                style={{ left: `calc(${marker.pct}% - 6px)` }}
                className="group absolute -top-2 flex h-5 w-3 items-center justify-center rounded-sm"
              >
                <span
                  className={`block h-3.5 w-1.5 rounded-sm transition group-hover:scale-125 ${
                    marker.critical ? 'bg-rose-500' : 'bg-amber-400'
                  } ${playheadIndex === marker.index ? 'ring-1 ring-white' : 'opacity-85'}`}
                />
              </button>
            ))}
          </div>

          {anomalyMarkers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Alerts:
              </span>
              {anomalyMarkers.slice(0, 6).map((m) => (
                <button
                  key={`chip-${m.stepId}`}
                  type="button"
                  aria-pressed={playheadIndex === m.index}
                  onClick={() => onScrub(m.index)}
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono-code text-[10px] font-medium transition ${
                    playheadIndex === m.index
                      ? m.critical
                        ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                        : 'border-amber-400 bg-amber-500/25 text-amber-100'
                      : m.critical
                        ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                        : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  }`}
                >
                  #{m.index + 1} {m.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Column Headers (responsive fit: hides Tokens on < sm to avoid 390px clip) */}
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_56px] items-center gap-2.5 border-b border-[#232329] bg-[#0D0D11] px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 sm:grid-cols-[minmax(140px,1.2fr)_minmax(120px,1.7fr)_58px_60px]">
        <div className="min-w-0 truncate">Step</div>
        <div className="flex min-w-0 items-center justify-between font-mono-code text-[10px]">
          <span>0ms</span>
          <span className="hidden sm:inline">{Math.round(wallClock * 0.5)}ms</span>
          <span>{wallClock}ms</span>
        </div>
        <div className="whitespace-nowrap text-right">Latency</div>
        <div className="hidden whitespace-nowrap text-right sm:block">Tokens</div>
      </div>

      {/* Waterfall Rows */}
      <div className="relative flex-1 overflow-y-auto overflow-x-hidden divide-y divide-[#1A1A20]">
        {steps.map((step) => {
          const isSelected = step.id === selectedStepId;
          const isReached = step.index <= playheadIndex;
          const leftPct = Math.max(0, Math.min(98, (step.startMs / wallClock) * 100));
          const widthPct = Math.max(2, Math.min(100 - leftPct, (step.latencyMs / wallClock) * 100));
          const badge = findingBadges.get(step.id);
          const barClass = badge?.critical ? 'bg-rose-500' : BAR_COLORS[step.type];

          return (
            <button
              key={step.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectStep(step.id, true)}
              className={`grid w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_56px] items-center gap-2.5 px-3.5 py-2.5 text-left transition sm:grid-cols-[minmax(140px,1.2fr)_minmax(120px,1.7fr)_58px_60px] ${
                isSelected
                  ? 'bg-[#171A23]'
                  : badge?.critical
                    ? 'bg-rose-500/[0.04] hover:bg-rose-500/[0.09]'
                    : 'hover:bg-[#141419]'
              } ${isReached ? 'opacity-100' : 'opacity-45'}`}
            >
              {/* Name */}
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="font-mono-code w-5 shrink-0 text-[10px] text-zinc-400">
                  #{step.index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-mono-code text-[11px] font-medium text-zinc-100">
                      {step.name}
                    </span>
                    {badge && (
                      <span
                        title={badge.label}
                        aria-label={badge.label}
                        className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1 py-px font-mono-code text-[10px] font-semibold ${
                          badge.critical
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {badge.critical ? (
                          <ShieldAlert className="h-2.5 w-2.5" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        <span className="hidden xl:inline">{badge.label}</span>
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[10px] text-zinc-400">
                    {step.type.replace('_', ' ')}
                    {step.agentId ? ` · ${step.agentId}` : ''}
                  </div>
                </div>
              </div>

              {/* Waterfall Bar */}
              <div className="relative h-5 min-w-0 rounded bg-[#14141A]">
                <div className="pointer-events-none absolute inset-0 flex justify-evenly">
                  <div className="w-px bg-[#232329]/70" />
                  <div className="w-px bg-[#232329]/70" />
                  <div className="w-px bg-[#232329]/70" />
                </div>
                <div
                  style={{ left: `${playheadPct}%` }}
                  className="pointer-events-none absolute inset-y-0 z-10 w-px bg-cyan-400/75"
                />
                <div
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`absolute top-1 bottom-1 rounded-sm ${barClass} ${
                    isSelected ? 'ring-1 ring-white/60' : ''
                  }`}
                />
              </div>

              {/* Latency */}
              <div className="whitespace-nowrap text-right font-mono-code text-[10.5px] text-zinc-200">
                {step.latencyMs}ms
              </div>

              {/* Tokens */}
              <div className="hidden whitespace-nowrap text-right font-mono-code text-[10.5px] text-zinc-300 sm:block">
                {step.tokens.total.toLocaleString()}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
