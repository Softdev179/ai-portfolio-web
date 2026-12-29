// Reads the gateway's X-Gateway-* response headers into something the UI can draw.

/** "groq:openai/gpt-oss-120b=error_429, mock:echo-1=ok" -> [{target, provider, model, outcome, ok}] */
export function parseAttempts(header) {
  if (!header) return [];
  return header.split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
    const eq = part.lastIndexOf('=');
    const target = eq > 0 ? part.slice(0, eq) : part;
    const outcome = eq > 0 ? part.slice(eq + 1) : '';
    const colon = target.indexOf(':');
    return {
      target,
      provider: colon > 0 ? target.slice(0, colon) : target,
      model: colon > 0 ? target.slice(colon + 1) : '',
      outcome,
      ok: outcome === 'ok' || outcome === 'cache_hit',
    };
  });
}

const OUTCOMES = {
  ok: 'answered',
  error_429: 'rate limited (429)',
  error_401: 'rejected the key (401)',
  error_403: 'refused (403)',
  error_408: 'timed out (408)',
  circuit_open: 'skipped: circuit open',
};

export function describeOutcome(outcome) {
  if (OUTCOMES[outcome]) return OUTCOMES[outcome];
  const m = /^error_(\d{3})$/.exec(outcome);
  if (m) return `failed (HTTP ${m[1]})`;
  if (outcome.startsWith('error_')) return `failed (${outcome.slice(6)})`;
  return outcome.replaceAll('_', ' ');
}

/** "{CARD=1, EMAIL=2}" (Java Map.toString) -> {CARD: 1, EMAIL: 2} */
export function parsePiiHeader(header) {
  const out = {};
  if (!header) return out;
  const body = header.trim().replace(/^\{|\}$/g, '');
  for (const part of body.split(',')) {
    const [k, v] = part.split('=').map((s) => s && s.trim());
    if (k && v && !Number.isNaN(Number(v))) out[k] = Number(v);
  }
  return out;
}

export function gatewayHeaders(headers) {
  const get = (name) => headers?.get?.(name) ?? null;
  const cost = get('X-Gateway-Cost-Usd');
  return {
    provider: get('X-Gateway-Provider'),
    upstreamModel: get('X-Gateway-Upstream-Model'),
    cache: get('X-Gateway-Cache'),
    costUsd: cost === null ? null : Number(cost),
    attempts: parseAttempts(get('X-Gateway-Attempts')),
    pii: parsePiiHeader(get('X-Gateway-Pii-Masked')),
    requestId: get('X-Request-Id'),
  };
}
