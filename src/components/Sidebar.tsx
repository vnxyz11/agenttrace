import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileJson,
  FileText,
  GitFork,
  Repeat,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AgentTrace, AuditReport, ValidationError } from '../types/trace.ts';
import { createSampleTemplateJson, validateAndParseTrace } from '../engine/diff.ts';
import { downloadFile, generateJsonReport, generateMarkdownReport } from '../engine/exporter.ts';
import { Modal } from './Modal.tsx';

interface SidebarProps {
  presets: AgentTrace[];
  customTraces: AgentTrace[];
  activeTraceId: string;
  auditsById: Map<string, AuditReport>;
  onSelectTrace: (id: string) => void;
  onAddTrace: (trace: AgentTrace) => void;
  onRemoveCustomTrace: (id: string) => void;
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 80) return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300';
  if (score >= 50) return 'border-amber-500/35 bg-amber-500/10 text-amber-300';
  return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
}

export function Sidebar({
  presets,
  customTraces,
  activeTraceId,
  auditsById,
  onSelectTrace,
  onAddTrace,
  onRemoveCustomTrace,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<ValidationError[]>([]);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteErrors, setPasteErrors] = useState<ValidationError[]>([]);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  const activeTrace = [...presets, ...customTraces].find((t) => t.id === activeTraceId);
  const activeAudit = activeTrace ? auditsById.get(activeTrace.id) : undefined;

  const processRawTrace = (raw: string, source: 'upload' | 'paste') => {
    const res = validateAndParseTrace(raw);
    if (!res.ok || !res.trace) {
      if (source === 'upload') {
        setUploadErrors(res.errors);
      } else {
        setPasteErrors(res.errors);
      }
      return;
    }
    setUploadErrors([]);
    setPasteErrors([]);
    onAddTrace(res.trace);
    setPasteModalOpen(false);
    setPasteText('');
  };

  const handleFile = async (file: File) => {
    const text = await file.text();
    processRawTrace(text, 'upload');
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await handleFile(file);
  };

  const handleExportMarkdown = () => {
    if (!activeTrace || !activeAudit) return;
    const md = generateMarkdownReport(activeTrace, activeAudit);
    downloadFile(`${activeTrace.id}-audit.md`, md, 'text/markdown;charset=utf-8');
    setExportSuccess('Markdown');
    window.setTimeout(() => setExportSuccess(null), 1600);
  };

  const handleExportJson = () => {
    if (!activeTrace || !activeAudit) return;
    const json = generateJsonReport(activeTrace, activeAudit);
    downloadFile(`${activeTrace.id}-audit.json`, json, 'application/json;charset=utf-8');
    setExportSuccess('JSON');
    window.setTimeout(() => setExportSuccess(null), 1600);
  };

  const renderScenarioBadges = (report: AuditReport | undefined) => {
    if (!report) return null;
    const badges: React.ReactNode[] = [];
    if (report.countsByCategory.prompt_injection > 0) {
      badges.push(
        <span
          key="inj"
          className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300"
        >
          <ShieldAlert className="h-2.5 w-2.5" />
          Injection
        </span>,
      );
    }
    if (report.countsByCategory.secret_leak > 0) {
      badges.push(
        <span
          key="sec"
          className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300"
        >
          <AlertTriangle className="h-2.5 w-2.5" />
          Secret
        </span>,
      );
    }
    if (report.countsByCategory.loop > 0) {
      badges.push(
        <span
          key="loop"
          className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
        >
          <Repeat className="h-2.5 w-2.5" />
          Loop
        </span>,
      );
    }
    if (badges.length === 0) {
      badges.push(
        <span
          key="ok"
          className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
        >
          <CheckCircle2 className="h-2.5 w-2.5" />
          Clean
        </span>,
      );
    }
    return badges;
  };

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-r border-[#232329] bg-[#0F0F13] lg:w-64 xl:w-72">
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Preset Scenarios */}
        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Demo Scenarios
            </h2>
            <span className="font-mono-code text-[10px] text-zinc-600">{presets.length}</span>
          </div>
          <div className="space-y-2">
            {presets.map((trace) => {
              const report = auditsById.get(trace.id);
              const isActive = trace.id === activeTraceId;
              return (
                <button
                  key={trace.id}
                  type="button"
                  onClick={() => onSelectTrace(trace.id)}
                  className={`w-full rounded-lg border p-2.5 text-left transition ${
                    isActive
                      ? 'border-cyan-500/45 bg-[#161820] shadow-[inset_0_0_0_1px_rgba(34,211,238,0.12)]'
                      : 'border-[#232329] bg-[#121216] hover:border-[#32323B] hover:bg-[#16161C]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12px] font-semibold leading-snug text-zinc-100">
                      {trace.name}
                    </span>
                    {report && (
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-code text-[10px] font-semibold ${getScoreBadgeClasses(report.healthScore)}`}
                      >
                        {report.healthScore}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-zinc-400">
                    {trace.description}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <span className="font-mono-code text-[10px] text-zinc-500">
                      {trace.steps.length} steps
                    </span>
                    <span className="text-zinc-700">·</span>
                    {renderScenarioBadges(report)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Uploaded & Forked Traces */}
        {customTraces.length > 0 && (
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Imported &amp; Forked
              </h2>
              <span className="font-mono-code text-[10px] text-zinc-600">{customTraces.length}</span>
            </div>
            <div className="space-y-1.5">
              {customTraces.map((trace) => {
                const report = auditsById.get(trace.id);
                const isActive = trace.id === activeTraceId;
                return (
                  <div
                    key={trace.id}
                    className={`group flex items-start justify-between gap-1 rounded-lg border p-2 transition ${
                      isActive
                        ? 'border-violet-500/45 bg-[#171520]'
                        : 'border-[#232329] bg-[#121216] hover:border-[#32323B]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTrace(trace.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        {trace.isFork ? (
                          <GitFork className="h-3 w-3 shrink-0 text-violet-400" />
                        ) : (
                          <FileJson className="h-3 w-3 shrink-0 text-cyan-400" />
                        )}
                        <span className="truncate text-[11.5px] font-medium text-zinc-100">
                          {trace.name}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-zinc-500">
                        <span className="font-mono-code">{trace.steps.length} steps</span>
                        {report && (
                          <span
                            className={`rounded border px-1 py-px font-mono-code ${getScoreBadgeClasses(report.healthScore)}`}
                          >
                            {report.healthScore}/100
                          </span>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveCustomTrace(trace.id)}
                      title="Remove trace"
                      aria-label={`Remove trace ${trace.name}`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Drag-and-drop Uploader */}
        <section>
          <h2 className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Load Custom Trace
          </h2>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            className={`cursor-pointer rounded-lg border border-dashed p-3.5 text-center transition ${
              isDragging
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-[#2E2E38] bg-[#121216] hover:border-cyan-500/50 hover:bg-[#15171F]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.jsonl,application/json,text/plain"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) await handleFile(file);
                e.target.value = '';
              }}
            />
            <Upload className="mx-auto h-5 w-5 text-cyan-400/80" />
            <p className="mt-1.5 text-[11px] font-medium text-zinc-200">
              Drop <span className="font-mono-code text-cyan-300">.json</span> or{' '}
              <span className="font-mono-code text-cyan-300">.jsonl</span> trace
            </p>
            <p className="mt-0.5 text-[10px] text-zinc-500">
              Processed 100% locally in your browser
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setPasteErrors([]);
              setPasteModalOpen(true);
            }}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-[#232329] bg-[#121216] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-[#32323B] hover:bg-[#191920] hover:text-zinc-100"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-zinc-400" />
            Paste / Sample JSON
          </button>

          {uploadErrors.length > 0 && (
            <div
              role="alert"
              className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-[10.5px] text-rose-200"
            >
              <div className="mb-1 flex items-center justify-between font-semibold">
                <span>Validation Error</span>
                <button
                  type="button"
                  aria-label="Dismiss validation error"
                  onClick={() => setUploadErrors([])}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-rose-300 hover:bg-rose-500/20 hover:text-rose-100"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <ul className="space-y-0.5 font-mono-code text-[10px]">
                {uploadErrors.slice(0, 4).map((err, i) => (
                  <li key={i}>
                    {err.path}: {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Footer: Export Audit Report */}
      <div className="shrink-0 border-t border-[#232329] bg-[#0D0D11] p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Export Audit Report
          </span>
          {exportSuccess && (
            <span role="status" aria-live="polite" className="text-[10px] font-medium text-emerald-400">
              Saved {exportSuccess}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportMarkdown}
            disabled={!activeTrace}
            className="flex items-center justify-center gap-1.5 rounded-md border border-[#2A2A33] bg-[#15151B] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:border-cyan-500/45 hover:bg-[#191C24] disabled:opacity-40"
          >
            <FileText className="h-3.5 w-3.5 text-cyan-400" />
            <span>Markdown</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!activeTrace}
            className="flex items-center justify-center gap-1.5 rounded-md border border-[#2A2A33] bg-[#15151B] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:border-emerald-500/45 hover:bg-[#171D1A] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Paste / Sample Modal */}
      <Modal
        open={pasteModalOpen}
        onClose={() => setPasteModalOpen(false)}
        labelledBy="import-trace-title"
        className="w-full max-w-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#232329] px-4 py-3">
          <div>
            <h3 id="import-trace-title" className="text-sm font-semibold text-zinc-100">
              Import Trace (JSON / JSONL)
            </h3>
            <p className="text-[11px] text-zinc-400">
              Paste an AgentTrace object, a steps array, or newline-delimited JSONL steps.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close import trace dialog"
            onClick={() => setPasteModalOpen(false)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 hover:bg-[#1E1E26] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="paste-trace-input" className="text-[11px] font-medium text-zinc-300">
              Trace Payload
            </label>
            <button
              type="button"
              onClick={() => {
                setPasteText(createSampleTemplateJson());
                setPasteErrors([]);
              }}
              className="rounded border border-cyan-500/35 bg-cyan-500/10 px-2 py-1 text-[10.5px] font-medium text-cyan-300 transition hover:bg-cyan-500/20"
            >
              Load Sample Template
            </button>
          </div>
          <textarea
            id="paste-trace-input"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={13}
            placeholder='{"id":"my-trace","name":"Demo","steps":[...]}'
            className="font-mono-code w-full rounded-lg border border-[#2A2A33] bg-[#0A0A0C] p-3 text-[11.5px] text-zinc-200 placeholder-zinc-500 focus:border-cyan-500/60 focus:outline-none"
          />
          {pasteErrors.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-200"
            >
              <div className="mb-1 font-semibold">Schema validation failed:</div>
              <ul className="space-y-0.5 font-mono-code text-[10.5px]">
                {pasteErrors.map((err, i) => (
                  <li key={i}>
                    • {err.path}: {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[#232329] px-4 py-3">
          <button
            type="button"
            onClick={() => setPasteModalOpen(false)}
            className="rounded-md border border-[#2A2A33] bg-[#18181E] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-zinc-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => processRawTrace(pasteText, 'paste')}
            className="rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-[#0A0A0C] transition hover:bg-cyan-400"
          >
            Validate &amp; Load Trace
          </button>
        </div>
      </Modal>
    </aside>
  );
}
