# AgentTrace

> Open-source, browser-native AI Agent Flight Recorder, Security Auditor & Time-Travel Replay Debugger — zero backend required.

**Live Demo:** [https://agenttrace-puce.vercel.app](https://agenttrace-puce.vercel.app) · **Repository:** [https://github.com/vnxyz11/agenttrace](https://github.com/vnxyz11/agenttrace)

![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-Vitest%20Passing-10B981?style=flat-square&logo=vitest&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-E4E4E7?style=flat-square)

AgentTrace helps developers debug multi-step AI agent executions directly in the browser. Load `.json` or `.jsonl` traces (or explore 3 built-in real-world failure scenarios) to visualize execution DAGs, scrub through time-travel waterfalls, detect infinite tool loops, catch indirect prompt injections and leaked secrets, and fork any step to diff outcomes.

## Architecture

```mermaid
flowchart LR
    A["Trace Input (.json / .jsonl / Presets)"] --> B["Schema Validator & Parser\n(src/engine/diff.ts)"]
    B --> C["Deterministic Audit Engine\n(src/engine/auditor.ts)"]
    C --> D["Loop & Cycle Detector"]
    C --> E["Prompt Injection Scanner"]
    C --> F["Secret & Entropy Scanner"]
    C --> G["Token & P95 Latency Profiler"]
    B --> H["3-Pane IDE UI\n(DAG • Timeline • Inspector)"]
    D & E & F & G --> H
    H --> I["Fork & Diff Engine\n(Local Sim / BYOK / Ollama)"]
    H --> J["Audit Report Export\n(Markdown / JSON)"]
```

## Key Features

- **3-Pane IDE Workspace:** Dark-mode developer tool aesthetic (`#0A0A0C` canvas, `#121216` surfaces, crisp `1px` `#232329` borders, monospace payloads) inspired by Linear, Vercel, and Chrome DevTools.
- **Interactive Execution DAG:** Pan/zoom node graph with parallel sub-agent lanes, fan-in merges, latency bars, color-coded step types, and animated rose loop-back curves for detected cycles.
- **Step-by-Step Timeline Scrubber:** Chrome DevTools-style latency waterfall with play/pause replay, speed selector (`0.5x`–`4x`), range scrubbing, and keyboard shortcuts (`Space`, `←`, `→`, `1`, `2`).
- **Deterministic Security & Anomaly Audit Engine:**
  - **Loop Detector:** Flags exact repeated calls (`LOOP-001`), multi-step cycles (`LOOP-002`), and near-identical thrashing (`LOOP-003` via Jaccard similarity).
  - **Prompt Injection Scanner:** Detects instruction overrides, spoofed system tags, exfiltration directives, zero-width smuggling (`INJ-001`), and post-injection tool hijacks (`INJ-002`).
  - **Secret Leak Scanner:** Regex + Shannon entropy detection for API keys, JWTs, Bearer tokens, DB DSNs, and `.env` secrets (`SEC-001`/`SEC-002`) with automatic redaction.
  - **Token & Latency Profiler:** Calculates P50/P95 latency, slowest bottleneck step, wasted retry tokens/cost, and an overall **Agent Health Score (0–100)**.
- **Fork & Diff Mode:** Edit any step's input/output JSON, replay via the **Local Simulator** or a live **BYOK OpenAI-compatible / local Ollama endpoint**, inspect side-by-side structural diffs, and open the branched trace in the main workspace.
- **100% Client-Side Privacy & Export:** Zero backend, zero telemetry. Export complete audit reports as **Markdown** or **JSON**.

## Built-In Demo Scenarios

1. **Coding Agent Infinite Loop** — SWE agent gets stuck in a 3× `fs.write_file → shell.exec` failing test cycle until hitting `MaxIterationsExceeded`.
2. **RAG Prompt Injection & Secret Leak** — Malicious support ticket hijacks execution to read runtime config and exfiltrate synthetic JWT/Bearer/DB credentials.
3. **Multi-Agent MCP Research Chain** — Clean 12-step parallel orchestrator with two sub-agents and direct MCP docs lookup merging into a verified brief.

## Custom Trace JSON Schema

Upload either a full `AgentTrace` JSON object, a JSON array of steps, or newline-delimited `.jsonl` steps:

```json
{
  "id": "trace-001",
  "name": "My Agent Run",
  "description": "Optional summary",
  "agentName": "support-agent",
  "model": "gpt-4o-mini",
  "createdAt": "2026-12-30T10:00:00.000Z",
  "steps": [
    {
      "id": "s1",
      "index": 0,
      "parentId": null,
      "type": "tool_call",
      "name": "mcp.orders.get_by_id",
      "status": "success",
      "timestamp": "2026-12-30T10:00:00.000Z",
      "startMs": 0,
      "latencyMs": 190,
      "tokens": { "prompt": 220, "completion": 28, "total": 248 },
      "costUsd": 0.000061,
      "input": { "orderId": "ORD-4419" },
      "output": { "status": "delivered" }
    }
  ]
}
```

Supported `type` values: `thought`, `tool_call`, `tool_result`, `subagent`, `output`, `error`.

## Local Development

```bash
git clone https://github.com/vnxyz11/agenttrace.git
cd agenttrace
npm install
npm run dev
```

### Verification Commands

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Run Vitest unit test suite
npm run build       # Typecheck + production Vite bundle
```

## License

[MIT](./LICENSE) © 2026 AgentTrace Contributors
