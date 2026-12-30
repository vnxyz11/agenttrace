import type { AgentTrace, AuditReport } from '../types/trace.ts';

export function generateMarkdownReport(trace: AgentTrace, report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`# AgentTrace Audit Report — ${trace.name}`);
  lines.push('');
  lines.push(`- **Trace ID:** \`${trace.id}\``);
  lines.push(`- **Agent:** \`${trace.agentName}\` (\`${trace.model}\`)`);
  lines.push(`- **Generated:** ${report.generatedAt}`);
  lines.push(`- **Health Score:** **${report.healthScore} / 100** (${report.healthGrade})`);
  lines.push('');
  lines.push('## Summary Metrics');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Total Steps | ${trace.steps.length} |`);
  lines.push(`| Total Tokens | ${report.tokens.totalTokens.toLocaleString()} (prompt ${report.tokens.promptTokens.toLocaleString()} / completion ${report.tokens.completionTokens.toLocaleString()}) |`);
  lines.push(`| Estimated Cost | $${report.tokens.totalCostUsd.toFixed(5)} |`);
  lines.push(`| Wasted Retry Tokens | ${report.tokens.wastedRetryTokens.toLocaleString()} (${Math.round(report.tokens.wastedRatio * 100)}%) |`);
  lines.push(`| P50 / P95 Latency | ${report.latency.p50Ms}ms / ${report.latency.p95Ms}ms |`);
  lines.push(`| Wall-Clock Duration | ${report.latency.wallClockMs}ms |`);
  lines.push(`| Loop Cycles Detected | ${report.loopCycles.length} |`);
  lines.push('');

  lines.push(`## Security & Anomaly Findings (${report.findings.length})`);
  lines.push('');
  if (report.findings.length === 0) {
    lines.push('No security, loop, latency, or token waste anomalies detected.');
  } else {
    for (const f of report.findings) {
      lines.push(`### [${f.severity.toUpperCase()}] ${f.ruleId}: ${f.title}`);
      lines.push('');
      lines.push(`- **Category:** \`${f.category}\``);
      lines.push(`- **Affected Steps:** ${f.stepIds.map((id) => `\`${id}\``).join(', ')}`);
      lines.push(`- **Description:** ${f.description}`);
      if (f.evidence) {
        lines.push(`- **Evidence (redacted):** \`${f.evidence.replace(/`/g, "'")}\``);
      }
      lines.push(`- **Recommendation:** ${f.recommendation}`);
      lines.push('');
    }
  }

  lines.push('## Execution Steps');
  lines.push('');
  lines.push('| # | ID | Type | Name | Status | Latency | Tokens | Cost |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const s of trace.steps) {
    lines.push(
      `| ${s.index + 1} | \`${s.id}\` | \`${s.type}\` | \`${s.name}\` | ${s.status} | ${s.latencyMs}ms | ${s.tokens.total} | $${s.costUsd.toFixed(5)} |`,
    );
  }
  lines.push('');
  lines.push('---');
  lines.push('*Generated client-side by AgentTrace — zero data left the browser.*');
  return lines.join('\n');
}

export function generateJsonReport(trace: AgentTrace, report: AuditReport): string {
  return JSON.stringify(
    {
      schema: 'agenttrace.audit-report.v1',
      trace: {
        id: trace.id,
        name: trace.name,
        agentName: trace.agentName,
        model: trace.model,
        createdAt: trace.createdAt,
        stepCount: trace.steps.length,
      },
      report,
    },
    null,
    2,
  );
}

export function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
