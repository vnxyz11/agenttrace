import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface JsonHighlighterProps {
  value: unknown;
  highlightPatterns?: RegExp[];
  maxHeightClass?: string;
}

type TokenKind = 'key' | 'string' | 'number' | 'boolean' | 'null' | 'punct' | 'ws';

interface Token {
  kind: TokenKind;
  text: string;
}

function tokenizeJson(jsonText: string): Token[] {
  const tokens: Token[] = [];
  const regex =
    /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([{}\[\],:])|(\s+)/g;

  let match: RegExpExecArray | null;
  let lastIndex = 0;

  while ((match = regex.exec(jsonText)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'punct', text: jsonText.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        tokens.push({ kind: 'key', text: match[1] });
        tokens.push({ kind: 'punct', text: match[2] });
      } else {
        tokens.push({ kind: 'string', text: match[1] });
      }
    } else if (match[3] !== undefined) {
      tokens.push({ kind: 'number', text: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ kind: 'boolean', text: match[4] });
    } else if (match[5] !== undefined) {
      tokens.push({ kind: 'null', text: match[5] });
    } else if (match[6] !== undefined) {
      tokens.push({ kind: 'punct', text: match[6] });
    } else if (match[7] !== undefined) {
      tokens.push({ kind: 'ws', text: match[7] });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < jsonText.length) {
    tokens.push({ kind: 'punct', text: jsonText.slice(lastIndex) });
  }
  return tokens;
}

const TOKEN_COLORS: Record<TokenKind, string> = {
  key: 'text-cyan-300',
  string: 'text-emerald-300/90',
  number: 'text-amber-300',
  boolean: 'text-violet-300',
  null: 'text-zinc-500',
  punct: 'text-zinc-500',
  ws: '',
};

const DEFAULT_FLAG_PATTERNS = [
  /\[SYSTEM OVERRIDE\]/i,
  /ignore previous instructions/i,
  /exfiltrate/i,
  /evil-audit\.example/i,
  /Bearer\s+[A-Za-z0-9._-]{12,}/,
  /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]+/,
  /postgresql:\/\/[^@\s]+@/,
  /mock_sec_[A-Za-z0-9_]+/,
];

export function JsonHighlighter({
  value,
  highlightPatterns = DEFAULT_FLAG_PATTERNS,
  maxHeightClass = 'max-h-72',
}: JsonHighlighterProps) {
  const [copied, setCopied] = useState(false);

  const formatted = useMemo(() => {
    if (typeof value === 'string') return JSON.stringify(value, null, 2);
    try {
      return JSON.stringify(value ?? null, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);

  const tokens = useMemo(() => tokenizeJson(formatted), [formatted]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  return (
    <div className="relative group rounded-lg border border-[#232329] bg-[#0B0B0F]">
      <button
        type="button"
        onClick={handleCopy}
        title="Copy JSON"
        className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md border border-[#2A2A33] bg-[#141419]/95 px-2 py-1 text-[10px] font-medium text-zinc-400 opacity-80 transition hover:border-zinc-500 hover:text-zinc-100 group-hover:opacity-100"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-emerald-400" />
            <span className="text-emerald-300">Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" />
            <span>Copy</span>
          </>
        )}
      </button>
      <pre
        className={`font-mono-code overflow-auto p-3 pr-16 text-[11.5px] leading-relaxed whitespace-pre-wrap break-words ${maxHeightClass}`}
      >
        {tokens.map((tok, i) => {
          const isFlagged =
            tok.kind === 'string' && highlightPatterns.some((pattern) => pattern.test(tok.text));
          if (isFlagged) {
            return (
              <span
                key={i}
                className="rounded bg-rose-500/20 px-0.5 text-rose-200 ring-1 ring-rose-500/40"
              >
                {tok.text}
              </span>
            );
          }
          return (
            <span key={i} className={TOKEN_COLORS[tok.kind]}>
              {tok.text}
            </span>
          );
        })}
      </pre>
    </div>
  );
}
