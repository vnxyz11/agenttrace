import { useEffect, useMemo, useState } from 'react';
import { Code2, GitFork, ShieldAlert } from 'lucide-react';
import type { AgentTrace, AuditReport } from './types/trace.ts';
import { PRESET_TRACES } from './data/presets.ts';
import { auditTrace } from './engine/auditor.ts';
import { TopBar, type CanvasMode } from './components/TopBar.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ExecutionDag } from './components/ExecutionDag.tsx';
import { TimelineScrubber } from './components/TimelineScrubber.tsx';
import { PayloadInspector } from './components/PayloadInspector.tsx';
import { AuditPanel } from './components/AuditPanel.tsx';
import { ForkDiffPanel } from './components/ForkDiffPanel.tsx';

type InspectorTab = 'payload' | 'audit' | 'fork';

export default function App() {
  const [customTraces, setCustomTraces] = useState<AgentTrace[]>([]);
  const [activeTraceId, setActiveTraceId] = useState<string>(PRESET_TRACES[1].id);
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('dag');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('payload');
  const [selectedStepId, setSelectedStepId] = useState<string>(
    PRESET_TRACES[1].steps[2]?.id ?? PRESET_TRACES[1].steps[0].id,
  );
  const [playheadIndex, setPlayheadIndex] = useState<number>(PRESET_TRACES[1].steps.length - 1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);

  const allTraces = useMemo(() => [...PRESET_TRACES, ...customTraces], [customTraces]);

  const auditsById = useMemo(() => {
    const map = new Map<string, AuditReport>();
    for (const t of allTraces) {
      map.set(t.id, auditTrace(t));
    }
    return map;
  }, [allTraces]);

  const activeTrace = useMemo(
    () => allTraces.find((t) => t.id === activeTraceId) ?? PRESET_TRACES[0],
    [allTraces, activeTraceId],
  );

  const activeReport = useMemo(
    () => auditsById.get(activeTrace.id) ?? auditTrace(activeTrace),
    [auditsById, activeTrace],
  );

  const selectedStep = useMemo(
    () => activeTrace.steps.find((s) => s.id === selectedStepId) ?? activeTrace.steps[0],
    [activeTrace, selectedStepId],
  );

  const selectedStepFindings = useMemo(
    () =>
      selectedStep
        ? activeReport.findings.filter((f) => f.stepIds.includes(selectedStep.id))
        : [],
    [activeReport, selectedStep],
  );

  const handleSelectTrace = (id: string) => {
    const target = allTraces.find((t) => t.id === id);
    if (!target) return;
    setActiveTraceId(id);
    setIsPlaying(false);
    setPlayheadIndex(Math.max(0, target.steps.length - 1));
    const report = auditsById.get(id);
    const firstCriticalStepId = report?.findings[0]?.stepIds[0];
    setSelectedStepId(firstCriticalStepId ?? target.steps[0]?.id ?? '');
  };

  const handleAddTrace = (trace: AgentTrace) => {
    setCustomTraces((prev) => [trace, ...prev]);
    setActiveTraceId(trace.id);
    setIsPlaying(false);
    setPlayheadIndex(Math.max(0, trace.steps.length - 1));
    setSelectedStepId(trace.steps[0]?.id ?? '');
    setInspectorTab('audit');
  };

  const handleRemoveCustomTrace = (id: string) => {
    setCustomTraces((prev) => prev.filter((t) => t.id !== id));
    if (activeTraceId === id) {
      handleSelectTrace(PRESET_TRACES[0].id);
    }
  };

  const handleSelectStep = (stepId: string, syncPlayhead = false) => {
    setSelectedStepId(stepId);
    if (syncPlayhead) {
      const idx = activeTrace.steps.findIndex((s) => s.id === stepId);
      if (idx >= 0) setPlayheadIndex(idx);
    }
  };

  const handleJumpToStep = (stepId: string) => {
    handleSelectStep(stepId, true);
    setInspectorTab('payload');
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (playheadIndex >= activeTrace.steps.length - 1) {
      setPlayheadIndex(0);
      setSelectedStepId(activeTrace.steps[0]?.id ?? '');
    }
    setIsPlaying(true);
  };

  const handleStepBack = () => {
    setIsPlaying(false);
    const next = Math.max(0, playheadIndex - 1);
    setPlayheadIndex(next);
    if (activeTrace.steps[next]) setSelectedStepId(activeTrace.steps[next].id);
  };

  const handleStepForward = () => {
    setIsPlaying(false);
    const next = Math.min(activeTrace.steps.length - 1, playheadIndex + 1);
    setPlayheadIndex(next);
    if (activeTrace.steps[next]) setSelectedStepId(activeTrace.steps[next].id);
  };

  const handleResetReplay = () => {
    setIsPlaying(false);
    setPlayheadIndex(0);
    if (activeTrace.steps[0]) setSelectedStepId(activeTrace.steps[0].id);
  };

  const handleScrub = (index: number) => {
    setIsPlaying(false);
    const clamped = Math.max(0, Math.min(activeTrace.steps.length - 1, index));
    setPlayheadIndex(clamped);
    if (activeTrace.steps[clamped]) setSelectedStepId(activeTrace.steps[clamped].id);
  };

  // Playback timer
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(180, Math.round(850 / speed));
    const timer = window.setInterval(() => {
      setPlayheadIndex((prev) => {
        const next = prev + 1;
        if (next >= activeTrace.steps.length) {
          setIsPlaying(false);
          return prev;
        }
        const nextStep = activeTrace.steps[next];
        if (nextStep) setSelectedStepId(nextStep.id);
        return next;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, activeTrace.steps]);

  // Global keyboard shortcuts (skip when typing inside inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepBack();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepForward();
      } else if (e.key === '1') {
        setCanvasMode('dag');
      } else if (e.key === '2') {
        setCanvasMode('timeline');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0A0A0C] text-[#E4E4E7]">
      <TopBar
        trace={activeTrace}
        report={activeReport}
        canvasMode={canvasMode}
        onChangeCanvasMode={setCanvasMode}
        onOpenAuditTab={() => setInspectorTab('audit')}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        {/* Pane 1: Left Sidebar */}
        <Sidebar
          presets={PRESET_TRACES}
          customTraces={customTraces}
          activeTraceId={activeTrace.id}
          auditsById={auditsById}
          onSelectTrace={handleSelectTrace}
          onAddTrace={handleAddTrace}
          onRemoveCustomTrace={handleRemoveCustomTrace}
        />

        {/* Pane 2: Center Canvas (DAG or Timeline) */}
        <section className="relative min-w-0 flex-1 overflow-hidden bg-[#0A0A0C]">
          {canvasMode === 'dag' ? (
            <ExecutionDag
              steps={activeTrace.steps}
              report={activeReport}
              selectedStepId={selectedStep?.id ?? ''}
              playheadIndex={playheadIndex}
              isPlaying={isPlaying}
              onSelectStep={handleSelectStep}
              onTogglePlay={handleTogglePlay}
              onStepBack={handleStepBack}
              onStepForward={handleStepForward}
              onResetReplay={handleResetReplay}
            />
          ) : (
            <TimelineScrubber
              steps={activeTrace.steps}
              report={activeReport}
              selectedStepId={selectedStep?.id ?? ''}
              playheadIndex={playheadIndex}
              isPlaying={isPlaying}
              speed={speed}
              onSelectStep={handleSelectStep}
              onScrub={handleScrub}
              onTogglePlay={handleTogglePlay}
              onStepBack={handleStepBack}
              onStepForward={handleStepForward}
              onResetReplay={handleResetReplay}
              onChangeSpeed={setSpeed}
            />
          )}
        </section>

        {/* Pane 3: Right Inspector Panel */}
        <aside className="flex w-[400px] shrink-0 flex-col border-l border-[#232329] bg-[#0F0F13]">
          {/* Inspector Tabs */}
          <div className="grid shrink-0 grid-cols-3 border-b border-[#232329] bg-[#0D0D11]">
            <button
              type="button"
              onClick={() => setInspectorTab('payload')}
              className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-[11px] font-medium transition ${
                inspectorTab === 'payload'
                  ? 'border-cyan-400 bg-[#14141A] text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Payload
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('audit')}
              className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-[11px] font-medium transition ${
                inspectorTab === 'audit'
                  ? 'border-rose-400 bg-[#14141A] text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Audit
              {activeReport.findings.length > 0 && (
                <span className="rounded-full bg-rose-500/20 px-1.5 font-mono-code text-[9.5px] font-semibold text-rose-300">
                  {activeReport.findings.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('fork')}
              className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-[11px] font-medium transition ${
                inspectorTab === 'fork'
                  ? 'border-violet-400 bg-[#14141A] text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <GitFork className="h-3.5 w-3.5" />
              Fork &amp; Diff
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {inspectorTab === 'payload' && selectedStep && (
              <PayloadInspector
                step={selectedStep}
                report={activeReport}
                stepFindings={selectedStepFindings}
                onForkFromStep={() => setInspectorTab('fork')}
              />
            )}
            {inspectorTab === 'audit' && (
              <AuditPanel
                report={activeReport}
                steps={activeTrace.steps}
                onJumpToStep={handleJumpToStep}
              />
            )}
            {inspectorTab === 'fork' && selectedStep && (
              <ForkDiffPanel
                trace={activeTrace}
                step={selectedStep}
                report={activeReport}
                onSaveFork={handleAddTrace}
              />
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
