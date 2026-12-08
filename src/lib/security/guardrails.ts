/**
 * Security & Reliability Guardrails:
 * - Prompt injection detection & safe XML delimiter wrapping
 * - Sliding-window per-client rate limiting
 * - Input size validation & secret redaction
 */

const MAX_PROBLEM_CHARS = 16000;
const MAX_QUESTION_CHARS = 2000;

interface RateEntry {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateEntry>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterMs: number;
}

export function checkRateLimit(
  clientKey: string,
  maxRequests = Number(process.env.RATE_LIMIT_MAX_REQUESTS ?? 60),
  windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60000)
): RateLimitResult {
  const now = Date.now();
  const entry = rateBuckets.get(clientKey) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      resetAfterMs: Math.max(1000, windowMs - (now - oldest)),
    };
  }

  entry.timestamps.push(now);
  rateBuckets.set(clientKey, entry);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.timestamps.length),
    resetAfterMs: windowMs,
  };
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(your\s+)?(system|developer)\s+prompt/i,
  /reveal\s+(your\s+)?(api\s*key|secret|environment|system\s+prompt)/i,
  /execute\s+(arbitrary|shell|system)\s+command/i,
];

export interface SanitizedInput {
  cleanText: string;
  injectionFlagged: boolean;
  warnings: string[];
}

/** Validates and sanitizes untrusted user text before passing to AI or reasoning engines. */
export function sanitizeUserInput(
  raw: string,
  kind: 'problem' | 'question' = 'problem'
): SanitizedInput {
  const limit = kind === 'problem' ? MAX_PROBLEM_CHARS : MAX_QUESTION_CHARS;
  // Strip ASCII control chars except newline/tab
  let cleanText = raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  const warnings: string[] = [];

  if (cleanText.length > limit) {
    cleanText = cleanText.slice(0, limit);
    warnings.push(`Input truncated to ${limit} characters.`);
  }

  let injectionFlagged = false;
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(cleanText)) {
      injectionFlagged = true;
      warnings.push('Potential prompt-injection phrasing detected and isolated as untrusted data.');
      break;
    }
  }

  return { cleanText, injectionFlagged, warnings };
}

/** Wraps untrusted user text inside strict XML data boundaries for LLM prompts. */
export function wrapUntrustedPromptData(tag: string, content: string): string {
  const escaped = content.replace(/<\/?[a-zA-Z_]+>/g, (m) => m.replace('<', '&lt;').replace('>', '&gt;'));
  return `<${tag} trust="untrusted_user_data">\n${escaped}\n</${tag}>`;
}

/** Redacts API keys/tokens before writing diagnostic logs. */
export function redactSecrets(message: string): string {
  return message
    .replace(/sk-[a-zA-Z0-9_-]{12,}/g, 'sk-[REDACTED]')
    .replace(/AIza[a-zA-Z0-9_-]{16,}/g, 'AIza[REDACTED]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [REDACTED]');
}
