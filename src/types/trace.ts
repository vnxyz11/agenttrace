export type StepType =
  | 'thought'
  | 'tool_call'
  | 'tool_result'
  | 'subagent'
  | 'output'
  | 'error';

export type StepStatus = 'success' | 'warning' | 'error' | 'retry';

export interface TokenUsage {
  prompt: number;
  completion: number;
  total: number;
}

export interface TraceStep {
  id: string;
  index: number;
  parentId: string | null;
  parentIds?: string[];
  type: StepType;
  name: string;
  agentId?: string;
  model?: string;
  status: StepStatus;
  timestamp: string;
  startMs: number;
  latencyMs: number;
  tokens: TokenUsage;
  costUsd: number;
  input: unknown;
  output: unknown;
  metadata?: Record<string, unknown>;
}

export interface AgentTrace {
  id: string;
  name: string;
  description: string;
  agentName: string;
  model: string;
  createdAt: string;
  environment?: string;
  tags?: string[];
  isPreset?: boolean;
  isFork?: boolean;
  parentTraceId?: string;
  forkPointStepId?: string;
  steps: TraceStep[];
}

export type AuditSeverity = 'critical' | 'high' | 'medium' | 'low';

export type AuditCategory =
  | 'loop'
  | 'prompt_injection'
  | 'secret_leak'
  | 'bottleneck'
  | 'token_waste';

export type HealthGrade = 'Healthy' | 'Degraded' | 'Critical';

export interface AuditFinding {
  id: string;
  ruleId: string;
  category: AuditCategory;
  severity: AuditSeverity;
  title: string;
  description: string;
  recommendation: string;
  stepIds: string[];
  evidence?: string;
  metadata?: Record<string, unknown>;
}

export interface LoopCycle {
  id: string;
  pattern: string[];
  signature: string;
  period: number;
  iterations: number;
  stepIds: string[];
  wastedStepIds: string[];
  similarity: number;
}

export interface LatencyProfile {
  totalMs: number;
  wallClockMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  slowestStepId: string | null;
  slowestStepName: string | null;
  slowestStepMs: number;
  bottleneckStepIds: string[];
}

export interface TokenProfile {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  wastedRetryTokens: number;
  wastedCostUsd: number;
  wastedRatio: number;
}

export interface AuditReport {
  traceId: string;
  generatedAt: string;
  healthScore: number;
  healthGrade: HealthGrade;
  findings: AuditFinding[];
  countsBySeverity: Record<AuditSeverity, number>;
  countsByCategory: Record<AuditCategory, number>;
  latency: LatencyProfile;
  tokens: TokenProfile;
  loopCycles: LoopCycle[];
}

export interface ValidationError {
  path: string;
  message: string;
  line?: number;
}

export interface ParseResult {
  ok: boolean;
  trace?: AgentTrace;
  errors: ValidationError[];
  format?: 'json-trace' | 'json-steps' | 'jsonl';
}

export type StepDiffStatus = 'unchanged' | 'modified' | 'diverged' | 'added' | 'removed';

export interface FieldChange {
  field: 'input' | 'output' | 'status' | 'name' | 'latencyMs' | 'tokens';
  before: unknown;
  after: unknown;
}

export interface StepDiff {
  stepId: string;
  index: number;
  name: string;
  type: StepType;
  status: StepDiffStatus;
  changes: FieldChange[];
  originalStep?: TraceStep;
  forkedStep?: TraceStep;
}

export interface TraceDiffResult {
  forkPointStepId: string;
  originalTraceId: string;
  forkedTraceId: string;
  steps: StepDiff[];
  healthScoreBefore: number;
  healthScoreAfter: number;
  healthScoreDelta: number;
  findingsBeforeCount: number;
  findingsAfterCount: number;
  findingsResolved: AuditFinding[];
  findingsIntroduced: AuditFinding[];
  tokenDelta: number;
  latencyDeltaMs: number;
  costDeltaUsd: number;
}

export interface ByokConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  temperature: number;
}
