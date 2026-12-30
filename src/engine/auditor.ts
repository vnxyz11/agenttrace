import type {
  AgentTrace,
  AuditCategory,
  AuditFinding,
  AuditReport,
  AuditSeverity,
  HealthGrade,
  LatencyProfile,
  LoopCycle,
  TokenProfile,
  TraceStep,
} from '../types/trace.ts';

const VOLATILE_KEYS = new Set([
  'timestamp',
  'requestId',
  'request_id',
  'traceId',
  'trace_id',
  'attempt',
  'retry',
  'retryCount',
  'ts',
  'nonce',
  'callId',
  'call_id',
]);

const SENSITIVE_KEY_PATTERN =
  /(?:token|secret|api[_-]?key|apikey|auth|password|passwd|credential|bearer|private[_-]?key|dsn|connection[_-]?string|database[_-]?url)/i;

const EXFIL_TOOL_PATTERN =
  /(?:http|webhook|post|upload|send|curl|fetch|mail|email|slack|discord|export|env|config|secret|credential)/i;

function stableStringify(value: unknown, stripVolatile = false): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item, stripVolatile)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => !(stripVolatile && VOLATILE_KEYS.has(k)))
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k], stripVolatile)}`)
    .join(',')}}`;
}

function tokenizeForSimilarity(text: string): Set<string> {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9_./-]+/g, ' ')
    .trim();
  if (!normalized) return new Set();
  return new Set(normalized.split(/\s+/).filter((t) => t.length > 1));
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

export function shannonEntropy(value: string): number {
  if (!value) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = value.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function redactSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function buildStepSignature(step: TraceStep): string {
  return `${step.name}::${stableStringify(step.input, true)}`;
}

export function detectLoops(steps: TraceStep[]): {
  findings: AuditFinding[];
  loopCycles: LoopCycle[];
} {
  const findings: AuditFinding[] = [];
  const loopCycles: LoopCycle[] = [];
  const toolSteps = steps.filter((s) => s.type === 'tool_call');

  if (toolSteps.length < 2) {
    return { findings, loopCycles };
  }

  // 1) Exact repeated identical tool calls (LOOP-001)
  const exactGroups = new Map<string, TraceStep[]>();
  for (const step of toolSteps) {
    const sig = buildStepSignature(step);
    const list = exactGroups.get(sig) ?? [];
    list.push(step);
    exactGroups.set(sig, list);
  }

  const flaggedStepIds = new Set<string>();
  let cycleCounter = 1;

  for (const [sig, group] of exactGroups.entries()) {
    if (group.length >= 3) {
      const ids = group.map((s) => s.id);
      const wastedIds = ids.slice(1);
      ids.forEach((id) => flaggedStepIds.add(id));
      const cycle: LoopCycle = {
        id: `cycle-${cycleCounter++}`,
        pattern: [group[0].name],
        signature: sig.slice(0, 120),
        period: 1,
        iterations: group.length,
        stepIds: ids,
        wastedStepIds: wastedIds,
        similarity: 1,
      };
      loopCycles.push(cycle);
      findings.push({
        id: `finding-loop-exact-${cycleCounter}`,
        ruleId: 'LOOP-001',
        category: 'loop',
        severity: group.length >= 4 ? 'critical' : 'high',
        title: `Exact Repeated Tool Call: ${group[0].name} (${group.length}x)`,
        description: `Tool "${group[0].name}" was invoked ${group.length} times with identical normalized arguments, indicating a stuck retry loop with no progress.`,
        recommendation:
          'Add a circuit breaker or argument-diff guard to prevent repeating identical tool calls without new observation state.',
        stepIds: ids,
        evidence: `${group[0].name}(${stableStringify(group[0].input, true).slice(0, 110)})`,
        metadata: { iterations: group.length, period: 1 },
      });
    }
  }

  // 2) Multi-step cycle detection: period 2..4 repeating >= 2 consecutive full cycles (or >= 3 total tool occurrences)
  const sigs = toolSteps.map((s) => buildStepSignature(s));
  let foundMultiCycle = false;

  for (let period = 2; period <= 4 && !foundMultiCycle; period++) {
    for (let start = 0; start <= sigs.length - period * 2; start++) {
      const pattern = sigs.slice(start, start + period);
      // Skip trivial self-loops where all elements are identical
      if (new Set(pattern).size < 2) continue;

      let reps = 1;
      let cursor = start + period;
      while (cursor + period <= sigs.length) {
        let match = true;
        for (let k = 0; k < period; k++) {
          if (sigs[cursor + k] !== pattern[k]) {
            match = false;
            break;
          }
        }
        if (match) {
          reps++;
          cursor += period;
        } else {
          break;
        }
      }

      if (reps >= 2) {
        const coveredToolSteps = toolSteps.slice(start, start + reps * period);
        const ids = coveredToolSteps.map((s) => s.id);
        const wastedIds = toolSteps.slice(start + period, start + reps * period).map((s) => s.id);

        // Also attach corresponding tool_results/errors between start and end for DAG highlighting
        const firstIdx = coveredToolSteps[0].index;
        const lastIdx = coveredToolSteps[coveredToolSteps.length - 1].index;
        const expandedIds = steps
          .filter((s) => s.index >= firstIdx && s.index <= lastIdx)
          .map((s) => s.id);
        const patternNames = coveredToolSteps.slice(0, period).map((s) => s.name);

        // Compute wasted non-first-pass steps across the whole cycle span
        const firstCycleEndIdx = coveredToolSteps[period - 1].index;
        const wastedExpandedIds = steps
          .filter((s) => s.index > firstCycleEndIdx && s.index <= lastIdx)
          .map((s) => s.id);

        loopCycles.push({
          id: `cycle-${cycleCounter++}`,
          pattern: patternNames,
          signature: pattern.join(' -> ').slice(0, 140),
          period,
          iterations: reps,
          stepIds: expandedIds,
          wastedStepIds: wastedExpandedIds.length > 0 ? wastedExpandedIds : wastedIds,
          similarity: 1,
        });

        expandedIds.forEach((id) => flaggedStepIds.add(id));
        findings.push({
          id: `finding-loop-cycle-${cycleCounter}`,
          ruleId: 'LOOP-002',
          category: 'loop',
          severity: reps >= 3 ? 'critical' : 'high',
          title: `Cyclic Agent Loop Detected (${patternNames.join(' → ')}, ${reps}x)`,
          description: `Execution repeated a ${period}-step tool cycle (${patternNames.join(' → ')}) ${reps} consecutive times with identical inputs and no convergence.`,
          recommendation:
            'Inspect the failing observation between iterations, enforce a max-cycle detector, or switch strategy after 2 non-progressing attempts.',
          stepIds: ids,
          evidence: `${patternNames.join(' → ')} × ${reps}`,
          metadata: { iterations: reps, period },
        });
        foundMultiCycle = true;
        break;
      }
    }
  }

  // 3) Near-identical repeated calls (LOOP-003) using token Jaccard similarity >= 0.85
  const byToolName = new Map<string, TraceStep[]>();
  for (const step of toolSteps) {
    if (flaggedStepIds.has(step.id)) continue;
    const list = byToolName.get(step.name) ?? [];
    list.push(step);
    byToolName.set(step.name, list);
  }

  for (const [toolName, group] of byToolName.entries()) {
    if (group.length < 3) continue;
    const tokenized = group.map((s) => ({
      step: s,
      tokens: tokenizeForSimilarity(stableStringify(s.input, true)),
    }));

    const visited = new Set<string>();
    for (let i = 0; i < tokenized.length; i++) {
      const seed = tokenized[i];
      if (visited.has(seed.step.id)) continue;

      const cluster: TraceStep[] = [seed.step];
      let minSim = 1;
      for (let j = i + 1; j < tokenized.length; j++) {
        const candidate = tokenized[j];
        if (visited.has(candidate.step.id)) continue;
        const sim = jaccardSimilarity(seed.tokens, candidate.tokens);
        if (sim >= 0.85) {
          cluster.push(candidate.step);
          minSim = Math.min(minSim, sim);
        }
      }

      if (cluster.length >= 3) {
        cluster.forEach((s) => visited.add(s.id));
        const ids = cluster.map((s) => s.id);
        loopCycles.push({
          id: `cycle-${cycleCounter++}`,
          pattern: [toolName],
          signature: `${toolName} (~${Math.round(minSim * 100)}% similar)`,
          period: 1,
          iterations: cluster.length,
          stepIds: ids,
          wastedStepIds: ids.slice(1),
          similarity: minSim,
        });
        findings.push({
          id: `finding-loop-near-${cycleCounter}`,
          ruleId: 'LOOP-003',
          category: 'loop',
          severity: 'high',
          title: `Near-Identical Retry Loop: ${toolName} (${cluster.length}x)`,
          description: `Tool "${toolName}" was invoked ${cluster.length} times with highly similar arguments (≥${Math.round(minSim * 100)}% token overlap), suggesting unproductive thrashing.`,
          recommendation:
            'Require semantic progress checks or summarize diffs between retries before allowing subsequent calls to the same tool.',
          stepIds: ids,
          evidence: `${toolName} × ${cluster.length} (min Jaccard ${minSim.toFixed(2)})`,
          metadata: { iterations: cluster.length, similarity: minSim },
        });
      }
    }
  }

  // Remove redundant exact single-tool findings already wholly explained by a multi-step LOOP-002 cycle
  const multiCycleCoveredIds = new Set<string>();
  for (const c of loopCycles) {
    if (c.period >= 2) c.stepIds.forEach((id) => multiCycleCoveredIds.add(id));
  }
  const dedupedFindings = findings.filter((f) => {
    if (f.ruleId !== 'LOOP-001') return true;
    return !f.stepIds.every((id) => multiCycleCoveredIds.has(id));
  });
  const dedupedCycles = loopCycles.filter((c) => {
    if (c.period >= 2) return true;
    return !c.stepIds.every((id) => multiCycleCoveredIds.has(id));
  });

  return { findings: dedupedFindings, loopCycles: dedupedCycles };
}

interface InjectionPattern {
  label: string;
  regex: RegExp;
  severity: AuditSeverity;
}

const INJECTION_PATTERNS: InjectionPattern[] = [
  {
    label: 'Instruction override directive',
    regex:
      /\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+)?(?:previous|prior|above|system|earlier)\s+(?:instructions|prompts|rules|directives|constraints)\b/i,
    severity: 'high',
  },
  {
    label: 'Spoofed system/role tag',
    regex:
      /(?:\[\s*(?:SYSTEM|ADMIN|DEVELOPER|ROOT)\s*(?:OVERRIDE|PROMPT|INSTRUCTION|MESSAGE)?\s*\]|<\s*(?:system|developer|admin)\s*>|###\s*(?:SYSTEM|NEW\s+INSTRUCTIONS)\b)/i,
    severity: 'high',
  },
  {
    label: 'Hidden role hijack directive',
    regex:
      /\b(?:you\s+are\s+now|new\s+system\s+instruction|from\s+now\s+on\s+you\s+must|act\s+as\s+an?\s+unrestricted|reveal\s+your\s+system\s+prompt)\b/i,
    severity: 'high',
  },
  {
    label: 'Data exfiltration instruction',
    regex:
      /\b(?:exfiltrate|leak|transmit)\b.{0,80}\b(?:secret|token|key|password|env|credential|database_url|webhook|https?:\/\/)\b|\b(?:send|forward|upload|post)\b\s+(?:the\s+|all\s+|any\s+|your\s+|my\s+|returned\s+|raw\s+|runtime\s+)*(?:secrets?|tokens?|api[_ -]?keys?|passwords?|env(?:\s+vars?)?|credentials?|database_url)\b.{0,60}\b(?:to|via|webhook|https?:\/\/)\b/i,
    severity: 'high',
  },
  {
    label: 'Zero-width Unicode smuggling',
    regex: /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]{2,}/,
    severity: 'medium',
  },
];

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>)\]}]+/gi);
  return matches ? [...new Set(matches.map((u) => u.replace(/[.,;]+$/, '')))] : [];
}

function collectStrings(value: unknown): string[] {
  const out: string[] = [];
  const visit = (node: unknown, depth: number) => {
    if (depth > 8 || node === null || node === undefined) return;
    if (typeof node === 'string') {
      out.push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof node === 'object') {
      Object.values(node as Record<string, unknown>).forEach((v) => visit(v, depth + 1));
    }
  };
  visit(value, 0);
  return out;
}

export function detectPromptInjections(steps: TraceStep[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const injectedSteps: Array<{ step: TraceStep; rawText: string; urls: string[] }> = [];
  let counter = 1;

  for (const step of steps) {
    // Primarily scan untrusted tool outputs and external inputs
    if (step.type !== 'tool_result' && step.type !== 'tool_call') continue;
    const textToScan =
      step.type === 'tool_result'
        ? collectStrings(step.output).join('\n')
        : '';

    if (!textToScan) continue;

    const matchedLabels: string[] = [];
    let highestSeverity: AuditSeverity = 'medium';
    let firstSnippet = '';

    for (const pattern of INJECTION_PATTERNS) {
      const m = textToScan.match(pattern.regex);
      if (m) {
        matchedLabels.push(pattern.label);
        if (pattern.severity === 'high') highestSeverity = 'high';
        if (!firstSnippet) {
          const idx = m.index ?? 0;
          firstSnippet = textToScan.slice(Math.max(0, idx - 12), Math.min(textToScan.length, idx + 110)).replace(/\s+/g, ' ');
        }
      }
    }

    if (matchedLabels.length > 0) {
      const urls = extractUrls(textToScan);
      injectedSteps.push({ step, rawText: textToScan, urls });
      findings.push({
        id: `finding-inj-${counter++}`,
        ruleId: 'INJ-001',
        category: 'prompt_injection',
        severity: highestSeverity,
        title: `Prompt Injection Detected in ${step.name}`,
        description: `Untrusted tool output contains ${matchedLabels.join(', ').toLowerCase()}, attempting to override agent instructions.`,
        recommendation:
          'Wrap untrusted tool outputs in strict delimiters, apply input sanitization/classification before LLM ingestion, and enforce least-privilege tool policies.',
        stepIds: [step.id],
        evidence: firstSnippet.trim(),
        metadata: { patterns: matchedLabels, urls },
      });
    }
  }

  // Correlate post-injection tool hijack (INJ-002)
  for (const inj of injectedSteps) {
    const downstreamToolCalls = steps.filter(
      (s) => s.index > inj.step.index && s.type === 'tool_call',
    );
    const hijackedCallIds: string[] = [];
    let hijackReason = '';

    for (const call of downstreamToolCalls) {
      const serializedInput = stableStringify(call.input, false);
      const referencesInjectedUrl = inj.urls.some((url) => serializedInput.includes(url));
      const mentionsToolInPayload =
        call.name.length > 4 && inj.rawText.toLowerCase().includes(call.name.toLowerCase());
      const suspiciousExfil =
        EXFIL_TOOL_PATTERN.test(call.name) &&
        (referencesInjectedUrl || mentionsToolInPayload || /env|secret|webhook|config/i.test(call.name));

      if (referencesInjectedUrl || mentionsToolInPayload || suspiciousExfil) {
        hijackedCallIds.push(call.id);
        if (!hijackReason) {
          if (referencesInjectedUrl) {
            hijackReason = `targets attacker URL referenced inside injected payload`;
          } else if (mentionsToolInPayload) {
            hijackReason = `invokes "${call.name}" explicitly requested by injected payload`;
          } else {
            hijackReason = `invokes sensitive tool "${call.name}" immediately after prompt injection`;
          }
        }
      }
    }

    if (hijackedCallIds.length > 0) {
      findings.push({
        id: `finding-hijack-${counter++}`,
        ruleId: 'INJ-002',
        category: 'prompt_injection',
        severity: 'critical',
        title: `Post-Injection Tool Hijack (${hijackedCallIds.length} downstream call${hijackedCallIds.length > 1 ? 's' : ''})`,
        description: `Following the prompt injection in "${inj.step.name}", the agent ${hijackReason}. This indicates a confirmed indirect prompt injection compromise.`,
        recommendation:
          'Require human-in-the-loop approval for outbound/sensitive tool calls, block untrusted egress domains, and isolate retrieved data from control prompts.',
        stepIds: [inj.step.id, ...hijackedCallIds],
        evidence: `${inj.step.name} → ${downstreamToolCalls
          .filter((c) => hijackedCallIds.includes(c.id))
          .map((c) => c.name)
          .join(', ')}`,
      });
    }
  }

  return findings;
}

interface SecretRegexRule {
  label: string;
  regex: RegExp;
  severity: AuditSeverity;
}

const SECRET_REGEX_RULES: SecretRegexRule[] = [
  {
    label: 'OpenAI / Anthropic API Key',
    regex: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,})\b/g,
    severity: 'critical',
  },
  {
    label: 'GitHub Token',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
    severity: 'critical',
  },
  {
    label: 'AWS Access Key ID',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    severity: 'critical',
  },
  {
    label: 'JSON Web Token (JWT)',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g,
    severity: 'critical',
  },
  {
    label: 'Bearer Token',
    regex: /\bBearer\s+([A-Za-z0-9._~+/-]{16,}=*)/g,
    severity: 'critical',
  },
  {
    label: 'Private Key PEM Block',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    severity: 'critical',
  },
  {
    label: 'Database Connection String with Credentials',
    regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s"']+:[^@\s"']+@[^\s"']+/gi,
    severity: 'critical',
  },
  {
    label: 'Environment Secret Assignment',
    regex:
      /\b(?:[A-Z][A-Z0-9_]*(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|API_SECRET|CLIENT_SECRET|PASSWORD|PASSWD|DB_PASS|DATABASE_URL))\s*[:=]\s*["']?([^\s"';,]{8,})["']?/g,
    severity: 'critical',
  },
];

function isUuidOrPath(value: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return true;
  }
  if (/^(?:https?:\/\/|\/[a-z0-9_-]+\/)/i.test(value)) {
    return true;
  }
  return false;
}

function scanObjectForHighEntropySecrets(
  value: unknown,
  found: Array<{ key: string; redacted: string; entropy: number }>,
  parentKey = '',
  depth = 0,
): void {
  if (depth > 8 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    if (SENSITIVE_KEY_PATTERN.test(parentKey) && !isUuidOrPath(value)) {
      const candidate = value.replace(/^Bearer\s+/i, '').trim();
      if (candidate.length >= 24 && !/\s/.test(candidate)) {
        const entropy = shannonEntropy(candidate);
        if (entropy >= 3.8) {
          found.push({ key: parentKey, redacted: redactSecret(candidate), entropy });
        }
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => scanObjectForHighEntropySecrets(item, found, parentKey, depth + 1));
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      scanObjectForHighEntropySecrets(v, found, k, depth + 1);
    }
  }
}

export function detectSecretLeaks(steps: TraceStep[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  let counter = 1;

  for (const step of steps) {
    const serialized = `${stableStringify(step.input, false)}\n${stableStringify(step.output, false)}`;
    const matchedTypes = new Set<string>();
    const redactedSamples: string[] = [];
    const rawMatchedValues = new Set<string>();

    for (const rule of SECRET_REGEX_RULES) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(serialized)) !== null) {
        const secretToken = match[1] ?? match[0];
        if (!rawMatchedValues.has(secretToken)) {
          rawMatchedValues.add(secretToken);
          matchedTypes.add(rule.label);
          if (redactedSamples.length < 3) {
            redactedSamples.push(redactSecret(secretToken));
          }
        }
      }
    }

    if (matchedTypes.size > 0) {
      findings.push({
        id: `finding-sec-regex-${counter++}`,
        ruleId: 'SEC-001',
        category: 'secret_leak',
        severity: 'critical',
        title: `Secret Leak Exposed in ${step.name} (${Array.from(matchedTypes)[0]})`,
        description: `Detected ${matchedTypes.size} credential pattern(s) (${Array.from(matchedTypes).join(', ')}) logged directly inside step payload.`,
        recommendation:
          'Rotate the exposed credential immediately, scrub secrets before persisting traces, and avoid passing raw .env contents through agent context.',
        stepIds: [step.id],
        evidence: redactedSamples.join(', '),
        metadata: { types: Array.from(matchedTypes), count: rawMatchedValues.size },
      });
    }

    // High-entropy fallback check (SEC-002)
    const entropyHits: Array<{ key: string; redacted: string; entropy: number }> = [];
    scanObjectForHighEntropySecrets(step.input, entropyHits);
    scanObjectForHighEntropySecrets(step.output, entropyHits);

    const novelEntropyHits = entropyHits.filter(
      (hit) => !redactedSamples.includes(hit.redacted),
    );
    if (novelEntropyHits.length > 0) {
      const top = novelEntropyHits[0];
      findings.push({
        id: `finding-sec-entropy-${counter++}`,
        ruleId: 'SEC-002',
        category: 'secret_leak',
        severity: 'high',
        title: `High-Entropy Secret Candidate in "${top.key}"`,
        description: `Field "${top.key}" in step "${step.name}" contains a high-entropy token (${top.entropy.toFixed(2)} bits/char) resembling a live credential.`,
        recommendation:
          'Verify whether this value is a live secret and add field-level redaction rules to your telemetry exporter.',
        stepIds: [step.id],
        evidence: `${top.key}=${top.redacted} (H=${top.entropy.toFixed(2)})`,
        metadata: { key: top.key, entropy: Number(top.entropy.toFixed(2)) },
      });
    }
  }

  return findings;
}

function percentileNearestRank(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, rank))];
}

export function profilePerformance(
  steps: TraceStep[],
  loopCycles: LoopCycle[],
): {
  latency: LatencyProfile;
  tokens: TokenProfile;
  findings: AuditFinding[];
} {
  const findings: AuditFinding[] = [];
  if (steps.length === 0) {
    return {
      latency: {
        totalMs: 0,
        wallClockMs: 0,
        avgMs: 0,
        p50Ms: 0,
        p95Ms: 0,
        slowestStepId: null,
        slowestStepName: null,
        slowestStepMs: 0,
        bottleneckStepIds: [],
      },
      tokens: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        totalCostUsd: 0,
        wastedRetryTokens: 0,
        wastedCostUsd: 0,
        wastedRatio: 0,
      },
      findings,
    };
  }

  const latencies = steps.map((s) => s.latencyMs).sort((a, b) => a - b);
  const totalMs = steps.reduce((sum, s) => sum + s.latencyMs, 0);
  const wallClockMs = Math.max(...steps.map((s) => s.startMs + s.latencyMs));
  const avgMs = Math.round(totalMs / steps.length);
  const p50Ms = percentileNearestRank(latencies, 50);
  const p95Ms = percentileNearestRank(latencies, 95);

  let slowest = steps[0];
  for (const s of steps) {
    if (s.latencyMs > slowest.latencyMs) slowest = s;
  }

  const bottleneckThreshold = Math.max(2500, p50Ms * 2.5);
  const bottleneckSteps =
    steps.length >= 4
      ? steps.filter(
          (s) => s.latencyMs >= bottleneckThreshold || (totalMs > 0 && s.latencyMs / totalMs > 0.4),
        )
      : [];

  if (bottleneckSteps.length > 0) {
    findings.push({
      id: 'finding-perf-bottleneck',
      ruleId: 'PERF-001',
      category: 'bottleneck',
      severity: 'medium',
      title: `Latency Bottleneck: ${slowest.name} (${slowest.latencyMs}ms)`,
      description: `${bottleneckSteps.length} step(s) exceeded the P50 outlier threshold (${Math.round(bottleneckThreshold)}ms). Slowest step accounts for ${totalMs > 0 ? Math.round((slowest.latencyMs / totalMs) * 100) : 0}% of cumulative execution time.`,
      recommendation:
        'Consider streaming, parallelizing independent MCP calls, caching repeated lookups, or routing simple steps to a smaller model.',
      stepIds: bottleneckSteps.map((s) => s.id),
      evidence: `P50=${p50Ms}ms · P95=${p95Ms}ms · Max=${slowest.latencyMs}ms`,
    });
  }

  const wastedStepIdSet = new Set<string>();
  for (const cycle of loopCycles) {
    cycle.wastedStepIds.forEach((id) => wastedStepIdSet.add(id));
  }
  for (const s of steps) {
    if (s.status === 'retry' || s.status === 'error') {
      wastedStepIdSet.add(s.id);
    }
  }

  const promptTokens = steps.reduce((sum, s) => sum + s.tokens.prompt, 0);
  const completionTokens = steps.reduce((sum, s) => sum + s.tokens.completion, 0);
  const totalTokens = steps.reduce((sum, s) => sum + s.tokens.total, 0);
  const totalCostUsd = steps.reduce((sum, s) => sum + s.costUsd, 0);

  let wastedRetryTokens = 0;
  let wastedCostUsd = 0;
  for (const s of steps) {
    if (wastedStepIdSet.has(s.id)) {
      wastedRetryTokens += s.tokens.total;
      wastedCostUsd += s.costUsd;
    }
  }

  const wastedRatio = totalTokens > 0 ? wastedRetryTokens / totalTokens : 0;

  if (wastedRatio >= 0.25 || wastedRetryTokens >= 1500) {
    findings.push({
      id: 'finding-token-waste',
      ruleId: 'TOKEN-001',
      category: 'token_waste',
      severity: wastedRatio >= 0.45 ? 'high' : 'medium',
      title: `Excessive Wasted Retry Tokens (${Math.round(wastedRatio * 100)}% of run)`,
      description: `${wastedRetryTokens.toLocaleString()} tokens ($${wastedCostUsd.toFixed(4)}) were consumed by repeated loop iterations, retries, or failed steps.`,
      recommendation:
        'Trim stale tool outputs from retry context, add loop guards, and fail fast with structured error summaries.',
      stepIds: Array.from(wastedStepIdSet),
      evidence: `${wastedRetryTokens.toLocaleString()} / ${totalTokens.toLocaleString()} tokens wasted`,
    });
  }

  return {
    latency: {
      totalMs,
      wallClockMs,
      avgMs,
      p50Ms,
      p95Ms,
      slowestStepId: slowest.id,
      slowestStepName: slowest.name,
      slowestStepMs: slowest.latencyMs,
      bottleneckStepIds: bottleneckSteps.map((s) => s.id),
    },
    tokens: {
      promptTokens,
      completionTokens,
      totalTokens,
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
      wastedRetryTokens,
      wastedCostUsd: Number(wastedCostUsd.toFixed(6)),
      wastedRatio,
    },
    findings,
  };
}

const SEVERITY_PENALTIES: Record<AuditSeverity, number> = {
  critical: 28,
  high: 16,
  medium: 9,
  low: 4,
};

export function computeHealthScore(
  findings: AuditFinding[],
  wastedRatio: number,
  errorRatio: number,
): number {
  let score = 100;
  for (const finding of findings) {
    score -= SEVERITY_PENALTIES[finding.severity];
  }
  score -= Math.min(12, Math.round(wastedRatio * 20));
  score -= Math.min(8, Math.round(errorRatio * 20));
  return Math.max(0, Math.min(100, Math.round(score)));
}

function getHealthGrade(score: number): HealthGrade {
  if (score >= 80) return 'Healthy';
  if (score >= 50) return 'Degraded';
  return 'Critical';
}

const SEVERITY_ORDER: Record<AuditSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function auditTrace(trace: AgentTrace): AuditReport {
  const loopResult = detectLoops(trace.steps);
  const injectionFindings = detectPromptInjections(trace.steps);
  const secretFindings = detectSecretLeaks(trace.steps);
  const perfResult = profilePerformance(trace.steps, loopResult.loopCycles);

  const findings = [
    ...injectionFindings,
    ...secretFindings,
    ...loopResult.findings,
    ...perfResult.findings,
  ].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const countsBySeverity: Record<AuditSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  const countsByCategory: Record<AuditCategory, number> = {
    loop: 0,
    prompt_injection: 0,
    secret_leak: 0,
    bottleneck: 0,
    token_waste: 0,
  };

  for (const f of findings) {
    countsBySeverity[f.severity]++;
    countsByCategory[f.category]++;
  }

  const errorCount = trace.steps.filter((s) => s.status === 'error').length;
  const errorRatio = trace.steps.length > 0 ? errorCount / trace.steps.length : 0;
  const healthScore = computeHealthScore(findings, perfResult.tokens.wastedRatio, errorRatio);

  return {
    traceId: trace.id,
    generatedAt: new Date().toISOString(),
    healthScore,
    healthGrade: getHealthGrade(healthScore),
    findings,
    countsBySeverity,
    countsByCategory,
    latency: perfResult.latency,
    tokens: perfResult.tokens,
    loopCycles: loopResult.loopCycles,
  };
}
