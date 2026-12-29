import { useEffect, useRef, useState } from 'react';
import { call, SERVICES } from '../lib/api.js';
import { cardHistory, COUNTRIES, customTxn, decisionTone, MCC_NAMES, newCardId, SCENARIOS, utcMidnight } from '../lib/fraud.js';
import { Chip, ErrorNote, inr, Json, ScoreBar, Trace, useReady } from '../components.jsx';

const BASE = SERVICES.fraud.url;

const FEATURE_LABELS = {
  amount: 'Amount', log_amount: 'Log of amount', hour_of_day: 'Hour (UTC)', is_night: 'Night (00:00 to 05:59)',
  is_foreign: 'Outside home country', is_online: 'Online', mcc_risk: 'Merchant risk group (0 to 2)',
  txn_count_5m: 'Transactions in last 5 min', txn_count_1h: 'Transactions in last hour',
  amount_sum_1h: 'Amount spent in last hour', distinct_merchants_1h: 'Different merchants in last hour',
  secs_since_last: 'Seconds since previous', amount_to_avg: 'Amount vs card average',
  is_new_device: 'New device', is_new_merchant: 'New merchant', prior_txn_count: 'Earlier transactions',
};

function fmtTime(ts) {
  return new Date(ts).toISOString().slice(11, 16);
}

export default function Fraud() {
  const ready = useReady('fraud');
  const [model, setModel] = useState(null);
  const [scenario, setScenario] = useState(SCENARIOS[1].id);
  const [card, setCard] = useState(null);
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ amount: 45000, mcc: '5732', country: 'IN', channel: 'ONLINE', newDevice: true, hourUtc: 23 });
  const base = useRef(utcMidnight());
  const lastTs = useRef(0);

  useEffect(() => {
    if (!ready) return;
    call(BASE, '/api/model').then((r) => r.ok && setModel(r.data));
  }, [ready]);

  async function score(t) {
    const r = await call(BASE, '/api/score/explain', { method: 'POST', body: t });
    if (!r.ok) throw new Error(r.error);
    lastTs.current = Math.max(lastTs.current, t.ts);
    return { txn: t, ...r.data };
  }

  async function run() {
    const sc = SCENARIOS.find((s) => s.id === scenario);
    const id = newCardId();
    setCard(id);
    setRows([]);
    setSelected(null);
    setError(null);
    lastTs.current = 0;
    const history = cardHistory(id, base.current);
    try {
      for (let i = 0; i < history.length; i += 1) {
        setProgress(`Replaying normal card history: ${i + 1} of ${history.length}`);
        await score(history[i]); // builds the card's streaming state on the server
      }
      const out = [];
      const txns = sc.build(id, base.current);
      for (let i = 0; i < txns.length; i += 1) {
        setProgress(`Scoring scenario transaction ${i + 1} of ${txns.length}`);
        out.push(await score(txns[i]));
        setRows([...out]);
      }
      setSelected(out.length - 1);
    } catch (e) {
      setError(e.message);
    }
    setProgress(null);
  }

  async function scoreCustom(e) {
    e.preventDefault();
    setError(null);
    try {
      const t = customTxn(card, form, base.current, lastTs.current);
      const r = await score(t);
      setRows((prev) => [...prev, r]);
      setSelected(rows.length);
    } catch (err) {
      setError(err.message);
    }
  }

  const thr = model?.thresholds || { review: 0.6262, block: 0.9715 };
  const sel = selected !== null ? rows[selected] : null;
  const sc = SCENARIOS.find((s) => s.id === scenario);

  const steps = sel ? [
    { title: 'Received the transaction', detail: `${inr(sel.txn.amount)} at ${MCC_NAMES[sel.txn.mcc] || sel.txn.mcc}, ${sel.txn.channel === 'ONLINE' ? 'online' : 'in store'}, in ${sel.txn.country}, at ${fmtTime(sel.txn.ts)} UTC.` },
    { title: 'Computed 16 features from this card\'s history',
      detail: (
        <table className="mini">
          <tbody>
            {Object.entries(sel.features).map(([k, v]) => (
              <tr key={k}><td>{FEATURE_LABELS[k] || k}</td><td>{Number.isInteger(v) ? v : v.toFixed(2)}</td></tr>
            ))}
          </tbody>
        </table>
      ) },
    { title: `XGBoost model (ONNX, in Java) gave fraud probability ${sel.result.score.toFixed(4)}`,
      detail: <ScoreBar score={sel.result.score} review={thr.review} block={thr.block} /> },
    { title: `Decision: ${sel.result.decision}`,
      detail: `Review from ${thr.review}, block from ${thr.block}. The thresholds were picked on validation data to minimise expected cost: a missed fraud costs far more than a review.`,
      tone: decisionTone(sel.result.decision) },
    ...(sel.result.reasons.length ? [{ title: 'Reason codes for the analyst', detail: <ul className="plain">{sel.result.reasons.map((r) => <li key={r}>{r}</li>)}</ul> }] : []),
    { title: `Done in ${sel.result.latency_ms.toFixed(2)} ms on the server`, detail: 'Feature extraction plus model inference. In production the same code consumes a Kafka topic; this free deployment calls it over REST.' },
  ] : [];

  return (
    <div className="panel">
      <section className="try" aria-labelledby="fr-try">
        <h2 id="fr-try">Score card transactions</h2>
        <p className="lede">
          Each run creates a new card, replays a normal week of spending so the model knows its habits, then sends the scenario.
          The model compares every transaction with that card's own history.
        </p>
        <fieldset className="scenarios">
          <legend>Scenario</legend>
          {SCENARIOS.map((s) => (
            <label key={s.id} className={`scenario ${scenario === s.id ? 'is-active' : ''}`}>
              <input type="radio" name="scenario" value={s.id} checked={scenario === s.id} onChange={() => setScenario(s.id)} />
              <span className="scenario-title">{s.title}</span>
              <span className="scenario-story">{s.story}</span>
            </label>
          ))}
        </fieldset>
        <div className="actions">
          <button type="button" onClick={run} disabled={!ready || !!progress}>{progress ? 'Running' : `Run "${sc.title}"`}</button>
          {progress && <span className="muted">{progress}</span>}
        </div>

        {card && rows.length > 0 && !progress && (
          <form className="custom" onSubmit={scoreCustom}>
            <p className="small-head">Now try your own transaction on the same card</p>
            <div className="grid-2">
              <label>Amount (₹)<input type="number" min="1" step="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
              <label>Merchant
                <select value={form.mcc} onChange={(e) => setForm({ ...form, mcc: e.target.value })}>
                  {Object.entries(MCC_NAMES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
              <label>Country
                <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                  {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label>Channel
                <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
                  <option value="POS">In store</option><option value="ONLINE">Online</option>
                </select>
              </label>
              <label>Hour (UTC)<input type="number" min="0" max="23" value={form.hourUtc} onChange={(e) => setForm({ ...form, hourUtc: Number(e.target.value) })} /></label>
              <label className="check"><input type="checkbox" checked={form.newDevice} onChange={(e) => setForm({ ...form, newDevice: e.target.checked })} />New device</label>
            </div>
            <div className="actions"><button type="submit" disabled={!ready || !(form.amount > 0)}>Score this transaction</button></div>
          </form>
        )}
        {model && <p className="muted small">Model {model.model_version}, trained on {model.trained_on_days} days of synthetic transactions.</p>}
      </section>

      <section className="what" aria-labelledby="fr-what" aria-live="polite">
        <h2 id="fr-what">What happened</h2>
        <ErrorNote>{error}</ErrorNote>
        {rows.length > 0 && (
          <div className="table-wrap">
          <table className="txns">
            <caption className="muted">Card {card}. Select a row to see how it was scored.</caption>
            <thead><tr><th>Time</th><th>Transaction</th><th>Amount</th><th>Score</th><th>Decision</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.txn.txn_id} className={selected === i ? 'is-active' : ''} onClick={() => setSelected(i)}>
                  <td>{fmtTime(r.txn.ts)}</td>
                  <td>
                    <button type="button" className="row-button" onClick={() => setSelected(i)}>
                      {MCC_NAMES[r.txn.mcc]}, {r.txn.channel === 'ONLINE' ? 'online' : 'in store'}, {r.txn.country}
                    </button>
                  </td>
                  <td>{inr(r.txn.amount)}</td>
                  <td className="score-cell"><ScoreBar score={r.result.score} review={thr.review} block={thr.block} /></td>
                  <td><Chip tone={decisionTone(r.result.decision)}>{r.result.decision}</Chip></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
        <Trace steps={steps} empty="Run a scenario to see the features, the model score and the decision for each transaction." />
        {sel && <Json value={sel.result} label="Show the raw score response" />}
      </section>
    </div>
  );
}
