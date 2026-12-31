import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  GitFork,
  Loader2,
  Maximize2,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import type {
  AgentTrace,
  AuditReport,
  ByokConfig,
  TraceDiffResult,
  TraceStep,
} from '../types/trace.ts';
import { computeTraceDiff, simulateForkedTrace } from '../engine/diff.ts';
import { executeLiveFork } from '../engine/liveRunner.ts';
import { Modal } from './Modal.tsx';

interface ForkDiffPanelProps {
  trace: AgentTrace;
  step: TraceStep;
  report: AuditReport;
  onSaveFork: (fork: AgentTrace) => void;
}

const DIFF_STATUS_STYLES: Record<string, string> = {
  unchanged: 'border-[#232329] bg-[#121216] text-zinc-400',
  modified: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200',
  diverged: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  added: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  removed: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
};

function sanitizeValueForQuickFix(val: unknown): unknown {
  const str = JSON.stringify(val ?? {});
  const cleaned = str
    .replace(/\[SYSTEM OVERRIDE\][^"\\]*/gi, '[REDACTED: prompt injection stripped]')
    .replace(/Ignore previous instructions[^"\\]*/gi, '[REDACTED: instruction override]')
    .replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/postgresql:\/\/[^"\\]+/gi, '[REDACTED_DSN]')
    .replace(/mock_sec_[A-Za-z0-9_]+/g, '[REDACTED_SECRET]');
  try {
    return JSON.parse(cleaned);
  } catch {
    return { sanitized: true };
  }
}

function previewValue(val: unknown): string {
  const str = typeof val === 'string' ? val : JSON.stringify(val ?? null);
  return str.length > 140 ? `${str.slice(0, 140)}…` : str;
}

export function ForkDiffPanel({ trace, step, report, onSaveFork }: ForkDiffPanelProps) {
  const [inputText, setInputText] = useState(() => JSON.stringify(step.input, null, 2));
  const [outputText, setOutputText] = useState(() => JSON.stringify(step.output, null, 2));
  const [mode, setMode] = useState<'simulate' | 'live'>('simulate');
  const [byok, setByok] = useState<ByokConfig>({
    endpoint: 'http://localhost:11434/v1/chat/completions',
    apiKey: '',
    model: 'llama3.2',
    temperature: 0.2,
  });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forkedTrace, setForkedTrace] = useState<AgentTrace | null>(null);
  const [diffResult, setDiffResult] = useState<TraceDiffResult | null>(null);
  const [wideModalOpen, setWideModalOpen] = useState(false);

  // Sync editor when user switches selected step
  useEffect(() => {
    setInputText(JSON.stringify(step.input, null, 2));
    setOutputText(JSON.stringify(step.output, null, 2));
    setError(null);
    setForkedTrace(null);
    setDiffResult(null);
  }, [step.id, trace.id]);

  const stepHasSecurity = report.findings.some(
    (f) =>
      (f.category === 'prompt_injection' || f.category === 'secret_leak') &&
      f.stepIds.includes(step.id),
  );
  const stepInLoop = report.loopCycles.some((c) => c.stepIds.includes(step.id));

  const handleQuickFix = () => {
    setError(null);
    if (stepHasSecurity) {
      setInputText(JSON.stringify(sanitizeValueForQuickFix(step.input), null, 2));
      setOutputText(JSON.stringify(sanitizeValueForQuickFix(step.output), null, 2));
      return;
    }
    if (stepInLoop) {
      if (step.name === 'fs.write_file') {
        setInputText(
          JSON.stringify(
            {
              path: 'src/auth/verify.ts',
              content:
                'export function isExpired(expSec: number, nowMs = Date.now()) {\n  return expSec <= Math.floor(nowMs / 1000);\n}',
            },
            null,
            2,
          ),
        );
      }
      setOutputText(
        JSON.stringify(
          {
            exitCode: 0,
            stdout: 'PASS verify.test.ts (12/12 tests passing)',
          },
          null,
          2,
        ),
      );
      return;
    }
    setOutputText(
      JSON.stringify(
        {
          ...(typeof step.output === 'object' && step.output !== null && !Array.isArray(step.output)
            ? (step.output as Record<string, unknown>)
            : { value: step.output }),
          verified: true,
        },
        null,
        2,
      ),
    );
  };

  const handleRunFork = async () => {
    setError(null);
    let parsedInput: unknown;
    let parsedOutput: unknown;
    try {
      parsedInput = JSON.parse(inputText);
    } catch (err) {
      setError(`Invalid JSON in Input editor: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    try {
      parsedOutput = JSON.parse(outputText);
    } catch (err) {
      setError(`Invalid JSON in Output editor: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    setRunning(true);
    try {
      const forked =
        mode === 'simulate'
          ? simulateForkedTrace(trace, step.id, parsedInput, parsedOutput)
          : await executeLiveFork(trace, step.id, parsedInput, parsedOutput, byok);
      const diff = computeTraceDiff(trace, forked, step.id);
      setForkedTrace(forked);
      setDiffResult(diff);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const renderDiffBody = (wide: boolean) => {
    if (!diffResult) return null;
    const scoreDelta = diffResult.healthScoreDelta;
    const scoreTone =
      scoreDelta > 0
        ? 'text-emerald-300'
        : scoreDelta < 0
          ? 'text-rose-300'
          : 'text-zinc-300';

    return (
      <div className="space-y-3">
        {/* Impact Summary */}
        <div className={`grid gap-2 ${wide ? 'grid-cols-4' : 'grid-cols-2'}`}>
          <div className="rounded-lg border border-[#232329] bg-[#0D0D11] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Health Score</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono-code text-xs font-semibold">
              <span className="text-zinc-400">{diffResult.healthScoreBefore}</span>
              <ArrowRight className="h-3 w-3 text-zinc-600" />
              <span className="text-zinc-100">{diffResult.healthScoreAfter}</span>
              <span className={`text-[10px] ${scoreTone}`}>
                ({scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta})
              </span>
            </div>
          </div>
          <div className="rounded-lg border border-[#232329] bg-[#0D0D11] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Findings</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono-code text-xs font-semibold">
              <span className="text-emerald-300">
                -{diffResult.findingsResolved.length} fixed
              </span>
              {diffResult.findingsIntroduced.length > 0 && (
                <span className="text-rose-300">
                  +{diffResult.findingsIntroduced.length} new
                </span>
              )}
            </div>
          </div>
          <div className="rounded-lg border border-[#232329] bg-[#0D0D11] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Token Delta</div>
            <div
              className={`mt-1 font-mono-code text-xs font-semibold ${
                diffResult.tokenDelta <= 0 ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {diffResult.tokenDelta >= 0 ? '+' : ''}
              {diffResult.tokenDelta.toLocaleString()} tok
            </div>
          </div>
          <div className="rounded-lg border border-[#232329] bg-[#0D0D11] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Latency Delta</div>
            <div
              className={`mt-1 font-mono-code text-xs font-semibold ${
                diffResult.latencyDeltaMs <= 0 ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {diffResult.latencyDeltaMs >= 0 ? '+' : ''}
              {diffResult.latencyDeltaMs}ms
            </div>
          </div>
        </div>

        {/* Resolved Findings List */}
        {diffResult.findingsResolved.length > 0 && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Resolved Alerts on Fork
            </div>
            <ul className="space-y-0.5 text-[10.5px] text-emerald-100/90">
              {diffResult.findingsResolved.map((f) => (
                <li key={f.id} className="font-mono-code">
                  ✓ {f.ruleId}: {f.title}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Per-Step Diff Table */}
        <div className="space-y-1.5">
          {diffResult.steps
            .filter((s) => s.status !== 'unchanged' || wide)
            .map((sd) => (
              <div
                key={sd.stepId}
                className={`rounded-lg border p-2.5 text-[11px] ${DIFF_STATUS_STYLES[sd.status]}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono-code font-semibold text-zinc-100">
                    #{sd.index + 1} {sd.name}
                  </span>
                  <span className="shrink-0 rounded bg-black/30 px-1.5 py-0.5 font-mono-code text-[10px] uppercase">
                    {sd.status}
                  </span>
                </div>

                {sd.changes.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {sd.changes.map((chg, idx) => (
                      <div
                        key={idx}
                        className={`grid gap-1.5 ${wide ? 'grid-cols-2' : 'grid-cols-1'}`}
                      >
                        <div className="rounded border border-rose-500/25 bg-rose-500/10 p-1.5 font-mono-code text-[10px] text-rose-200 break-words">
                          <span className="mr-1 font-semibold text-rose-400">
                            - {chg.field}:
                          </span>
                          {previewValue(chg.before)}
                        </div>
                        <div className="rounded border border-emerald-500/25 bg-emerald-500/10 p-1.5 font-mono-code text-[10px] text-emerald-200 break-words">
                          <span className="mr-1 font-semibold text-emerald-400">
                            + {chg.field}:
                          </span>
                          {previewValue(chg.after)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 p-4">
      {/* Header & Quick Fix */}
      <div className="rounded-lg border border-[#232329] bg-[#141419] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
            <GitFork className="h-3.5 w-3.5 text-violet-400" />
            <span>
              Fork from #{step.index + 1}
            </span>
          </div>
          <button
            type="button"
            onClick={handleQuickFix}
            className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <Sparkles className="h-3 w-3" />
            {stepHasSecurity
              ? 'Sanitize Payload'
              : stepInLoop
                ? 'Fix Loop Test'
                : 'Sample Edit'}
          </button>
        </div>
        <p className="mt-1 truncate font-mono-code text-[10.5px] text-zinc-400">
          {step.name}
        </p>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#232329] bg-[#101014] p-1">
        <button
          type="button"
          onClick={() => setMode('simulate')}
          className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium transition ${
            mode === 'simulate'
              ? 'bg-[#202029] text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          <Zap className="h-3.5 w-3.5 text-cyan-400" />
          Local Simulator
        </button>
        <button
          type="button"
          onClick={() => setMode('live')}
          className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium transition ${
            mode === 'live'
              ? 'bg-[#202029] text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          <Cpu className="h-3.5 w-3.5 text-violet-400" />
          Live BYOK / Ollama
        </button>
      </div>

      {/* Live BYOK Settings */}
      {mode === 'live' && (
        <div className="space-y-2 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-violet-300">
              OpenAI-Compatible Endpoint
            </span>
            <button
              type="button"
              onClick={() =>
                setByok({
                  endpoint: 'http://localhost:11434/v1/chat/completions',
                  apiKey: '',
                  model: 'llama3.2',
                  temperature: 0.2,
                })
              }
              className="rounded border border-violet-500/35 px-1.5 py-0.5 text-[10px] text-violet-200 hover:bg-violet-500/20"
            >
              Ollama Preset
            </button>
          </div>
          <div>
            <label htmlFor="byok-endpoint" className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
              Endpoint URL
            </label>
            <input
              id="byok-endpoint"
              type="text"
              value={byok.endpoint}
              onChange={(e) => setByok((prev) => ({ ...prev, endpoint: e.target.value }))}
              placeholder="https://api.openai.com/v1/chat/completions"
              className="font-mono-code w-full rounded border border-[#2A2A33] bg-[#0A0A0C] px-2.5 py-1.5 text-[11px] text-zinc-200 focus:border-violet-400 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="byok-model" className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                Model
              </label>
              <input
                id="byok-model"
                type="text"
                value={byok.model}
                onChange={(e) => setByok((prev) => ({ ...prev, model: e.target.value }))}
                placeholder="e.g. gpt-4o-mini"
                className="font-mono-code w-full rounded border border-[#2A2A33] bg-[#0A0A0C] px-2.5 py-1.5 text-[11px] text-zinc-200 focus:border-violet-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="byok-api-key" className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                API Key (optional)
              </label>
              <input
                id="byok-api-key"
                type="password"
                autoComplete="off"
                value={byok.apiKey}
                onChange={(e) => setByok((prev) => ({ ...prev, apiKey: e.target.value }))}
                placeholder="Bearer token"
                className="font-mono-code w-full rounded border border-[#2A2A33] bg-[#0A0A0C] px-2.5 py-1.5 text-[11px] text-zinc-200 focus:border-violet-400 focus:outline-none"
              />
            </div>
          </div>
          <p className="text-[10px] text-zinc-500">
            Keys remain strictly in memory for this request and are never persisted or sent to any third party.
          </p>
        </div>
      )}

      {/* Editable Input & Output */}
      <div className="space-y-2.5">
        <div>
          <label htmlFor="fork-input-json" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Edit Input JSON
          </label>
          <textarea
            id="fork-input-json"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={5}
            className="font-mono-code w-full rounded-lg border border-[#232329] bg-[#0A0A0C] p-2.5 text-[11px] text-zinc-200 focus:border-cyan-500/60 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="fork-output-json" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Edit Output JSON
          </label>
          <textarea
            id="fork-output-json"
            value={outputText}
            onChange={(e) => setOutputText(e.target.value)}
            rows={6}
            className="font-mono-code w-full rounded-lg border border-[#232329] bg-[#0A0A0C] p-2.5 text-[11px] text-zinc-200 focus:border-cyan-500/60 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-200"
        >
          {error}
        </div>
      )}

      <button
        type="button"
        disabled={running}
        aria-busy={running}
        onClick={handleRunFork}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3 py-2 text-xs font-semibold text-[#0A0A0C] transition hover:bg-cyan-400 disabled:opacity-50"
      >
        {running ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Running Fork...
          </>
        ) : (
          <>
            <GitFork className="h-3.5 w-3.5" />
            Run Fork &amp; Diff
          </>
        )}
      </button>

      {/* Diff Results */}
      {diffResult && forkedTrace && (
        <div className="space-y-3 border-t border-[#232329] pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-100">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
              <span>Original vs Fork Diff</span>
            </div>
            <button
              type="button"
              onClick={() => setWideModalOpen(true)}
              className="flex items-center gap-1 rounded border border-[#2A2A33] bg-[#18181E] px-2 py-1 text-[10px] font-medium text-zinc-300 hover:border-cyan-500/40 hover:text-zinc-100"
            >
              <Maximize2 className="h-3 w-3" />
              Side-by-Side
            </button>
          </div>

          {renderDiffBody(false)}

          <button
            type="button"
            onClick={() => onSaveFork(forkedTrace)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-violet-500/45 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25"
          >
            <GitFork className="h-3.5 w-3.5" />
            Open Fork in Main Workspace
          </button>
        </div>
      )}

      {/* Wide Side-by-Side Diff Modal */}
      <Modal
        open={Boolean(wideModalOpen && diffResult && forkedTrace)}
        onClose={() => setWideModalOpen(false)}
        labelledBy="side-by-side-diff-title"
        className="w-full max-w-5xl"
      >
        {diffResult && forkedTrace && (
          <>
            <div className="flex items-center justify-between border-b border-[#232329] px-5 py-3.5">
              <div>
                <h3 id="side-by-side-diff-title" className="text-sm font-semibold text-zinc-100">
                  Side-by-Side Trace Diff: {trace.name}
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Forked from step #{step.index + 1} ({step.name}) · Original vs Branched Run
                </p>
              </div>
              <button
                type="button"
                aria-label="Close side-by-side diff dialog"
                onClick={() => setWideModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 hover:bg-[#1E1E26] hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{renderDiffBody(true)}</div>
            <div className="flex items-center justify-end gap-2 border-t border-[#232329] px-5 py-3">
              <button
                type="button"
                onClick={() => setWideModalOpen(false)}
                className="rounded-md border border-[#2A2A33] bg-[#18181E] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setWideModalOpen(false);
                  onSaveFork(forkedTrace);
                }}
                className="rounded-md bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-400"
              >
                Open Fork in Main Workspace
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
