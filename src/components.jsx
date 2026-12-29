import { useState } from 'react';
import { retry, useElapsed, useServices } from './lib/useService.js';

/** The audit-log column: what the backend did, in order. Each step is a real stage of the request. */
export function Trace({ steps, empty }) {
  if (!steps || steps.length === 0) {
    return <p className="trace-empty">{empty}</p>;
  }
  return (
    <ol className="trace">
      {steps.map((s, i) => (
        <li key={i} className={`trace-step tone-${s.tone || 'neutral'}`}>
          <span className="trace-n" aria-hidden="true">{i + 1}</span>
          <div className="trace-body">
            <p className="trace-title">{s.title}</p>
            {s.detail && <div className="trace-detail">{s.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Chip({ tone = 'neutral', children, title }) {
  return <span className={`chip tone-${tone}`} title={title}>{children}</span>;
}

export function Json({ value, open = false, label = 'Show JSON' }) {
  const [show, setShow] = useState(open);
  return (
    <div className="json">
      <button type="button" className="link-button" aria-expanded={show} onClick={() => setShow(!show)}>
        {show ? 'Hide JSON' : label}
      </button>
      {show && <pre>{JSON.stringify(value, null, 2)}</pre>}
    </div>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return <p className="error-note" role="alert">{children}</p>;
}

export function StatusText({ serviceKey, compact = false }) {
  const state = useServices()[serviceKey] || { status: 'checking' };
  const secs = useElapsed(state.started, state.status === 'waking' || state.status === 'checking');
  const text = {
    checking: 'Connecting',
    waking: compact ? `Waking up, ${secs}s` : `Waking up from sleep, ${secs}s. Free hosting takes about a minute.`,
    ready: 'Live',
    down: 'Not responding',
  }[state.status];
  return (
    <span className={`status status-${state.status}`}>
      <span className="status-dot" aria-hidden="true" />
      {text}
      {!compact && state.status === 'down' && (
        <button type="button" className="link-button" onClick={() => retry(serviceKey)}>Try again</button>
      )}
    </span>
  );
}

export function useReady(serviceKey) {
  return (useServices()[serviceKey] || {}).status === 'ready';
}

export function ScoreBar({ score, review, block }) {
  const pct = (v) => `${Math.min(100, Math.max(0, v * 100))}%`;
  return (
    <div className="scorebar" role="img"
      aria-label={`Fraud probability ${(score * 100).toFixed(1)} percent; review from ${review}, block from ${block}`}>
      <div className="scorebar-fill" style={{ width: pct(score) }} />
      <div className="scorebar-mark" style={{ left: pct(review) }} title={`review at ${review}`} />
      <div className="scorebar-mark block" style={{ left: pct(block) }} title={`block at ${block}`} />
    </div>
  );
}

export function inr(n) {
  return `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
