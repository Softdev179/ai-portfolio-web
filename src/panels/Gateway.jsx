import { useEffect, useState } from 'react';
import { call, GATEWAY_KEYS, SERVICES } from '../lib/api.js';
import { describeOutcome, gatewayHeaders } from '../lib/gateway.js';
import { Chip, ErrorNote, Json, Trace, useReady } from '../components.jsx';

const BASE = SERVICES.gateway.url;

const ROUTES = {
  default: 'Groq gpt-oss-120b, then Groq gpt-oss-20b, then the built-in mock',
  cheap: 'Groq gpt-oss-20b, then the mock',
  demo: 'The mock only (no LLM call, instant)',
};

const TEAMS = {
  'public-demo': 'Public demo team: all routes, 10 requests a minute',
  'restricted-demo': 'Restricted team: only "cheap" and "demo", tiny daily budget',
};

const PROMPTS = [
  'In two sentences, explain what a circuit breaker does in a microservice.',
  'My card 4111 1111 1111 1111 was charged twice, email me at priya.nair@example.com. Summarise my complaint in one line.',
];

export default function Gateway() {
  const ready = useReady('gateway');
  const [team, setTeam] = useState('public-demo');
  const [route, setRoute] = useState('default');
  const [prompt, setPrompt] = useState(PROMPTS[0]);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [usage, setUsage] = useState(null);
  const [status, setStatus] = useState(null);
  const [burst, setBurst] = useState(null);

  const auth = { Authorization: `Bearer ${GATEWAY_KEYS[team]}` };

  async function refresh() {
    const [u, s] = await Promise.all([call(BASE, '/v1/usage', { headers: auth }), call(BASE, '/v1/status', { headers: auth })]);
    setUsage(u.ok ? u.data : null);
    if (s.ok) setStatus(s.data);
  }

  useEffect(() => {
    if (ready) refresh();
  }, [ready, team]);

  async function send(e) {
    e?.preventDefault();
    setBusy(true);
    const body = { model: route, messages: [{ role: 'user', content: prompt }], temperature: 0, max_tokens: 300 };
    const started = performance.now();
    const r = await call(BASE, '/v1/chat/completions', { method: 'POST', headers: auth, body });
    setRes({ ...r, team, route, ms: Math.round(performance.now() - started), meta: gatewayHeaders(r.headers) });
    setBusy(false);
    refresh();
  }

  async function sendBurst() {
    setBurst({ busy: true });
    const body = { model: 'demo', messages: [{ role: 'user', content: 'ping' }], temperature: 0.7 };
    const all = await Promise.all(Array.from({ length: 12 }, () =>
      call(BASE, '/v1/chat/completions', { method: 'POST', headers: auth, body })));
    const counts = all.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
    setBurst({ counts });
    refresh();
  }

  const m = res?.meta;
  const errType = res?.data?.error?.type;
  const steps = !res ? [] : [
    { title: res.status === 401 ? 'Rejected the API key' : `Authenticated the ${res.team} team`, detail: 'Keys are stored as SHA-256 hashes and compared in constant time.', tone: res.status === 401 ? 'block' : 'neutral' },
    ...(res.status === 403 ? [{ title: `Refused: this team may not use "${res.route}"`, detail: res.error, tone: 'block' }] : []),
    ...(res.status === 429 && errType !== 'budget_exceeded' ? [{ title: 'Rate limited by the team\'s token bucket', detail: res.error, tone: 'block' }] : []),
    ...(errType === 'budget_exceeded' ? [{ title: 'Stopped by the team\'s daily budget', detail: res.error, tone: 'block' }] : []),
    ...(res.ok ? [
      ...(Object.keys(m.pii).length ? [{ title: 'Masked personal data before it left the gateway', detail: `Replaced ${Object.entries(m.pii).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')} with placeholders. The provider never saw them.`, tone: 'review' }] : []),
      {
        title: m.cache === 'HIT' ? 'Answered from the response cache' : `Tried the "${res.route}" route in order`,
        detail: m.attempts.length > 0 && (
          <ol className="attempts">
            {m.attempts.map((a, i) => (
              <li key={i} className={a.ok ? 'is-ok' : 'is-failed'}>
                <span className="attempt-target">{a.provider} <span className="muted">{a.model}</span></span>
                <span>{describeOutcome(a.outcome)}</span>
              </li>
            ))}
          </ol>
        ),
        tone: m.attempts.some((a) => !a.ok) ? 'review' : 'approve',
      },
      { title: `Served by ${m.provider}${m.upstreamModel ? ` (${m.upstreamModel})` : ''}`, detail: m.provider === 'mock' ? 'The mock echoes the prompt. It is the last step of every route here, so the demo keeps answering when the free LLM quota runs out.' : 'The response is returned in the OpenAI format whichever provider answered.' },
      { title: `Recorded cost $${m.costUsd?.toFixed(6)}`, detail: 'Tokens times the configured price per model, added to the team\'s daily ledger. Prices here are notional: the Groq free tier charges nothing.' },
    ] : []),
    ...(!res.ok && ![401, 403, 429].includes(res.status) ? [{ title: 'The request failed', detail: res.error, tone: 'block' }] : []),
  ];

  const budgetPct = usage ? Math.min(100, (usage.cost_usd / usage.daily_budget_usd) * 100) : 0;
  const answer = res?.ok ? res.data?.choices?.[0]?.message?.content : null;

  return (
    <div className="panel">
      <section className="try" aria-labelledby="gw-try">
        <h2 id="gw-try">Send a chat request through the gateway</h2>
        <p className="lede">
          Apps call one OpenAI-compatible endpoint with a team key and a route name. The gateway picks the provider, falls back when one fails,
          masks personal data, enforces rate limits and budgets, and records the cost.
        </p>
        <form onSubmit={send}>
          <div className="grid-2">
            <label>Team key
              <select value={team} onChange={(e) => setTeam(e.target.value)}>
                {Object.keys(TEAMS).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label>Route (the "model" field)
              <select value={route} onChange={(e) => setRoute(e.target.value)}>
                {Object.keys(ROUTES).map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          </div>
          <p className="muted small">{TEAMS[team]}. Route {route}: {ROUTES[route]}.</p>
          <label htmlFor="gw-p">Prompt</label>
          <textarea id="gw-p" rows={3} value={prompt} maxLength={2000} onChange={(e) => setPrompt(e.target.value)} />
          <div className="actions">
            <button type="submit" disabled={!ready || busy || !prompt.trim()}>{busy ? 'Sending' : 'Send request'}</button>
            <button type="button" className="secondary" onClick={() => setPrompt(PROMPTS[1])}>Use a prompt with personal data</button>
          </div>
        </form>

        <div className="burst">
          <p className="small-head">Rate limiting</p>
          <p className="muted">Send 12 requests at once to the mock route. The team's token bucket lets the first ones through and returns 429 for the rest.</p>
          <div className="actions">
            <button type="button" className="secondary" onClick={sendBurst} disabled={!ready || burst?.busy}>Send 12 at once</button>
            {burst?.counts && <span>{Object.entries(burst.counts).map(([s, n]) => `${n} × ${s === '200' ? '200 OK' : s === '429' ? '429 rate limited' : s}`).join(', ')}</span>}
          </div>
        </div>

        {usage && (
          <div className="usage">
            <p className="small-head">Today for {usage.team}</p>
            <p>{usage.requests} requests, {usage.prompt_tokens + usage.completion_tokens} tokens, ${usage.cost_usd.toFixed(6)} of a ${usage.daily_budget_usd} daily budget</p>
            <div className="meter" role="img" aria-label={`${budgetPct.toFixed(0)} percent of daily budget used`}>
              <div style={{ width: `${budgetPct}%` }} />
            </div>
          </div>
        )}
        {status && (
          <div className="routes">
            <p className="small-head">Routes and circuit breakers</p>
            <table className="mini">
              <tbody>
                {Object.entries(status.routes).map(([alias, targets]) => (
                  <tr key={alias}><td>{alias}</td><td>{targets.join(', then ')}</td></tr>
                ))}
                {Object.entries(status.circuit_breakers).map(([provider, state]) => (
                  <tr key={provider}><td>{provider} breaker</td><td>{state === 'CLOSED' ? 'closed (healthy)' : state === 'OPEN' ? 'open: skipped for 30 s after 3 failures' : 'half open: testing one request'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="what" aria-labelledby="gw-what" aria-live="polite">
        <h2 id="gw-what">What happened</h2>
        {res && (
          <div className="answer">
            <div className="answer-meta">
              <Chip tone={res.ok ? 'approve' : 'block'}>{res.status || 'no response'}</Chip>
              {m?.cache === 'HIT' && <Chip>Cache hit</Chip>}
              <span className="muted">{res.ms} ms round trip</span>
            </div>
            {answer && <p className="answer-text">{answer}</p>}
            {!res.ok && <ErrorNote>{res.error}</ErrorNote>}
          </div>
        )}
        <Trace steps={steps} empty="Send a request to see authentication, the providers it tried and why, personal-data masking and the cost." />
        {res?.data && <Json value={res.data} label="Show the raw OpenAI-format response" />}
      </section>
    </div>
  );
}
