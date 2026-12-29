import { useEffect, useState } from 'react';
import { call, SERVICES } from '../lib/api.js';
import { Chip, ErrorNote, Json, Trace, useReady } from '../components.jsx';

const BASE = SERVICES.story.url;
const CASE_TYPES = ['KYC_UPDATE', 'ACCESS_REQUEST', 'INCIDENT', 'DATA_FIX', 'REPORT_REQUEST'];
const PRIORITIES = ['P1', 'P2', 'P3', 'P4'];

const TOOL_TEXT = {
  get_story: 'Read the story from Azure DevOps',
  find_existing_case: 'Checked whether a case already exists',
  lookup_employee: 'Looked up the requester in the employee directory',
  create_case: 'Created the case',
  request_human_review: 'Sent it to a human reviewer',
};

const OUTCOME = {
  CREATED: { tone: 'approve', text: 'Case created' },
  REVIEW: { tone: 'review', text: 'Sent for human review' },
  DUPLICATE: { tone: 'neutral', text: 'Duplicate: a case already exists' },
  FAILED: { tone: 'block', text: 'Failed' },
};

const EMPTY_STORY = {
  title: 'Restore access to Treasury Dashboard for the ALM team',
  description: 'Since this morning three ALM analysts cannot open the Treasury Dashboard. Requested by: E20411. Systems: Treasury Dashboard. Priority: High.',
  acceptance_criteria: 'All three analysts can open the dashboard\nAccess is read-only',
};

function summarise(tool, result) {
  if (!result) return null;
  if (result.error) return `Error: ${result.error}${result.details ? ` (${result.details.join('; ')})` : ''}`;
  if (tool === 'get_story') return `"${result.title}"`;
  if (tool === 'find_existing_case') return result.exists ? `Yes: ${result.case_id}` : 'No existing case';
  if (tool === 'lookup_employee') return `${result.name}, ${result.department}${result.active ? '' : ' (inactive)'}`;
  if (tool === 'create_case') return `${result.case_id}${result.created === false ? ' (already existed)' : ''}`;
  if (tool === 'request_human_review') return `Review ${result.review_id}`;
  return null;
}

/** The tool call as the model made it, with any draft case shortened to its key fields. */
function callText(tool, args) {
  if (!args) return `${tool}()`;
  const { draft, ...rest } = args;
  const shown = draft ? { ...rest, draft: `{case_type: ${draft.case_type}, priority: ${draft.priority}, ...}` } : rest;
  if (tool === 'create_case') {
    const { case_type: t, priority: p, requested_by: r, confidence: c } = args;
    return `create_case(case_type=${t}, priority=${p}, requested_by=${r}, confidence=${c}, ...)`;
  }
  return `${tool}(${JSON.stringify(shown)})`;
}

function ReviewItem({ review, onDone }) {
  const [caseType, setCaseType] = useState(review.draft?.case_type || 'INCIDENT');
  const [priority, setPriority] = useState(review.draft?.priority || 'P3');
  const [systems, setSystems] = useState((review.draft?.affected_systems || []).join(', '));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function decide(kind) {
    setBusy(true);
    setError(null);
    const body = kind === 'approve'
      ? { reviewer: 'portfolio-visitor', note: 'approved in the demo UI', draft: {
        ...review.draft, case_type: caseType, priority,
        affected_systems: systems.split(',').map((x) => x.trim()).filter(Boolean),
      } }
      : { reviewer: 'portfolio-visitor', note: 'rejected in the demo UI' };
    const r = await call(BASE, `/reviews/${review.review_id}/${kind}`, { method: 'POST', body });
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error);
  }

  return (
    <li className="review">
      <p><strong>{review.review_id}</strong> for story {review.story_id}</p>
      <p className="muted">{review.reason}</p>
      {review.draft ? (
        <>
          <p>Agent's draft: "{review.draft.title}", requested by {review.draft.requested_by || 'unknown'}, confidence {review.draft.confidence}</p>
          <div className="grid-2">
            <label>Case type
              <select value={caseType} onChange={(e) => setCaseType(e.target.value)}>{CASE_TYPES.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
            <label>Priority
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
            </label>
          </div>
          <label>Affected systems, comma-separated
            <input value={systems} onChange={(e) => setSystems(e.target.value)} placeholder="Payments Hub" />
          </label>
          <p className="muted small">Your corrections go through the same validation as the agent's draft.</p>
        </>
      ) : <p className="muted">No draft: the agent could not build one.</p>}
      <div className="actions">
        {review.draft && <button type="button" onClick={() => decide('approve')} disabled={busy}>Approve and create case</button>}
        <button type="button" className="secondary" onClick={() => decide('reject')} disabled={busy}>Reject</button>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

export default function Story() {
  const ready = useReady('story');
  const [stories, setStories] = useState([]);
  const [storyId, setStoryId] = useState(1041);
  const [story, setStory] = useState(null);
  const [mode, setMode] = useState('sample');
  const [draft, setDraft] = useState(EMPTY_STORY);
  const [info, setInfo] = useState(null);
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [cases, setCases] = useState([]);

  async function refreshQueues() {
    const [r, c] = await Promise.all([call(BASE, '/reviews'), call(BASE, '/cases')]);
    if (r.ok) setReviews(r.data);
    if (c.ok) setCases(c.data);
  }

  useEffect(() => {
    if (!ready) return;
    call(BASE, '/stories').then((r) => r.ok && setStories(r.data));
    call(BASE, '/info').then((r) => r.ok && setInfo(r.data));
    refreshQueues();
  }, [ready]);

  useEffect(() => {
    if (!ready || mode !== 'sample') return;
    call(BASE, `/stories/${storyId}`).then((r) => setStory(r.ok ? r.data : null));
  }, [ready, storyId, mode]);

  async function runAgent() {
    setBusy(true);
    setError(null);
    let id = storyId;
    if (mode === 'own') {
      const body = {
        title: draft.title, description: draft.description,
        acceptance_criteria: draft.acceptance_criteria.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      const created = await call(BASE, '/stories', { method: 'POST', body });
      if (!created.ok) {
        setBusy(false);
        setError(created.error);
        return;
      }
      id = created.data.id;
      setStory(created.data);
      setStories((prev) => [...prev, { id, title: created.data.title, custom: true }]);
    }
    const r = await call(BASE, `/runs/${id}`, { method: 'POST', timeoutMs: 120000 });
    setBusy(false);
    if (r.ok) setRun(r.data);
    else setError(r.error);
    refreshQueues();
  }

  const steps = run ? [
    ...run.steps.map((s) => s.tool ? {
      title: TOOL_TEXT[s.tool] || s.tool,
      detail: (
        <>
          <p>{summarise(s.tool, s.result)}</p>
          <p className="code-line">{callText(s.tool, s.arguments)}</p>
        </>
      ),
      tone: s.result?.error ? 'block' : s.tool === 'create_case' ? 'approve' : s.tool === 'request_human_review' ? 'review' : 'neutral',
    } : { title: 'The model finished', detail: s.message }),
    {
      title: `Outcome decided in code: ${run.outcome}`,
      detail: 'The outcome comes from the tool results (a case created, a review opened), never from the model\'s wording. If the agent stops without either, a fail-safe opens a review.',
      tone: OUTCOME[run.outcome]?.tone,
    },
  ] : [];

  const piiCount = run ? Object.values(run.pii_masked || {}).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="panel">
      <section className="try" aria-labelledby="st-try">
        <h2 id="st-try">Turn a work item into a bank case</h2>
        <p className="lede">
          An LLM agent reads an Azure DevOps story, uses tools to check for duplicates and verify the requester, and creates a validated case.
          When it is unsure it hands the story to a person instead of guessing.
        </p>
        <div className="toggle" role="tablist" aria-label="Story source">
          <button type="button" role="tab" aria-selected={mode === 'sample'} className={mode === 'sample' ? 'is-active' : ''} onClick={() => setMode('sample')}>Sample stories</button>
          <button type="button" role="tab" aria-selected={mode === 'own'} className={mode === 'own' ? 'is-active' : ''} onClick={() => setMode('own')}>Write your own</button>
        </div>

        {mode === 'sample' ? (
          <>
            <label htmlFor="st-pick">Story</label>
            <select id="st-pick" value={storyId} onChange={(e) => setStoryId(Number(e.target.value))}>
              {stories.map((s) => <option key={s.id} value={s.id}>{s.id}: {s.title}</option>)}
            </select>
            {story && (
              <div className="story">
                <p className="story-title">{story.title}</p>
                <p>{story.description}</p>
                {story.acceptance_criteria?.length > 0 && <ul className="plain">{story.acceptance_criteria.map((c) => <li key={c}>{c}</li>)}</ul>}
                {story.attachments?.length > 0 && <p className="muted small">Attachments: {story.attachments.map((a) => a.name).join(', ')}</p>}
              </div>
            )}
            <p className="muted small">Story 1048 already has a case, to show duplicate detection. 1053 and 1054 are written messily on purpose.</p>
          </>
        ) : (
          <div className="own">
            <label>Title<input value={draft.title} maxLength={200} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
            <label>Description<textarea rows={4} maxLength={8000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
            <label>Acceptance criteria, one per line<textarea rows={2} value={draft.acceptance_criteria} onChange={(e) => setDraft({ ...draft, acceptance_criteria: e.target.value })} /></label>
            <p className="muted small">Known employee ids: E10234, E20411, E30077. An unknown id sends the story to review.</p>
          </div>
        )}
        <div className="actions">
          <button type="button" onClick={runAgent} disabled={!ready || busy}>{busy ? 'Agent working' : 'Run the agent'}</button>
          {info && <span className="muted small">Model: {info.llm}{info.fallback_offline ? ', with offline fallback' : ''}</span>}
        </div>

        <div className="queues">
          <p className="small-head">Human review queue</p>
          {reviews.length === 0 ? <p className="muted">Nothing waiting.</p> : (
            <ul className="reviews">{reviews.map((r) => <ReviewItem key={r.review_id} review={r} onDone={refreshQueues} />)}</ul>
          )}
          <p className="small-head">Cases</p>
          <ul className="plain cases">
            {cases.map((c) => <li key={c.case_id}><strong>{c.case_id}</strong> {c.case_type}, {c.priority}: {c.title}</li>)}
          </ul>
          <p className="muted small">Cases and reviews are shared with other visitors and reset when the service restarts.</p>
        </div>
      </section>

      <section className="what" aria-labelledby="st-what" aria-live="polite">
        <h2 id="st-what">What happened</h2>
        <ErrorNote>{error}</ErrorNote>
        {run && (
          <div className="answer">
            <div className="answer-meta">
              <Chip tone={OUTCOME[run.outcome]?.tone}>{OUTCOME[run.outcome]?.text || run.outcome}</Chip>
              {run.answered_by === 'offline-fallback' && <Chip tone="review" title={run.fallback_reason}>LLM fallback used</Chip>}
              {piiCount > 0 && <Chip tone="review">{piiCount} personal identifiers masked</Chip>}
              <span className="muted">{run.steps.length} steps</span>
            </div>
            {run.final_message && <p className="answer-text">{run.final_message}</p>}
          </div>
        )}
        <Trace steps={steps} empty="Run the agent to see every tool call it made, with arguments and results, and how the outcome was decided." />
        {run && <Json value={run} label="Show the full agent trace" />}
      </section>
    </div>
  );
}
