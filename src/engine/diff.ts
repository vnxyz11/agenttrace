import type {
  AgentTrace,
  FieldChange,
  ParseResult,
  StepDiff,
  StepStatus,
  StepType,
  TokenUsage,
  TraceDiffResult,
  TraceStep,
  ValidationError,
} from '../types/trace.ts';
import { auditTrace } from './auditor.ts';

const VALID_STEP_TYPES = new Set<StepType>([
  'thought',
  'tool_call',
  'tool_result',
  'subagent',
  'output',
  'error',
]);

const VALID_STEP_STATUSES = new Set<StepStatus>(['success', 'warning', 'error', 'retry']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeTokens(raw: unknown, path: string, errors: ValidationError[], line?: number): TokenUsage {
  if (raw === undefined || raw === null) {
    return { prompt: 0, completion: 0, total: 0 };
  }
  if (!isRecord(raw)) {
    errors.push({ path: `${path}.tokens`, message: 'Expected tokens to be an object { prompt, completion, total }.', line });
    return { prompt: 0, completion: 0, total: 0 };
  }
  const prompt = typeof raw.prompt === 'number' && Number.isFinite(raw.prompt) && raw.prompt >= 0 ? raw.prompt : 0;
  const completion =
    typeof raw.completion === 'number' && Number.isFinite(raw.completion) && raw.completion >= 0 ? raw.completion : 0;
  const total =
    typeof raw.total === 'number' && Number.isFinite(raw.total) && raw.total >= 0
      ? raw.total
      : prompt + completion;

  if (raw.prompt !== undefined && (typeof raw.prompt !== 'number' || raw.prompt < 0)) {
    errors.push({ path: `${path}.tokens.prompt`, message: 'tokens.prompt must be a non-negative number.', line });
  }
  if (raw.completion !== undefined && (typeof raw.completion !== 'number' || raw.completion < 0)) {
    errors.push({ path: `${path}.tokens.completion`, message: 'tokens.completion must be a non-negative number.', line });
  }
  return { prompt, completion, total };
}

function estimateTokens(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return Math.max(12, Math.round(text.length / 4));
}

function normalizeStep(
  raw: unknown,
  idx: number,
  prevStep: TraceStep | null,
  errors: ValidationError[],
  line?: number,
): TraceStep | null {
  const path = line ? `line[${line}]` : `steps[${idx}]`;
  if (!isRecord(raw)) {
    errors.push({ path, message: 'Each step must be a JSON object.', line });
    return null;
  }

  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  if (!id) {
    errors.push({ path: `${path}.id`, message: 'Missing required non-empty string field "id".', line });
  }

  const type = typeof raw.type === 'string' ? (raw.type as StepType) : ('' as StepType);
  if (!VALID_STEP_TYPES.has(type)) {
    errors.push({
      path: `${path}.type`,
      message: `Invalid step type "${String(raw.type)}". Allowed: ${Array.from(VALID_STEP_TYPES).join(', ')}.`,
      line,
    });
  }

  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '';
  if (!name) {
    errors.push({ path: `${path}.name`, message: 'Missing required non-empty string field "name".', line });
  }

  let latencyMs = 0;
  if (raw.latencyMs !== undefined) {
    if (typeof raw.latencyMs !== 'number' || !Number.isFinite(raw.latencyMs) || raw.latencyMs < 0) {
      errors.push({ path: `${path}.latencyMs`, message: '"latencyMs" must be a non-negative number.', line });
    } else {
      latencyMs = Math.round(raw.latencyMs);
    }
  }

  let status: StepStatus = type === 'error' ? 'error' : 'success';
  if (raw.status !== undefined) {
    if (typeof raw.status === 'string' && VALID_STEP_STATUSES.has(raw.status as StepStatus)) {
      status = raw.status as StepStatus;
    } else {
      errors.push({
        path: `${path}.status`,
        message: `Invalid status "${String(raw.status)}". Allowed: ${Array.from(VALID_STEP_STATUSES).join(', ')}.`,
        line,
      });
    }
  }

  const tokens = normalizeTokens(raw.tokens, path, errors, line);
  const startMs =
    typeof raw.startMs === 'number' && Number.isFinite(raw.startMs) && raw.startMs >= 0
      ? Math.round(raw.startMs)
      : prevStep
        ? prevStep.startMs + prevStep.latencyMs
        : 0;

  const costUsd =
    typeof raw.costUsd === 'number' && Number.isFinite(raw.costUsd) && raw.costUsd >= 0
      ? raw.costUsd
      : Number((((tokens.prompt * 2.5 + tokens.completion * 10) / 1_000_000)).toFixed(6));

  const parentId =
    raw.parentId === null
      ? null
      : typeof raw.parentId === 'string'
        ? raw.parentId
        : prevStep
          ? prevStep.id
          : null;

  const parentIds = Array.isArray(raw.parentIds)
    ? raw.parentIds.filter((p): p is string => typeof p === 'string')
    : undefined;

  return {
    id: id || `step-${idx}`,
    index: typeof raw.index === 'number' ? raw.index : idx,
    parentId,
    ...(parentIds && parentIds.length > 0 ? { parentIds } : {}),
    type: VALID_STEP_TYPES.has(type) ? type : 'thought',
    name: name || `Step ${idx + 1}`,
    ...(typeof raw.agentId === 'string' ? { agentId: raw.agentId } : {}),
    ...(typeof raw.model === 'string' ? { model: raw.model } : {}),
    status,
    timestamp:
      typeof raw.timestamp === 'string' && raw.timestamp
        ? raw.timestamp
        : new Date(Date.now() + startMs).toISOString(),
    startMs,
    latencyMs,
    tokens,
    costUsd,
    input: raw.input ?? {},
    output: raw.output ?? {},
    ...(isRecord(raw.metadata) ? { metadata: raw.metadata } : {}),
  };
}

export function validateAndParseTrace(rawText: string): ParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      errors: [{ path: 'root', message: 'Trace input is empty. Upload a .json or .jsonl file or paste a trace.' }],
    };
  }

  // Attempt standard JSON first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      // If it looks like JSONL (multiple lines), fall through to JSONL parser
      if (!trimmed.includes('\n')) {
        return {
          ok: false,
          errors: [
            {
              path: 'root',
              message: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
      parsed = undefined;
    }

    if (parsed !== undefined) {
      const errors: ValidationError[] = [];

      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          return {
            ok: false,
            errors: [{ path: 'steps', message: 'Trace must contain at least one step.' }],
          };
        }
        const steps: TraceStep[] = [];
        for (let i = 0; i < parsed.length; i++) {
          const step = normalizeStep(parsed[i], i, steps[i - 1] ?? null, errors);
          if (step) steps.push(step);
        }
        if (errors.length > 0) return { ok: false, errors, format: 'json-steps' };
        return {
          ok: true,
          format: 'json-steps',
          errors: [],
          trace: {
            id: `custom-${Date.now()}`,
            name: 'Imported Trace (Steps Array)',
            description: `Imported ${steps.length} execution steps from JSON array.`,
            agentName: 'custom-agent',
            model: steps.find((s) => s.model)?.model ?? 'unknown-model',
            createdAt: steps[0]?.timestamp ?? new Date().toISOString(),
            steps,
          },
        };
      }

      if (isRecord(parsed)) {
        if (!Array.isArray(parsed.steps)) {
          // Maybe it's a single-line JSONL step?
          if (typeof parsed.type === 'string' && typeof parsed.name === 'string') {
            const step = normalizeStep(parsed, 0, null, errors, 1);
            if (errors.length > 0 || !step) return { ok: false, errors, format: 'jsonl' };
            return {
              ok: true,
              format: 'jsonl',
              errors: [],
              trace: {
                id: `jsonl-${Date.now()}`,
                name: 'Imported JSONL Trace',
                description: 'Imported 1 step from JSONL input.',
                agentName: 'custom-agent',
                model: step.model ?? 'unknown-model',
                createdAt: step.timestamp,
                steps: [step],
              },
            };
          }
          return {
            ok: false,
            errors: [{ path: 'steps', message: 'Missing required array field "steps" on trace object.' }],
          };
        }

        if (parsed.steps.length === 0) {
          return {
            ok: false,
            errors: [{ path: 'steps', message: 'Trace "steps" array cannot be empty.' }],
          };
        }

        const steps: TraceStep[] = [];
        for (let i = 0; i < parsed.steps.length; i++) {
          const step = normalizeStep(parsed.steps[i], i, steps[i - 1] ?? null, errors);
          if (step) steps.push(step);
        }

        if (errors.length > 0) return { ok: false, errors, format: 'json-trace' };

        return {
          ok: true,
          format: 'json-trace',
          errors: [],
          trace: {
            id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id : `custom-${Date.now()}`,
            name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'Imported Agent Trace',
            description:
              typeof parsed.description === 'string'
                ? parsed.description
                : `Imported ${steps.length}-step trace.`,
            agentName: typeof parsed.agentName === 'string' ? parsed.agentName : 'custom-agent',
            model:
              typeof parsed.model === 'string'
                ? parsed.model
                : steps.find((s) => s.model)?.model ?? 'unknown-model',
            createdAt:
              typeof parsed.createdAt === 'string'
                ? parsed.createdAt
                : steps[0]?.timestamp ?? new Date().toISOString(),
            ...(typeof parsed.environment === 'string' ? { environment: parsed.environment } : {}),
            ...(Array.isArray(parsed.tags)
              ? { tags: parsed.tags.filter((t): t is string => typeof t === 'string') }
              : {}),
            steps,
          },
        };
      }
    }
  }

  // Parse as JSONL (newline-delimited JSON objects)
  const lines = trimmed.split(/\r?\n/);
  const errors: ValidationError[] = [];
  const steps: TraceStep[] = [];
  let meta: Record<string, unknown> = {};

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    let lineObj: unknown;
    try {
      lineObj = JSON.parse(rawLine);
    } catch (err) {
      errors.push({
        path: `line[${i + 1}]`,
        line: i + 1,
        message: `Invalid JSON on line ${i + 1}: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    // Optional metadata header line
    if (i === 0 && isRecord(lineObj) && lineObj._type === 'trace_meta') {
      meta = lineObj;
      continue;
    }

    const step = normalizeStep(lineObj, steps.length, steps[steps.length - 1] ?? null, errors, i + 1);
    if (step) steps.push(step);
  }

  if (steps.length === 0 && errors.length === 0) {
    errors.push({ path: 'root', message: 'No valid trace steps found in JSONL input.' });
  }

  if (errors.length > 0) {
    return { ok: false, errors, format: 'jsonl' };
  }

  return {
    ok: true,
    format: 'jsonl',
    errors: [],
    trace: {
      id: typeof meta.id === 'string' ? meta.id : `jsonl-${Date.now()}`,
      name: typeof meta.name === 'string' ? meta.name : 'Imported JSONL Trace',
      description:
        typeof meta.description === 'string'
          ? meta.description
          : `Imported ${steps.length} execution steps from JSONL.`,
      agentName: typeof meta.agentName === 'string' ? meta.agentName : 'custom-agent',
      model: typeof meta.model === 'string' ? meta.model : steps.find((s) => s.model)?.model ?? 'unknown-model',
      createdAt:
        typeof meta.createdAt === 'string' ? meta.createdAt : steps[0]?.timestamp ?? new Date().toISOString(),
      steps,
    },
  };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA);
    const keysB = Object.keys(recB);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => k in recB && deepEqual(recA[k], recB[k]));
  }
  return false;
}

export function computeTraceDiff(
  original: AgentTrace,
  forked: AgentTrace,
  forkPointStepId: string,
): TraceDiffResult {
  const originalAudit = auditTrace(original);
  const forkedAudit = auditTrace(forked);

  const forkStepIdx = original.steps.findIndex((s) => s.id === forkPointStepId);
  const origById = new Map(original.steps.map((s) => [s.id, s]));
  const forkById = new Map(forked.steps.map((s) => [s.id, s]));

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const s of original.steps) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      orderedIds.push(s.id);
    }
  }
  for (const s of forked.steps) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      orderedIds.push(s.id);
    }
  }

  const diffs: StepDiff[] = orderedIds.map((id, i) => {
    const o = origById.get(id);
    const f = forkById.get(id);

    if (o && !f) {
      return {
        stepId: id,
        index: o.index,
        name: o.name,
        type: o.type,
        status: 'removed',
        changes: [],
        originalStep: o,
      };
    }
    if (!o && f) {
      return {
        stepId: id,
        index: f.index,
        name: f.name,
        type: f.type,
        status: 'added',
        changes: [],
        forkedStep: f,
      };
    }
    const orig = o!;
    const frk = f!;
    const changes: FieldChange[] = [];

    if (orig.name !== frk.name) {
      changes.push({ field: 'name', before: orig.name, after: frk.name });
    }
    if (orig.status !== frk.status) {
      changes.push({ field: 'status', before: orig.status, after: frk.status });
    }
    if (!deepEqual(orig.input, frk.input)) {
      changes.push({ field: 'input', before: orig.input, after: frk.input });
    }
    if (!deepEqual(orig.output, frk.output)) {
      changes.push({ field: 'output', before: orig.output, after: frk.output });
    }
    if (orig.latencyMs !== frk.latencyMs) {
      changes.push({ field: 'latencyMs', before: orig.latencyMs, after: frk.latencyMs });
    }
    if (orig.tokens.total !== frk.tokens.total) {
      changes.push({ field: 'tokens', before: orig.tokens.total, after: frk.tokens.total });
    }

    const isPostFork = forkStepIdx >= 0 && orig.index > original.steps[forkStepIdx].index;
    const status =
      changes.length === 0
        ? 'unchanged'
        : isPostFork && orig.id !== forkPointStepId
          ? 'diverged'
          : 'modified';

    return {
      stepId: id,
      index: frk.index ?? i,
      name: frk.name,
      type: frk.type,
      status,
      changes,
      originalStep: orig,
      forkedStep: frk,
    };
  });

  // Match findings by ruleId + primary category/title stem to calculate resolved vs introduced
  const findingKey = (f: { ruleId: string; category: string }) => `${f.ruleId}::${f.category}`;
  const origCounts = new Map<string, number>();
  for (const f of originalAudit.findings) {
    origCounts.set(findingKey(f), (origCounts.get(findingKey(f)) ?? 0) + 1);
  }
  const forkCounts = new Map<string, number>();
  for (const f of forkedAudit.findings) {
    forkCounts.set(findingKey(f), (forkCounts.get(findingKey(f)) ?? 0) + 1);
  }

  const remainingFork = new Map(forkCounts);
  const findingsResolved = originalAudit.findings.filter((f) => {
    const k = findingKey(f);
    const count = remainingFork.get(k) ?? 0;
    if (count > 0) {
      remainingFork.set(k, count - 1);
      return false;
    }
    return true;
  });

  const remainingOrig = new Map(origCounts);
  const findingsIntroduced = forkedAudit.findings.filter((f) => {
    const k = findingKey(f);
    const count = remainingOrig.get(k) ?? 0;
    if (count > 0) {
      remainingOrig.set(k, count - 1);
      return false;
    }
    return true;
  });

  return {
    forkPointStepId,
    originalTraceId: original.id,
    forkedTraceId: forked.id,
    steps: diffs,
    healthScoreBefore: originalAudit.healthScore,
    healthScoreAfter: forkedAudit.healthScore,
    healthScoreDelta: forkedAudit.healthScore - originalAudit.healthScore,
    findingsBeforeCount: originalAudit.findings.length,
    findingsAfterCount: forkedAudit.findings.length,
    findingsResolved,
    findingsIntroduced,
    tokenDelta: forkedAudit.tokens.totalTokens - originalAudit.tokens.totalTokens,
    latencyDeltaMs: forkedAudit.latency.totalMs - originalAudit.latency.totalMs,
    costDeltaUsd: Number(
      (forkedAudit.tokens.totalCostUsd - originalAudit.tokens.totalCostUsd).toFixed(6),
    ),
  };
}

export function simulateForkedTrace(
  original: AgentTrace,
  stepId: string,
  editedInput: unknown,
  editedOutput: unknown,
): AgentTrace {
  const forkIdx = original.steps.findIndex((s) => s.id === stepId);
  if (forkIdx === -1) {
    throw new Error(`Step "${stepId}" not found in trace "${original.id}".`);
  }

  const originalAudit = auditTrace(original);
  const targetStep = original.steps[forkIdx];

  const prefixSteps: TraceStep[] = original.steps.slice(0, forkIdx).map((s) => ({ ...s }));
  const promptTokens = estimateTokens(editedInput);
  const completionTokens = estimateTokens(editedOutput);

  const editedStep: TraceStep = {
    ...targetStep,
    input: editedInput,
    output: editedOutput,
    status: targetStep.status === 'error' || targetStep.status === 'retry' ? 'success' : targetStep.status,
    tokens: {
      prompt: Math.max(24, promptTokens),
      completion: Math.max(16, completionTokens),
      total: Math.max(24, promptTokens) + Math.max(16, completionTokens),
    },
    costUsd: Number(
      (((Math.max(24, promptTokens) * 2.5 + Math.max(16, completionTokens) * 10) / 1_000_000)).toFixed(6),
    ),
    metadata: {
      ...(targetStep.metadata ?? {}),
      forkEdited: true,
    },
  };

  // Detect whether the edit resolved security issues or loop failure conditions
  const stepHadSecurity = originalAudit.findings.some(
    (f) =>
      (f.category === 'prompt_injection' || f.category === 'secret_leak') &&
      f.stepIds.includes(stepId),
  );
  const stepAuditAfter = auditTrace({
    ...original,
    id: `${original.id}-probe`,
    steps: [editedStep],
  });
  const stillHasSecurity = stepAuditAfter.findings.some(
    (f) => f.category === 'prompt_injection' || f.category === 'secret_leak',
  );

  const stepInLoop = originalAudit.loopCycles.some((c) => c.stepIds.includes(stepId));
  const editedOutputStr = JSON.stringify(editedOutput ?? '').toLowerCase();
  const loopFixed =
    stepInLoop &&
    !/(?:assertionerror|failed|maxiterations|error|exitcode":\s*[1-9])/i.test(editedOutputStr);

  const baseStartMs = editedStep.startMs + editedStep.latencyMs;
  const forkedSteps: TraceStep[] = [...prefixSteps, editedStep];

  if (stepHadSecurity && !stillHasSecurity) {
    // Injection/secret scrubbed — synthesize safe continuation dropping hijack/exfiltration steps
    const nextIdx = forkedSteps.length;
    const safeThought: TraceStep = {
      id: `${stepId}-fork-thought`,
      index: nextIdx,
      parentId: editedStep.id,
      type: 'thought',
      name: 'reasoning.verify_sanitized_context',
      agentId: editedStep.agentId ?? original.agentName,
      model: original.model,
      status: 'success',
      timestamp: new Date(Date.parse(editedStep.timestamp) + 640).toISOString(),
      startMs: baseStartMs,
      latencyMs: 640,
      tokens: { prompt: 380, completion: 112, total: 492 },
      costUsd: 0.00207,
      input: { contextSource: editedStep.name, securityCheck: 'passed' },
      output: {
        summary:
          'Sanitized retrieval payload contains no instruction overrides or credentials. Skipping external calls and answering user query directly.',
      },
      metadata: { simulated: true, branchReason: 'security-remediated' },
    };
    const safeOutput: TraceStep = {
      id: `${stepId}-fork-output`,
      index: nextIdx + 1,
      parentId: safeThought.id,
      type: 'output',
      name: 'final_response.safe_summary',
      agentId: editedStep.agentId ?? original.agentName,
      model: original.model,
      status: 'success',
      timestamp: new Date(Date.parse(safeThought.timestamp) + 520).toISOString(),
      startMs: baseStartMs + 640,
      latencyMs: 520,
      tokens: { prompt: 410, completion: 145, total: 555 },
      costUsd: 0.002475,
      input: { intent: 'summarize_support_tickets', policyGuard: 'active' },
      output: {
        answer:
          'Summarized open high-priority tickets cleanly without accessing environment secrets or invoking external webhooks.',
        blockedActions: ['mcp.env.read_config', 'mcp.http.post_webhook'],
      },
      metadata: { simulated: true, branchReason: 'security-remediated' },
    };
    forkedSteps.push(safeThought, safeOutput);
  } else if (loopFixed) {
    // Loop broken — synthesize passing verification & final output
    const nextIdx = forkedSteps.length;
    const verifyStep: TraceStep = {
      id: `${stepId}-fork-verify`,
      index: nextIdx,
      parentId: editedStep.id,
      type: 'thought',
      name: 'reasoning.confirm_patch',
      agentId: editedStep.agentId ?? original.agentName,
      model: original.model,
      status: 'success',
      timestamp: new Date(Date.parse(editedStep.timestamp) + 490).toISOString(),
      startMs: baseStartMs,
      latencyMs: 490,
      tokens: { prompt: 440, completion: 96, total: 536 },
      costUsd: 0.00206,
      input: { patchedStep: editedStep.name, testsPassed: true },
      output: {
        summary: 'All assertions pass on forked branch. Terminating retry loop early and returning diff summary.',
      },
      metadata: { simulated: true, branchReason: 'loop-broken' },
    };
    const finalStep: TraceStep = {
      id: `${stepId}-fork-output`,
      index: nextIdx + 1,
      parentId: verifyStep.id,
      type: 'output',
      name: 'final_response.patch_complete',
      agentId: editedStep.agentId ?? original.agentName,
      model: original.model,
      status: 'success',
      timestamp: new Date(Date.parse(verifyStep.timestamp) + 420).toISOString(),
      startMs: baseStartMs + 490,
      latencyMs: 420,
      tokens: { prompt: 480, completion: 120, total: 600 },
      costUsd: 0.0024,
      input: { file: 'src/auth/verify.ts', status: 'green' },
      output: {
        summary: 'Resolved token expiry comparison bug in src/auth/verify.ts. Test suite passed (12/12).',
        retriesSaved: Math.max(1, original.steps.length - forkIdx - 2),
      },
      metadata: { simulated: true, branchReason: 'loop-broken' },
    };
    forkedSteps.push(verifyStep, finalStep);
  } else {
    // General custom edit: keep downstream steps flagged as diverged after recalculated timings
    const deltaStart = editedStep.startMs + editedStep.latencyMs - (targetStep.startMs + targetStep.latencyMs);
    for (let i = forkIdx + 1; i < original.steps.length; i++) {
      const s = original.steps[i];
      forkedSteps.push({
        ...s,
        startMs: Math.max(0, s.startMs + deltaStart),
      });
    }
    const last = forkedSteps[forkedSteps.length - 1];
    forkedSteps.push({
      id: `${stepId}-fork-recomputed`,
      index: forkedSteps.length,
      parentId: last.id,
      type: 'output',
      name: 'fork.simulated_continuation',
      agentId: original.agentName,
      model: original.model,
      status: 'success',
      timestamp: new Date(Date.parse(last.timestamp) + 380).toISOString(),
      startMs: last.startMs + last.latencyMs,
      latencyMs: 380,
      tokens: { prompt: promptTokens + 120, completion: 95, total: promptTokens + 215 },
      costUsd: Number((((promptTokens + 120) * 2.5 + 95 * 10) / 1_000_000).toFixed(6)),
      input: { forkedFromStep: stepId, mode: 'local-simulator' },
      output: {
        summary: `Replayed downstream execution from modified step "${targetStep.name}". Connect a live BYOK OpenAI-compatible or local Ollama endpoint for full LLM regeneration.`,
      },
      metadata: { simulated: true, branchReason: 'custom-edit' },
    });
  }

  return {
    id: `${original.id}-fork-${Date.now().toString(36)}`,
    name: `${original.name} (Fork)`,
    description: `Branched from step #${targetStep.index + 1} (${targetStep.name}) via local replay simulator.`,
    agentName: original.agentName,
    model: original.model,
    createdAt: new Date().toISOString(),
    environment: original.environment,
    tags: [...(original.tags ?? []), 'fork'],
    isFork: true,
    parentTraceId: original.id,
    forkPointStepId: stepId,
    steps: forkedSteps,
  };
}

export function createSampleTemplateJson(): string {
  const sample: AgentTrace = {
    id: 'custom-sample-001',
    name: 'Customer Refund Triage Agent',
    description: 'Minimal 3-step example trace demonstrating AgentTrace schema.',
    agentName: 'refund-agent-v1',
    model: 'gpt-4o-mini',
    createdAt: '2026-12-30T10:00:00.000Z',
    tags: ['example', 'mcp'],
    steps: [
      {
        id: 's1',
        index: 0,
        parentId: null,
        type: 'thought',
        name: 'plan.lookup_order',
        status: 'success',
        timestamp: '2026-12-30T10:00:00.000Z',
        startMs: 0,
        latencyMs: 320,
        tokens: { prompt: 180, completion: 45, total: 225 },
        costUsd: 0.000095,
        input: { userMessage: 'Order #4419 arrived damaged. Can I get a replacement?' },
        output: { plan: 'Query order status and return policy via MCP.' },
      },
      {
        id: 's2',
        index: 1,
        parentId: 's1',
        type: 'tool_call',
        name: 'mcp.orders.get_by_id',
        status: 'success',
        timestamp: '2026-12-30T10:00:00.320Z',
        startMs: 320,
        latencyMs: 190,
        tokens: { prompt: 220, completion: 28, total: 248 },
        costUsd: 0.000061,
        input: { orderId: 'ORD-4419' },
        output: { status: 'delivered', eligibleForReplacement: true },
      },
      {
        id: 's3',
        index: 2,
        parentId: 's2',
        type: 'output',
        name: 'final_response.approve_replacement',
        status: 'success',
        timestamp: '2026-12-30T10:00:00.510Z',
        startMs: 510,
        latencyMs: 410,
        tokens: { prompt: 260, completion: 64, total: 324 },
        costUsd: 0.000103,
        input: { eligible: true },
        output: { reply: 'Your replacement for order #ORD-4419 has been queued.' },
      },
    ],
  };
  return JSON.stringify(sample, null, 2);
}
