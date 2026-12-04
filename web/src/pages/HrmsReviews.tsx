import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Me, rpc } from '../lib/api';
import { Card, ErrorBox, Loading, useLoad } from '../components/ui';
import { toast } from '../components/Toast';

/** D-161: the monthly score on the new scheme. KPI anchors 0–2 against the month's milestone (K out of 10), Attributes
 *  A-1..A-5 0–2 with an evidence ID (Att out of 10), M = 0.75K + 0.25Att; countersign above 7.5; Score Lock; disputes. */
const STEPS = [0, 0.5, 1, 1.5, 2];
const f2 = (v: unknown) => (v == null ? '—' : Number(v).toFixed(2));
const monLabel = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const when = (iso: string) => new Date(new Date(iso).getTime() - 60000).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const addM = (m: string, n: number) => { const d = new Date(m + 'T00:00:00'); const x = new Date(d.getFullYear(), d.getMonth() + n, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-01`; };
export const calc = (k: { score: number | null; observation?: boolean }[], a: { score: number | null }[]) => {
  const ks = k.filter((x) => !x.observation);
  const K = ks.length && ks.every((x) => x.score != null) ? ks.reduce((t, x) => t + (x.score as number) / 2, 0) * 10 / ks.length : null;
  const Att = a.every((x) => x.score != null) ? a.reduce((t, x) => t + (x.score as number), 0) : null;
  return { K, Att, M: K != null && Att != null ? 0.75 * K + 0.25 * Att : null };
};
const STATUS: Record<string, [string, string]> = { none: ['neutral', 'not started'], self: ['info', 'self-evaluation in'], scored: ['warn', 'scored'], locked: ['ok', 'published'], unscored: ['bad', 'Unscored'] };
const pill = (s: string, cs?: string) => { const [k, t] = STATUS[s] ?? ['neutral', s]; return <>{<span className={`pill ${k} small`}>{t}</span>}{cs === 'pending' && <span className="pill warn small">countersign pending</span>}</>; };

export default function HrmsReviews({ me }: { me: Me }) {
  const meta = useLoad(() => rpc<any>('hrms_queue', {}), []);
  const [month, setMonth] = useState<string | null>(null);
  if (meta.loading) return <Loading rows={2} />;
  if (meta.error) return <ErrorBox error={meta.error} retry={meta.reload} />;
  const from: string = meta.data.hrms_from;
  if (meta.data.today < addM(from, -1)) return null;
  if (!meta.data.hrms && !month) {
    return <Card title="New monthly scoring"><p className="small" style={{ margin: 0 }}>From <b>{monLabel(from)}</b>, every month is scored against the quarter's <Link to="/goals">goal sheet</Link>: each KPI 0–2 against the month's milestone, the five attributes 0–2 with an evidence ID, and the score = 75% KPIs + 25% attributes. Managers: set and issue the goal sheets for {monLabel(from)}–{monLabel(addM(from, 2)).split(' ')[0]} before day 10.</p></Card>;
  }
  const m = month ?? meta.data.month;
  return (
    <div className="stack">
      <div className="row"><h2 style={{ margin: 0, fontSize: '1.1rem' }}>Monthly score — {monLabel(m)}</h2><span className="spacer" />
        <button className="btn sm" aria-label="Previous month" disabled={m <= from} onClick={() => setMonth(addM(m, -1))}>‹</button>
        <button className="btn sm" aria-label="Next month" disabled={m >= meta.data.month} onClick={() => setMonth(addM(m, 1))}>›</button></div>
      <MyMonth me={me} month={m} />
      <Queue month={m} />
      <Disputes />
    </div>
  );
}

function MyMonth({ me, month }: { me: Me; month: string }) {
  const d = useLoad(() => rpc<any>('hrms_score_get', { p_person: me.person_id, p_month: month }), [month]);
  const [form, setForm] = useState(false);
  if (d.loading) return <Card title="My score"><Loading rows={2} /></Card>;
  if (d.error) return <Card title="My score"><ErrorBox error={d.error} retry={d.reload} /></Card>;
  const g = d.data; const s = g.score;
  if (!g.sheet_status || g.sheet_status === 'draft') return <Card title="My score"><p className="muted small" style={{ margin: 0 }}>No goal sheet has been issued to you for this quarter yet, so there is nothing to score. <Link to="/goals">Goal sheets</Link></p></Card>;
  return (
    <Card title={<span>My score {s ? pill(s.status) : pill('none')}</span> as any}>
      <div className="stack">
        {s?.status === 'locked' ? <Published g={g} onChange={d.reload} /> : (
          <>
            <div className="small muted">Score Lock {when(g.lock_at)}. {s?.status === 'scored' ? 'Your manager has scored this month; you see it when it is published.' : s?.status === 'unscored' ? 'Not scored by the deadline — Business Excellence will act.' : 'Your manager scores after you send your self-evaluation (optional but recommended).'}</div>
            {g.can.self && (form ? <ScoreForm g={g} self onDone={() => { setForm(false); d.reload(); }} />
              : <div><button className="btn primary" onClick={() => setForm(true)}>{s?.self_at ? 'Change my self-evaluation' : 'Write my self-evaluation'}</button></div>)}
          </>)}
      </div>
    </Card>
  );
}

function Published({ g, onChange }: { g: any; onChange: () => void }) {
  const s = g.score;
  const [why, setWhy] = useState(''); const [err, setErr] = useState<unknown>(null);
  async function raise() { setErr(null); try { await rpc('dispute_raise', { p_month: g.month, p_reason: why }); toast('Review requested — your manager is told'); setWhy(''); onChange(); } catch (e) { setErr(e); } }
  return (
    <div className="stack">
      <div className="scorerow"><div className="scorebig"><div className="display">{f2(s.m)}</div><div className="muted small">monthly score / 10</div></div>
        <div className="small">KPIs <b>{f2(s.k)}</b> × 75% + Attributes <b>{f2(s.att)}</b> × 25%<div className="muted">Scored by {s.scored_by ?? '—'}{s.scored_as === 'functional_head' ? ' (Functional Head)' : s.scored_as === 'admin' ? ' (Business Excellence)' : ''}{s.countersigned_by ? ` · countersigned by ${s.countersigned_by}` : ''}</div></div></div>
      <Items g={g} kpis={s.kpi_items} attrs={s.attr_items} />
      {s.note && <div className="banner info small"><b>Manager's note:</b> {s.note}</div>}
      {g.can.dispute && <details><summary className="small" style={{ cursor: 'pointer' }}>Ask for a review of this score (within 10 working days)</summary>
        <div className="stack" style={{ marginTop: 8 }}><textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="What do you disagree with, and why? Name the evidence." aria-label="Reason for review" />
          <ErrorBox error={err} /><div><button className="btn" disabled={why.trim().length < 10} onClick={raise}>Ask for a review</button></div></div></details>}
    </div>
  );
}

function Items({ g, kpis, attrs }: { g: any; kpis: any[] | null; attrs: any[] | null }) {
  if (!kpis || !attrs) return null;
  return (
    <div className="tablewrap" tabIndex={0}><table className="small"><thead><tr><th>Measure</th><th className="num">Milestone</th><th className="num">Score / 2</th><th>Evidence</th></tr></thead>
      <tbody>{kpis.map((k) => <tr key={k.goal_kpi_id}><td>{k.name}{k.observation && <span className="muted"> (observation)</span>}</td><td className="num">{k.milestone}</td><td className="num"><b>{k.score}</b></td><td>{k.evidence ?? '—'}{k.note ? <div className="muted">{k.note}</div> : null}</td></tr>)}
        {attrs.map((a) => <tr key={a.code}><td>{a.code} {a.name}</td><td className="num">—</td><td className="num"><b>{a.score}</b></td><td>{a.evidence ?? '—'}{a.note ? <div className="muted">{a.note}</div> : null}</td></tr>)}</tbody></table>
      {g.score?.flags?.overlap && <div className="small bad-text">Same evidence used for a KPI and an attribute: {g.score.flags.overlap.join(', ')} — for Business Excellence review.</div>}</div>
  );
}

function Steps({ value, onChange, label, disabled }: { value: number | null; onChange: (v: number) => void; label: string; disabled?: boolean }) {
  return <div className="steps" role="radiogroup" aria-label={label}>{STEPS.map((v) => <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} className={`chip${value === v ? ' on' : ''}`} onClick={() => onChange(v)}>{v}</button>)}</div>;
}

/** The manager's (or Functional Head's / Admin's) score, or the person's own self-evaluation. */
function ScoreForm({ g, self, onDone }: { g: any; self?: boolean; onDone: () => void }) {
  const s = g.score ?? {};
  const seedK = (self ? s.self_kpi_items : s.kpi_items) ?? (self ? null : s.self_kpi_items);
  const seedA = (self ? s.self_attr_items : s.attr_items) ?? (self ? null : s.self_attr_items);
  const [k, setK] = useState(() => g.kpis.map((x: any) => { const p = (seedK ?? []).find((y: any) => y.goal_kpi_id === x.goal_kpi_id);
    return { ...x, score: p?.score ?? null, evidence: (self ? p?.evidence : (s.kpi_items ? p?.evidence : '')) ?? '', note: '' }; }));
  const [a, setA] = useState(() => g.attributes.map((x: any) => { const p = (seedA ?? []).find((y: any) => y.code === x.code);
    return { ...x, score: s.attr_items || self ? p?.score ?? null : null, evidence: p?.evidence ?? '', note: p?.note ?? '' }; }));
  const [note, setNote] = useState(self ? s.self_note ?? '' : ''); const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  const c = calc(k, a);
  const needEv = a.filter((x: any) => !self && (x.score ?? 0) > 0 && !String(x.evidence).trim());
  const complete = k.every((x: any) => x.score != null) && a.every((x: any) => x.score != null) && !needEv.length;
  const selfOf = (list: any[] | null, key: string, id: string) => (list ?? []).find((y) => y[key] === id)?.score;
  async function save() {
    setBusy(true); setErr(null);
    const ki = k.map((x: any) => ({ goal_kpi_id: x.goal_kpi_id, score: x.score, evidence: x.evidence, note: x.note }));
    const ai = a.map((x: any) => ({ code: x.code, score: x.score, evidence: x.evidence, note: x.note }));
    try {
      if (self) await rpc('hrms_self', { p_month: g.month, p_kpis: ki, p_attrs: ai, p_note: note.trim() || null });
      else await rpc('hrms_score', { p_person: g.person_id, p_month: g.month, p_kpis: ki, p_attrs: ai, p_note: note.trim() || null });
      toast(self ? 'Self-evaluation sent — your manager is told' : c.Att != null && c.Att > Number(g.countersign_above ?? 7.5) ? 'Scored — sent to the Functional Head to countersign' : 'Score saved');
      onDone();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  return (
    <div className="stack panel">
      <b>KPIs — against {monLabel(g.month).split(' ')[0]}'s milestone</b>
      <p className="small muted" style={{ margin: 0 }}>2 = the month's milestone landed in the month · 1 = partly, or late in the month · 0 = not landed (or only at quarter end). Half points where the evidence supports it.</p>
      {k.map((x: any, i: number) => (
        <div key={x.goal_kpi_id} className="score-item">
          <div><b>{x.name}</b>{x.observation && <span className="pill neutral small">observation — no weight</span>}
            <div className="small muted">Milestone {x.milestone}{x.unit ? ` ${x.unit}` : ''} · measured {x.actual ?? 'not available'}{x.suggest != null && !self ? <> · suggested <b>{x.suggest}</b></> : null}
              {!self && selfOf(s.self_kpi_items, 'goal_kpi_id', x.goal_kpi_id) != null ? ` · self ${selfOf(s.self_kpi_items, 'goal_kpi_id', x.goal_kpi_id)}` : ''}</div></div>
          <Steps label={`Score for ${x.name}`} value={x.score} onChange={(v) => setK(k.map((y: any, j: number) => (j === i ? { ...y, score: v } : y)))} />
          <input className="small" placeholder="Evidence (MIS extract, report ID)" aria-label={`Evidence for ${x.name}`} value={x.evidence} onChange={(e) => setK(k.map((y: any, j: number) => (j === i ? { ...y, evidence: e.target.value } : y)))} />
        </div>))}
      <b>Attributes — each 0 to 2, with an evidence ID for any point</b>
      {a.map((x: any, i: number) => (
        <div key={x.code} className="score-item">
          <div><b>{x.code} {x.name}</b><div className="small muted">{x.measures}{x.milestone ? <> · <b>Milestone:</b> {x.milestone} (done when: {x.completion})</> : null}
            {!self && selfOf(s.self_attr_items, 'code', x.code) != null ? ` · self ${selfOf(s.self_attr_items, 'code', x.code)}` : ''}</div></div>
          <Steps label={`Score for ${x.code}`} value={x.score} onChange={(v) => setA(a.map((y: any, j: number) => (j === i ? { ...y, score: v } : y)))} />
          <input className={`small${!self && (x.score ?? 0) > 0 && !String(x.evidence).trim() ? ' need' : ''}`} placeholder={`Evidence ID — ${x.evidence}`} aria-label={`Evidence for ${x.code}`} value={x.evidence}
            onChange={(e) => setA(a.map((y: any, j: number) => (j === i ? { ...y, evidence: e.target.value } : y)))} />
        </div>))}
      <div className="score-total" aria-live="polite">KPIs <b>{f2(c.K)}</b> · Attributes <b>{f2(c.Att)}</b> · Monthly score <b>{f2(c.M)}</b> / 10
        {!self && c.Att != null && c.Att > Number(g.countersign_above ?? 7.5) && <div className="small warn-text">Attributes above {g.countersign_above ?? 7.5}: the Functional Head countersigns before it is published.</div>}</div>
      <label className="field small">{self ? 'Anything your manager should know (optional)' : 'Note to the person'}<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {needEv.length > 0 && <div className="small bad-text">Evidence ID needed for {needEv.map((x: any) => x.code).join(', ')}.</div>}
      <ErrorBox error={err} />
      <div className="row"><button className="btn primary" disabled={busy || !complete} onClick={save}>{self ? 'Send my self-evaluation' : g.can.score === 'admin' ? 'Score as Business Excellence' : 'Save the score'}</button>
        <button className="btn" onClick={onDone}>Cancel</button></div>
    </div>
  );
}

function Queue({ month }: { month: string }) {
  const d = useLoad(() => rpc<any>('hrms_queue', { p_month: month }), [month]);
  const [open, setOpen] = useState<string | null>(null);
  if (d.loading) return <Loading rows={2} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const q = d.data; const rows = q.people as any[];
  if (!rows.length) return null;
  return (
    <Card title="Scores I give, countersign or oversee" help="The manager scores until the Score Lock (23:59 on the 3rd working day of the next month). If it is missed, the Functional Head (the manager's manager) has 2 more working days; after that it is Unscored and Business Excellence acts. An attribute total above 7.5 needs the Functional Head's countersignature before it is published.">
      <div className="small muted" style={{ marginBottom: 8 }}>Score Lock {when(q.lock_at)} · Functional Head fallback until {when(q.fallback_at)}</div>
      <ul className="todo-list">
        {rows.map((r) => <li key={r.person_id} style={{ display: 'block' }}>
          <div className="row"><span><b>{r.name}</b> <span className="small muted">{r.designation} · you are {r.relation === 'manager' ? 'the manager' : r.relation === 'functional_head' ? 'the Functional Head' : 'Business Excellence'}</span><br />
            {pill(r.status, r.countersign)}{r.self_done && r.status === 'self' && <span className="small muted"> self-evaluation received</span>}{r.m != null && <span className="small"> · <b>{f2(r.m)}</b></span>}
            {(!r.sheet || r.sheet === 'draft') && <span className="pill bad small">no goal sheet</span>}</span>
            <span className="spacer" /><button className="btn sm" aria-expanded={open === r.person_id} onClick={() => setOpen(open === r.person_id ? null : r.person_id)}>{open === r.person_id ? 'Close' : r.role ? 'Score' : r.countersign === 'pending' ? 'Countersign' : 'View'}</button></div>
          {open === r.person_id && <PersonScore person={r.person_id} month={month} onDone={() => { setOpen(null); d.reload(); }} />}
        </li>)}
      </ul>
    </Card>
  );
}

function PersonScore({ person, month, onDone }: { person: string; month: string; onDone: () => void }) {
  const d = useLoad(() => rpc<any>('hrms_score_get', { p_person: person, p_month: month }), [person, month]);
  const [note, setNote] = useState(''); const [err, setErr] = useState<unknown>(null);
  if (d.loading) return <Loading rows={3} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const g = d.data; const s = g.score;
  const act = async (fn: () => Promise<unknown>, ok: string) => { setErr(null); try { await fn(); toast(ok); onDone(); } catch (e) { setErr(e); } };
  if (!g.sheet_status || g.sheet_status === 'draft') return <p className="small muted">No issued goal sheet this quarter — set it in <Link to="/goals">Goal sheets</Link> first.</p>;
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      {s && s.status !== 'self' && <div className="small">KPIs <b>{f2(s.k)}</b> · Attributes <b>{f2(s.att)}</b> · Monthly <b>{f2(s.m)}</b>{s.scored_by ? ` · by ${s.scored_by}` : ''}{s.countersign_note ? ` · ${s.countersign_note}` : ''}</div>}
      {s?.reopened_reason && <div className="banner warn small">{s.reopened_reason}</div>}
      {s && s.status !== 'self' && <Items g={g} kpis={s.kpi_items} attrs={s.attr_items} />}
      {g.can.score && <ScoreForm key={g.can.score} g={g} onDone={onDone} />}
      {g.can.countersign && <div className="banner info stack"><b>Countersign: attributes total {f2(s.att)} (above {g.countersign_above}).</b> Check the evidence IDs above.
        <label className="field small">Note (required to send it back)<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row"><button className="btn primary" onClick={() => act(() => rpc('hrms_countersign', { p_person: person, p_month: month, p_approve: true, p_note: note.trim() || null }), 'Countersigned')}>Countersign</button>
          <button className="btn" disabled={!note.trim()} onClick={() => act(() => rpc('hrms_countersign', { p_person: person, p_month: month, p_approve: false, p_note: note }), 'Sent back to the manager')}>Send back to the manager</button></div></div>}
      {g.can.lock && <div><button className="btn sm" onClick={() => act(() => rpc('hrms_lock', { p_person: person, p_month: month }), 'Published')}>Publish now (before the Score Lock)</button></div>}
      <ErrorBox error={err} />
    </div>
  );
}

function Disputes() {
  const d = useLoad(() => rpc<any[]>('disputes_mine', {}), []);
  const [txt, setTxt] = useState<Record<string, string>>({}); const [err, setErr] = useState<unknown>(null);
  const list = d.data ?? [];
  if (!list.length) return null;
  const act = async (fn: () => Promise<unknown>, ok: string) => { setErr(null); try { await fn(); toast(ok); d.reload(); } catch (e) { setErr(e); } };
  const STAGE: Record<string, string> = { manager: 'with the manager', functional_head: 'with the Functional Head', admin: 'with Business Excellence (appeal)', closed: 'closed' };
  return (
    <Card title="Score reviews">
      <ul className="todo-list">{list.map((x) => (
        <li key={x.id} style={{ display: 'block' }}>
          <div><b>{x.name}</b> · {monLabel(x.month)} · <span className={`pill ${x.stage === 'closed' ? 'ok' : x.overdue ? 'bad' : 'info'} small`}>{STAGE[x.stage]}{x.overdue ? ' — overdue' : ''}</span>{x.stage !== 'closed' && <span className="small muted"> reply by {new Date(x.due + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}</div>
          <div className="small">“{x.reason}”</div>
          {(x.history ?? []).map((h: any, i: number) => <div key={i} className="small muted">{h.by}: {h.outcome === 'corrected' ? 'correct the score — ' : h.outcome === 'upheld' ? 'keep the score — ' : 'took it further — '}{h.note}</div>)}
          {x.stage === 'closed' && <div className="small"><b>Outcome:</b> {x.outcome === 'corrected' ? 'the score is being corrected' : 'the score stays'}</div>}
          {(x.can_answer || x.can_escalate) && <div className="row" style={{ marginTop: 6 }}>
            <input aria-label="Reply" placeholder={x.can_answer ? 'Your reply (required)' : 'Why you still disagree'} value={txt[x.id] ?? ''} onChange={(e) => setTxt({ ...txt, [x.id]: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
            {x.can_answer && <><button className="btn sm" disabled={!(txt[x.id] ?? '').trim()} onClick={() => act(() => rpc('dispute_answer', { p_id: x.id, p_outcome: 'upheld', p_note: txt[x.id] }), 'Reply sent')}>Keep the score</button>
              <button className="btn sm primary" disabled={!(txt[x.id] ?? '').trim()} onClick={() => act(() => rpc('dispute_answer', { p_id: x.id, p_outcome: 'corrected', p_note: txt[x.id] }), 'Score reopened for correction')}>Correct the score</button></>}
            {x.can_escalate && <button className="btn sm" onClick={() => act(() => rpc('dispute_escalate', { p_id: x.id, p_note: txt[x.id] ?? '' }), 'Taken to the next level')}>Take it further</button>}
          </div>}
        </li>))}</ul>
      <ErrorBox error={err} />
    </Card>
  );
}
