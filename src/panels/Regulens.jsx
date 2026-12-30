import { useEffect, useState } from 'react';
import { call, SERVICES } from '../lib/api.js';
import { Chip, ErrorNote, Json, Trace, useReady } from '../components.jsx';

const BASE = SERVICES.regulens.url;

const SAMPLES = [
  'Within how many days must a customer report an unauthorised digital transaction?',
  'How long does the bank have to resolve a complaint before it is escalated?',
  'What happens if a customer does not complete re-KYC by the due date?',
  'My PAN is ABCDE1234F. How long is my KYC data kept after I close my account?',
  'What is the interest rate on a home loan?',
];

const ANSWERED_BY = {
  llm: 'the LLM',
  offline: 'the offline extractive model',
  'offline-fallback': 'the offline model, because the LLM was rate-limited or unavailable',
  guardrail: 'nobody: the relevance check stopped it first',
};

/** Splits "text [1] more [2]" so the citation markers become buttons. */
function AnswerText({ text, onCite, active }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <p className="answer-text">
      {parts.map((p, i) => {
        const m = /^\[(\d+)\]$/.exec(p);
        if (!m) return <span key={i}>{p}</span>;
        const n = Number(m[1]);
        return (
          <button key={i} type="button" className={`cite ${active === n ? 'is-active' : ''}`}
            onClick={() => onCite(n)} aria-label={`Show source ${n}`}>{n}</button>
        );
      })}
    </p>
  );
}

function buildTrace(res, info) {
  if (!res) return [];
  const u = res.usage || {};
  const pii = u.pii_redacted || {};
  const piiCount = Object.values(pii).reduce((a, b) => a + b, 0);
  const steps = [{
    title: piiCount ? `Masked ${piiCount} personal identifier${piiCount > 1 ? 's' : ''} before search` : 'Checked the question for personal data',
    detail: piiCount
      ? <>Found {Object.entries(pii).map(([k, v]) => `${v} ${k}`).join(', ')}. The masked question is what gets searched, cached and sent to the LLM.</>
      : 'No PAN, Aadhaar, card, account, phone or email numbers found.',
    tone: piiCount ? 'review' : 'neutral',
  }];
  if (res.cached) {
    steps.push({ title: 'Answered from the semantic cache', detail: 'A near-identical question (cosine similarity at least 0.97) was answered before, so search and the LLM were skipped.', tone: 'approve' });
    return steps;
  }
  if (u.retrieved) {
    steps.push({
      title: `Retrieved the ${u.retrieved.length} best passages`,
      detail: (
        <>
          <p>Vector search and keyword (BM25) search run separately, are merged with reciprocal rank fusion, then reranked.</p>
          <table className="mini">
            <thead><tr><th>Passage</th><th>Score</th></tr></thead>
            <tbody>{u.retrieved.map((id, i) => <tr key={id}><td>{id}</td><td>{u.retrieved_scores?.[i]?.toFixed(3)}</td></tr>)}</tbody>
          </table>
        </>
      ),
    });
  } else {
    steps.push({ title: 'Searched the documents', detail: 'Hybrid vector and keyword search, then reranking.' });
  }
  const threshold = u.min_relevance ?? info?.min_relevance;
  if (res.answered_by === 'guardrail') {
    steps.push({
      title: 'Refused: the best passage was not relevant enough',
      detail: `Top score ${u.top_score ?? 'n/a'} is below the ${threshold} threshold, so the LLM was never called. This is how the system avoids answering from unrelated text.`,
      tone: 'block',
    });
    return steps;
  }
  steps.push({
    title: 'Passed the relevance check',
    detail: `Top score ${u.top_score} is at or above the ${threshold} threshold.`,
    tone: 'approve',
  });
  steps.push({
    title: `Answer written by ${ANSWERED_BY[res.answered_by] || res.answered_by}`,
    detail: res.answered_by === 'llm'
      ? `${info?.llm || 'Model'} was told to answer only from the numbered passages and cite them.${u.total_tokens ? ` ${u.total_tokens} tokens.` : ''}`
      : 'The pipeline keeps working without the LLM: it quotes the sentences, or list items, from the top passages that best match the question, skipping code and headings, and cites each one.',
    tone: res.answered_by === 'offline-fallback' ? 'review' : 'neutral',
  });
  steps.push(res.refused
    ? { title: 'The model said the documents do not answer this', detail: 'Its refusal is passed through, with no citations.', tone: 'block' }
    : { title: `Kept ${res.citations.length} valid citation${res.citations.length === 1 ? '' : 's'}`, detail: 'Citation numbers that do not match a retrieved passage are dropped, so every source shown below is real.', tone: 'approve' });
  return steps;
}

export default function Regulens() {
  const ready = useReady('regulens');
  const [docs, setDocs] = useState([]);
  const [info, setInfo] = useState(null);
  const [question, setQuestion] = useState(SAMPLES[0]);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [error, setError] = useState(null);
  const [cite, setCite] = useState(null);
  const [upload, setUpload] = useState(null);

  async function refresh() {
    const [d, i] = await Promise.all([call(BASE, '/documents'), call(BASE, '/info')]);
    if (d.ok) setDocs(d.data);
    if (i.ok) setInfo(i.data);
  }

  useEffect(() => {
    if (ready) refresh();
  }, [ready]);

  async function ask(e) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setCite(null);
    const r = await call(BASE, '/ask', { method: 'POST', body: { question } });
    setBusy(false);
    if (r.ok) setRes(r.data);
    else setError(r.error);
  }

  async function onUpload(e) {
    const files = [...e.target.files];
    if (!files.length) return;
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    setUpload({ busy: true });
    const r = await call(BASE, '/ingest/upload', { method: 'POST', form, timeoutMs: 120000 });
    setUpload(r.ok ? { done: `Added ${r.data.documents} document${r.data.documents > 1 ? 's' : ''} as ${r.data.chunks} passages. Ask about it now.` } : { error: r.error });
    e.target.value = '';
    refresh();
  }

  const activeCitation = res?.citations?.find((c) => c.ref === cite);

  return (
    <div className="panel">
      <section className="try" aria-labelledby="rl-try">
        <h2 id="rl-try">Ask the policy library</h2>
        <p className="lede">
          A bank's policies are indexed for search. Ask a question; the answer cites the exact passages it came from,
          and questions the documents can't answer are refused.
        </p>
        <form onSubmit={ask}>
          <label htmlFor="rl-q">Question</label>
          <textarea id="rl-q" rows={3} value={question} maxLength={2000}
            onChange={(e) => setQuestion(e.target.value)} />
          <div className="actions">
            <button type="submit" disabled={!ready || busy || question.trim().length < 3}>
              {busy ? 'Searching' : 'Ask'}
            </button>
          </div>
        </form>
        <div className="samples">
          <p className="small-head">Try one of these</p>
          <ul>
            {SAMPLES.map((s) => (
              <li key={s}><button type="button" className="sample" onClick={() => setQuestion(s)}>{s}</button></li>
            ))}
          </ul>
        </div>
        <div className="docs">
          <p className="small-head">Indexed documents</p>
          {docs.length === 0 ? <p className="muted">{ready ? 'None yet.' : 'Loading when the service is live.'}</p> : (
            <ul className="doc-list">
              {docs.map((d) => <li key={d.doc_id}><span>{d.title}</span><span className="muted">{d.chunks} passages</span></li>)}
            </ul>
          )}
          <label className="file">
            <span>Add your own PDF, Markdown or text file (up to {info?.max_upload_mb ?? 5} MB)</span>
            <input type="file" accept=".pdf,.md,.txt" multiple disabled={!ready || upload?.busy} onChange={onUpload} />
          </label>
          {upload?.busy && <p className="muted">Reading, chunking and indexing</p>}
          {upload?.done && <p className="ok-note">{upload.done}</p>}
          <ErrorNote>{upload?.error}</ErrorNote>
          <p className="muted small">Uploads are shared with other visitors and cleared when the service restarts.</p>
        </div>
      </section>

      <section className="what" aria-labelledby="rl-what" aria-live="polite">
        <h2 id="rl-what">What happened</h2>
        <ErrorNote>{error}</ErrorNote>
        {res && (
          <div className={`answer ${res.refused ? 'is-refused' : ''}`}>
            <div className="answer-meta">
              {res.refused ? <Chip tone="block">Refused</Chip> : <Chip tone="approve">Answered</Chip>}
              {res.cached && <Chip>From cache</Chip>}
              {res.answered_by === 'offline-fallback' && <Chip tone="review">LLM fallback used</Chip>}
              <span className="muted">{Math.round(res.latency_ms)} ms on the server</span>
            </div>
            <AnswerText text={res.answer} onCite={setCite} active={cite} />
            {res.citations.length > 0 && (
              <ol className="sources">
                {res.citations.map((c) => (
                  <li key={c.ref} className={cite === c.ref ? 'is-active' : ''}>
                    <button type="button" className="source-head" onClick={() => setCite(cite === c.ref ? null : c.ref)}
                      aria-expanded={cite === c.ref}>
                      <span className="source-n">{c.ref}</span>
                      <span>{c.title}{c.section ? `, ${c.section}` : ''}</span>
                    </button>
                    {cite === c.ref && <blockquote>{activeCitation?.snippet.replace(/^\[[^\]]*\]\s*/, '')}</blockquote>}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
        <Trace steps={buildTrace(res, info)}
          empty={ready ? 'Ask a question to see each step: personal-data masking, hybrid search, the relevance check, the answer and its citations.' : 'The service is waking up. You can type your question meanwhile.'} />
        {res && <Json value={res} label="Show the raw API response" />}
      </section>
    </div>
  );
}
