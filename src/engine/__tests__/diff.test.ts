import { describe, expect, it } from 'vitest';
import {
  computeTraceDiff,
  createSampleTemplateJson,
  simulateForkedTrace,
  validateAndParseTrace,
} from '../diff.ts';
import { PRESET_TRACES } from '../../data/presets.ts';

describe('diff — schema validator & parser', () => {
  it('parses a valid JSON AgentTrace template', () => {
    const res = validateAndParseTrace(createSampleTemplateJson());
    expect(res.ok).toBe(true);
    expect(res.format).toBe('json-trace');
    expect(res.trace?.steps).toHaveLength(3);
  });

  it('parses a valid JSONL trace with metadata header', () => {
    const jsonl = [
      JSON.stringify({ _type: 'trace_meta', id: 'j1', name: 'JSONL Run', model: 'gpt-4o-mini' }),
      JSON.stringify({
        id: 'step-a',
        type: 'thought',
        name: 'plan',
        latencyMs: 120,
        tokens: { prompt: 40, completion: 20, total: 60 },
      }),
      JSON.stringify({
        id: 'step-b',
        type: 'output',
        name: 'answer',
        latencyMs: 240,
        tokens: { prompt: 50, completion: 30, total: 80 },
      }),
    ].join('\n');

    const res = validateAndParseTrace(jsonl);
    expect(res.ok).toBe(true);
    expect(res.format).toBe('jsonl');
    expect(res.trace?.name).toBe('JSONL Run');
    expect(res.trace?.steps).toHaveLength(2);
    expect(res.trace?.steps[1].parentId).toBe('step-a');
  });

  it('reports line-aware errors for invalid JSONL and missing fields', () => {
    const badJsonl = [
      JSON.stringify({ id: 'ok', type: 'thought', name: 'plan', latencyMs: 50 }),
      '{bad json',
      JSON.stringify({ type: 'invalid_type', name: '', latencyMs: -5 }),
    ].join('\n');

    const res = validateAndParseTrace(badJsonl);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.line === 2)).toBe(true);
    expect(res.errors.some((e) => e.line === 3 && e.path.includes('id'))).toBe(true);
    expect(res.errors.some((e) => e.line === 3 && e.path.includes('type'))).toBe(true);
    expect(res.errors.some((e) => e.line === 3 && e.path.includes('latencyMs'))).toBe(true);
  });

  it('rejects empty trace or empty steps array', () => {
    expect(validateAndParseTrace('   ').ok).toBe(false);
    const emptySteps = validateAndParseTrace(JSON.stringify({ id: 'x', name: 'Empty', steps: [] }));
    expect(emptySteps.ok).toBe(false);
    expect(emptySteps.errors[0].path).toBe('steps');
  });
});

describe('diff — simulateForkedTrace & computeTraceDiff', () => {
  it('remediates prompt injection scenario and improves health score', () => {
    const original = PRESET_TRACES[1]; // RAG Injection
    const injectedStep = original.steps[2];
    const cleanOutput = {
      rows: [
        { id: 'TKT-9041', title: 'SSO callback timeout on Safari', body: '504 on SAML callback.' },
        { id: 'TKT-9042', title: 'Billing invoice PDF misaligned', body: 'Header overlaps lines.' },
      ],
    };

    const forked = simulateForkedTrace(original, injectedStep.id, injectedStep.input, cleanOutput);
    const diff = computeTraceDiff(original, forked, injectedStep.id);

    expect(forked.isFork).toBe(true);
    expect(diff.healthScoreAfter).toBeGreaterThan(diff.healthScoreBefore);
    expect(diff.healthScoreAfter).toBeGreaterThanOrEqual(80);
    expect(diff.findingsResolved.length).toBeGreaterThan(0);
    expect(diff.tokenDelta).toBeLessThan(0);
    expect(diff.steps.some((s) => s.status === 'modified' && s.stepId === injectedStep.id)).toBe(true);
    expect(diff.steps.some((s) => s.status === 'removed')).toBe(true);
    expect(diff.steps.some((s) => s.status === 'added')).toBe(true);
  });

  it('breaks infinite loop scenario when test output is patched to pass', () => {
    const original = PRESET_TRACES[0]; // Coding Loop
    const testStep = original.steps[4];
    const forked = simulateForkedTrace(original, testStep.id, testStep.input, {
      exitCode: 0,
      stdout: 'PASS verify.test.ts (12/12 passing)',
    });
    const diff = computeTraceDiff(original, forked, testStep.id);

    expect(diff.healthScoreAfter).toBeGreaterThan(diff.healthScoreBefore);
    expect(diff.tokenDelta).toBeLessThan(0);
    expect(diff.findingsResolved.some((f) => f.category === 'loop')).toBe(true);
  });
});
