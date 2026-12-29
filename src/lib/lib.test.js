import { describe, expect, it } from 'vitest';
import { errorMessage } from './api.js';
import { cardHistory, customTxn, SCENARIOS, utcMidnight } from './fraud.js';
import { describeOutcome, parseAttempts, parsePiiHeader } from './gateway.js';

describe('gateway headers', () => {
  it('parses the attempt chain, including model names with slashes', () => {
    const a = parseAttempts('groq:openai/gpt-oss-120b=error_429, groq:openai/gpt-oss-20b=error_429, mock:echo-1=ok');
    expect(a.map((x) => [x.provider, x.model, x.ok])).toEqual([
      ['groq', 'openai/gpt-oss-120b', false], ['groq', 'openai/gpt-oss-20b', false], ['mock', 'echo-1', true]]);
  });
  it('handles a missing header', () => expect(parseAttempts(null)).toEqual([]));
  it('describes outcomes in words', () => {
    expect(describeOutcome('error_429')).toBe('rate limited (429)');
    expect(describeOutcome('error_502')).toBe('failed (HTTP 502)');
    expect(describeOutcome('error_ResourceAccessException')).toBe('failed (ResourceAccessException)');
  });
  it('reads the Java map in the PII header', () => {
    expect(parsePiiHeader('{CARD=1, EMAIL=2}')).toEqual({ CARD: 1, EMAIL: 2 });
    expect(parsePiiHeader('{}')).toEqual({});
  });
});

describe('error messages', () => {
  it('reads FastAPI, OpenAI-style and Spring bodies', () => {
    expect(errorMessage(404, { detail: 'story 9 not found' })).toBe('story 9 not found');
    expect(errorMessage(422, { detail: [{ loc: ['body', 'title'], msg: 'too short' }] })).toBe('title: too short');
    expect(errorMessage(429, { error: { message: 'rate limit of 10', type: 'rate_limit_error' } })).toBe('rate limit of 10');
    expect(errorMessage(400, { error: 'amount must be > 0' })).toBe('amount must be > 0');
    expect(errorMessage(500, null)).toBe('Request failed with HTTP 500.');
  });
});

describe('fraud scenarios', () => {
  const base = utcMidnight(Date.UTC(2026, 11, 29, 15, 30));
  it('anchors to UTC midnight', () => expect(base).toBe(Date.UTC(2026, 11, 29)));
  it('history is in time order and before the scenario', () => {
    const h = cardHistory('c', base);
    expect(h).toHaveLength(18);
    expect(h.every((t, i) => i === 0 || t.ts > h[i - 1].ts)).toBe(true);
    for (const sc of SCENARIOS) {
      const txns = sc.build('c', base);
      expect(txns[0].ts).toBeGreaterThan(h[h.length - 1].ts);
      expect(txns.every((t, i) => i === 0 || t.ts > txns[i - 1].ts)).toBe(true);
    }
  });
  it('a custom transaction is never earlier than the last one', () => {
    const t = customTxn('c', { amount: '500', mcc: '5411', country: 'IN', channel: 'POS', newDevice: false, hourUtc: 1 }, base, base + 20 * 3600000);
    expect(t.ts).toBe(base + 20 * 3600000 + 60000);
    expect(t.amount).toBe(500);
  });
  it('transaction ids are unique', () => {
    const ids = [...cardHistory('c', base), ...SCENARIOS.flatMap((s) => s.build('c', base))].map((t) => t.txn_id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
