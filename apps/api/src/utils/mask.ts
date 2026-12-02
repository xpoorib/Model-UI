/**
 * Masking helpers for secrets in logs, API responses and audit metadata.
 * Sensitive values never appear in plaintext anywhere outside the crypto module.
 */

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (k.length <= 8) return '••••';
  const prefix = k.slice(0, 3);
  const suffix = k.slice(-4);
  return `${prefix}…${suffix}`;
}

const AUTH_HEADER_RE = /(?:(?:authorization|api-key|x-api-key|x-goog-api-key|anthropic-api-key)\s*[=:]\s*)(?:bearer\s+)?([A-Za-z0-9\-_.~+/=]+)/gi;
const SK_RE = /\b(sk|rk|pk)-[A-Za-z0-9\-_]{16,}\b/g;
const BEARER_RE = /bearer\s+[A-Za-z0-9\-_.~+/=]{8,}/gi;

/** Redact obvious secrets from a free-form string (e.g. an error message). */
export function maskSecrets(input: string): string {
  return input
    .replace(AUTH_HEADER_RE, (_m, g: string) => `authorization=••••${g.slice(-4)}`)
    .replace(BEARER_RE, 'bearer ••••')
    .replace(SK_RE, (m) => `${m.slice(0, 3)}…${m.slice(-4)}`);
}

export function maskObject<T extends Record<string, unknown>>(obj: T, keys: string[]): T {
  const out: Record<string, unknown> = { ...obj };
  for (const k of keys) {
    if (k in out && typeof out[k] === 'string') {
      out[k] = maskApiKey(out[k] as string);
    }
  }
  return out as T;
}

export function redactIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  if (ip.includes(':')) {
    // IPv6 → keep first 4 groups
    return `${ip.split(':').slice(0, 4).join(':')}::`;
  }
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
  return ip;
}
