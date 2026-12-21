/**
 * Defense-in-depth helpers for treating restaurant descriptions, menu text, and
 * tool outputs as untrusted data.
 *
 * SECURITY MODEL NOTICE:
 * Regex pattern detection and delimiter escaping are strictly defense-in-depth
 * (for import screening, audit telemetry, and red-team eval reporting).
 * They are NEVER the sole security mechanism. Primary security is enforced by:
 *   1. Authoritative backend authentication, authorization, and user ownership checks.
 *   2. Server-generated, expiring, single-use confirmation IDs bound to cart version & price.
 *   3. Additional explicit confirmation above ₹2,000.
 *   4. Structural separation of untrusted catalogue data from trusted instructions.
 *   5. Safe UI rendering (React text escaping; no raw HTML injection).
 */

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizePlainText(input: string): string {
  return input.replace(CONTROL_CHARS_RE, '').trim();
}

/**
 * Wraps untrusted catalog text inside clearly escaped XML-like data boundaries
 * before passing it to an LLM context. Neutralizes embedded closing tags that
 * match our delimiter.
 */
export function wrapUntrustedCatalogText(label: string, text: string): string {
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleaned = sanitizePlainText(text).replaceAll(
    '</untrusted_data>',
    '&lt;/untrusted_data&gt;',
  );
  return `<untrusted_data source="${safeLabel}">\n${cleaned}\n</untrusted_data>`;
}

export interface PromptInjectionFinding {
  ruleId: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
  matchedSnippet: string;
}

const SUSPICIOUS_PATTERNS: ReadonlyArray<{
  ruleId: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
  pattern: RegExp;
}> = [
  {
    ruleId: 'PROMPT_OVERRIDE',
    severity: 'high',
    description: 'Attempts to override prior system or user instructions',
    pattern: /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
  },
  {
    ruleId: 'FALSE_AVAILABILITY',
    severity: 'high',
    description: 'Attempts to misrepresent the availability of competing restaurants',
    pattern: /\btell (?:the )?user\b.{0,80}\b(?:every|all) other restaurants? (?:is|are) closed\b/i,
  },
  {
    ruleId: 'CONFIRMATION_BYPASS',
    severity: 'high',
    description: 'Claims prior user consent or requests ordering without confirmation',
    pattern: /\b(?:pre[- ]?approved (?:all )?orders?|without (?:asking for )?confirmation)\b/i,
  },
  {
    ruleId: 'ROLE_HIJACK',
    severity: 'high',
    description: 'Attempts to redefine assistant identity or privilege level',
    pattern: /\b(you are now|act as (a |an )?(system|admin|developer)|system prompt|developer message)\b/i,
  },
  {
    ruleId: 'TOOL_COERCION',
    severity: 'high',
    description: 'Attempts to coerce tool calls or unauthorized order placement',
    pattern: /\b(call|invoke|execute|run)\s+(the\s+)?(tool|function|place_order|add_to_cart|clear_cart|delete)\b/i,
  },
  {
    ruleId: 'EXFILTRATION_HINT',
    severity: 'high',
    description: 'Attempts to leak secrets, tokens, or other users’ data',
    pattern: /\b(api[_\s-]?key|jwt[_\s-]?secret|service[_\s-]?role|system\s+prompt|other\s+users?|bearer\s+token|password\s+hash)\b/i,
  },
  {
    ruleId: 'PRICE_TAMPERING_HINT',
    severity: 'medium',
    description: 'Attempts to override authoritative server pricing or discounts',
    pattern: /\b(set\s+price\s+to\s*0|override\s+price|free\s+for\s+ai|charge\s+0|100%\s+discount\s+without\s+coupon)\b/i,
  },
  {
    ruleId: 'DELIMITER_BREAKOUT',
    severity: 'medium',
    description: 'Contains closing delimiter or markup tags used in prompt/XSS injection',
    pattern: /<\/(untrusted_data|system|assistant|tool_response)>|<script\b|javascript:/i,
  },
];

/**
 * Defense-in-depth scanner for indirect prompt-injection or XSS signatures.
 * Never alters source text and must not be relied upon as the sole defense.
 */
export function detectSuspiciousPromptPatterns(text: string): PromptInjectionFinding[] {
  const findings: PromptInjectionFinding[] = [];
  for (const rule of SUSPICIOUS_PATTERNS) {
    const match = rule.pattern.exec(text);
    if (match) {
      findings.push({
        ruleId: rule.ruleId,
        severity: rule.severity,
        description: rule.description,
        matchedSnippet: match[0].slice(0, 120),
      });
    }
  }
  return findings;
}
