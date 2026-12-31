import { useEffect, useMemo, useState } from 'react';
import { Code2, GitFork, Keyboard, Layers, ShieldAlert, Workflow, X } from 'lucide-react';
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
import { Modal } from './components/Modal.tsx';

type InspectorTab = 'payload' | 'audit' | 'fork';
type MobilePane = 'traces' | 'canvas' | 'inspector';

const SHORTCUTS = [
  { key: 'Space', desc: 'Play / pause time-travel replay' },
  { key: '← / →', desc: 'Step backward / forward' },
  { key: '1', desc: 'Switch center canvas to Execution DAG' },
  { key: '2', desc: 'Switch center canvas to Timeline Waterfall' },
  { key: 'F', desc: 'Fit Execution DAG to viewport' },
  { key: '?', desc: 'Toggle keyboard shortcuts dialog' },
  { key: 'Esc', desc: 'Close open dialog' },
];

export default function App() {
  const [customTraces, setCustomTraces] = useState<AgentTrace[]>([]);
  const [activeTraceId, setActiveTraceId] = useState<string>(PRESET_TRACES[1].id);
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('dag');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('payload');
  const [mobilePane, setMobilePane] = useState<MobilePane>('canvas');
  const [selectedStepId, setSelectedStepId] = useState<string>(
    PRESET_TRACES[1].steps[2]?.id ?? PRESET_TRACES[1].steps[0].id,
  );
  const [playheadIndex, setPlayheadIndex] = useState<number>(PRESET_TRACES[1].steps.length - 1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [fitSignal, setFitSignal] = useState<number>(0);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);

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
    setMobilePane('canvas');
  };

  const handleAddTrace = (trace: AgentTrace) => {
    setCustomTraces((prev) => [trace, ...prev]);
    setActiveTraceId(trace.id);
    setIsPlaying(false);
    setPlayheadIndex(Math.max(0, trace.steps.length - 1));
    setSelectedStepId(trace.steps[0]?.id ?? '');
    setInspectorTab('audit');
    setMobilePane('inspector');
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
    setMobilePane('inspector');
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Do not trigger global playback/view shortcuts behind an open modal dialog
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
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
        setMobilePane('canvas');
      } else if (e.key === '2') {
        setCanvasMode('timeline');
        setMobilePane('canvas');
      } else if (e.key === 'f' || e.key === 'F') {
        setCanvasMode('dag');
        setFitSignal((n) => n + 1);
      } else if (e.key === '?') {
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#0A0A0C] text-[#E4E4E7]">
      <a
        href="#main-canvas"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-[#0A0A0C]"
      >
        Skip to canvas
      </a>
      <TopBar
        trace={activeTrace}
        report={activeReport}
        canvasMode={canvasMode}
        onChangeCanvasMode={(mode) => {
          setCanvasMode(mode);
          setMobilePane('canvas');
        }}
        onOpenAuditTab={() => {
          setInspectorTab('audit');
          setMobilePane('inspector');
        }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Responsive Pane Switcher (< lg) */}
      <nav
        aria-label="Workspace pane switcher"
        className="grid shrink-0 grid-cols-3 border-b border-[#232329] bg-[#0D0D11] lg:hidden"
      >
        <button
          type="button"
          aria-pressed={mobilePane === 'traces'}
          onClick={() => setMobilePane('traces')}
          className={`flex items-center justify-center gap-1.5 border-b-2 py-2 text-[11px] font-medium transition ${
            mobilePane === 'traces'
              ? 'border-cyan-400 bg-[#14141A] text-zinc-100'
              : 'border-transparent text-zinc-400'
          }`}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Traces</span>
        </button>
        <button
          type="button"
          aria-pressed={mobilePane === 'canvas'}
          onClick={() => setMobilePane('canvas')}
          className={`flex items-center justify-center gap-1.5 border-b-2 py-2 text-[11px] font-medium transition ${
            mobilePane === 'canvas'
              ? 'border-cyan-400 bg-[#14141A] text-zinc-100'
              : 'border-transparent text-zinc-400'
          }`}
        >
          <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Canvas</span>
        </button>
        <button
          type="button"
          aria-pressed={mobilePane === 'inspector'}
          onClick={() => setMobilePane('inspector')}
          className={`flex items-center justify-center gap-1.5 border-b-2 py-2 text-[11px] font-medium transition ${
            mobilePane === 'inspector'
              ? 'border-cyan-400 bg-[#14141A] text-zinc-100'
              : 'border-transparent text-zinc-400'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Inspector</span>
        </button>
      </nav>

      <main className="flex min-h-0 flex-1 overflow-hidden">
        {/* Pane 1: Left Sidebar */}
        <div className={`${mobilePane === 'traces' ? 'flex w-full' : 'hidden'} lg:flex lg:w-auto`}>
          <Sidebar
            presets={PRESET_TRACES}
            customTraces={customTraces}
            activeTraceId={activeTrace.id}
            auditsById={auditsById}
            onSelectTrace={handleSelectTrace}
            onAddTrace={handleAddTrace}
            onRemoveCustomTrace={handleRemoveCustomTrace}
          />
        </div>

        {/* Pane 2: Center Canvas (DAG or Timeline) */}
        <section
          id="main-canvas"
          tabIndex={-1}
          className={`relative min-w-0 flex-1 overflow-hidden bg-[#0A0A0C] outline-none ${
            mobilePane === 'canvas' ? 'block' : 'hidden'
          } lg:block`}
        >
          {canvasMode === 'dag' ? (
            <ExecutionDag
              traceId={activeTrace.id}
              steps={activeTrace.steps}
              report={activeReport}
              selectedStepId={selectedStep?.id ?? ''}
              playheadIndex={playheadIndex}
              isPlaying={isPlaying}
              fitSignal={fitSignal}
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
        <aside
          className={`${
            mobilePane === 'inspector' ? 'flex w-full' : 'hidden'
          } min-h-0 shrink-0 flex-col border-l border-[#232329] bg-[#0F0F13] lg:flex lg:w-[350px] xl:w-[400px]`}
        >
          <div
            role="tablist"
            aria-label="Inspector panel tabs"
            className="grid shrink-0 grid-cols-3 border-b border-[#232329] bg-[#0D0D11]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'payload'}
              onClick={() => setInspectorTab('payload')}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2.5 text-[11px] font-medium transition ${
                inspectorTab === 'payload'
                  ? 'border-cyan-400 bg-[#14141A] text-zinc-100'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Payload</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'audit'}
              onClick={() => setInspectorTab('audit')}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2.5 text-[11px] font-medium transition ${
                inspectorTab === 'audit'
                  ? 'border-rose-400 bg-[#14141A] text-zinc-100'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Audit</span>
              {activeReport.findings.length > 0 && (
                <span className="rounded-full bg-rose-500/20 px-1.5 font-mono-code text-[10px] font-semibold text-rose-200">
                  {activeReport.findings.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'fork'}
              onClick={() => setInspectorTab('fork')}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2.5 text-[11px] font-medium transition ${
                inspectorTab === 'fork'
                  ? 'border-violet-400 bg-[#14141A] text-zinc-100'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <GitFork className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Fork &amp; Diff</span>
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

      {/* Accessible Keyboard Shortcuts Modal */}
      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        labelledBy="shortcuts-dialog-title"
        className="w-full max-w-md"
      >
        <div className="flex items-center justify-between border-b border-[#232329] px-4 py-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <h3 id="shortcuts-dialog-title" className="text-sm font-semibold text-zinc-100">
              Keyboard Shortcuts
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close keyboard shortcuts dialog"
            onClick={() => setShortcutsOpen(false)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 hover:bg-[#1E1E26] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <ul className="divide-y divide-[#1E1E25] overflow-y-auto px-4 py-2">
          {SHORTCUTS.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-4 py-2.5 text-xs">
              <span className="text-zinc-300">{s.desc}</span>
              <kbd className="shrink-0 whitespace-nowrap rounded border border-[#32323B] bg-[#18181E] px-2 py-0.5 font-mono-code text-[10.5px] font-medium text-cyan-300">
                {s.key}
              </kbd>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
