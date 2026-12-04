import { useEffect, useState } from 'react';
import { Me, rpc } from '../lib/api';
import { Card, ErrorBox, Loading, useLoad } from '../components/ui';
import { toast } from '../components/Toast';
import { HelpTip } from '../components/HelpTip';

/** D-161: the quarterly goal sheet — KPIs with the quarter's target and three monthly milestones, and two personal-growth
 *  milestones. The manager sets and issues it, the person acknowledges it, and it locks at the end of day 10 of the quarter. */
const qLabel = (q: string) => { const d = new Date(q + 'T00:00:00'); const e = new Date(d.getFullYear(), d.getMonth() + 2, 1);
  return `${d.toLocaleDateString('en-IN', { month: 'short' })}–${e.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`; };
const qStart = (iso: string) => { const d = new Date(iso + 'T00:00:00'); return `${d.getFullYear()}-${String(Math.floor(d.getMonth() / 3) * 3 + 1).padStart(2, '0')}-01`; };
const addQ = (q: string, n: number) => { const d = new Date(q + 'T00:00:00'); const x = new Date(d.getFullYear(), d.getMonth() + 3 * n, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-01`; };
const monthsOf = (q: string) => [0, 1, 2].map((i) => { const d = new Date(q + 'T00:00:00'); return new Date(d.getFullYear(), d.getMonth() + i, 1).toLocaleDateString('en-IN', { month: 'short' }); });
const STATUS: Record<string, [string, string]> = { none: ['bad', 'not started'], draft: ['warn', 'draft'], issued: ['info', 'issued'], locked: ['ok', 'locked'] };
export const statusPill = (s: string) => { const [k, t] = STATUS[s] ?? ['neutral', s]; return <span className={`pill ${k} small`}>{t}</span>; };

export default function Goals({ me }: { me: Me }) {
  const meta = useLoad(() => rpc<any>('hrms_queue', {}), []);
  const [q, setQ] = useState<string | null>(null);
  useEffect(() => { if (meta.data && !q) { const t = meta.data.today > meta.data.hrms_from ? meta.data.today : meta.data.hrms_from; setQ(qStart(t)); } }, [meta.data]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (meta.loading || !q) return <Loading rows={3} />;
  if (meta.error) return <ErrorBox error={meta.error} retry={meta.reload} />;
  return (
    <div className="stack">
      <div className="topbar"><div><div className="h1row"><h1>Goal sheets</h1><HelpTip text="Each quarter your manager sets 3 to 5 KPIs with a target and a milestone for each month, and two personal-growth milestones. You read and acknowledge it; it locks at the end of day 10 of the quarter. Every month is scored against that month's milestone." /></div>
        <div className="small muted">Monthly score = 75% KPIs + 25% attributes, against the locked goal sheet. New scoring starts with {qLabel(qStart(meta.data.hrms_from))}.</div></div>
        <div className="row"><button className="btn sm" aria-label="Previous quarter" onClick={() => setQ(addQ(q, -1))}>‹</button><b>{qLabel(q)}</b><button className="btn sm" aria-label="Next quarter" onClick={() => setQ(addQ(q, 1))}>›</button></div>
      </div>
      <MySheet me={me} q={q} />
      <TeamSheets q={q} />
    </div>
  );
}

function SheetView({ s, q }: { s: any; q: string }) {
  const m = monthsOf(q);
  return (
    <div className="stack">
      <div className="tablewrap" tabIndex={0}><table className="small"><thead><tr><th>KPI</th><th className="num">Quarter target</th><th className="num">{m[0]}</th><th className="num">{m[1]}</th><th className="num">{m[2]}</th><th>Basis</th></tr></thead>
        <tbody>{s.kpis.map((k: any) => <tr key={k.id}><td><b>{k.name}</b>{k.observation && <span className="pill neutral small"> observation — no weight</span>}<div className="muted">{k.higher_better ? 'higher is better' : 'lower is better'}{k.unit ? ` · ${k.unit}` : ''}</div></td>
          <td className="num">{k.target}</td><td className="num">{k.m1}</td><td className="num">{k.m2}</td><td className="num">{k.m3}</td><td>{k.basis ?? '—'}</td></tr>)}</tbody></table></div>
      {s.growth.map((g: any) => <div key={g.code} className="small"><b>{g.code === 'A-4' ? 'A-4 Personal growth — capability' : 'A-5 Personal growth — institutional build'}:</b> {g.milestone} <span className="muted">· done when: {g.completion}</span></div>)}
      {s.revision > 0 && <div className="small muted">Revised {s.revision} time{s.revision === 1 ? '' : 's'}: {s.revised_note}</div>}
    </div>
  );
}

function MySheet({ me, q }: { me: Me; q: string }) {
  const d = useLoad(() => rpc<any>('goal_sheet_get', { p_person: me.person_id, p_quarter: q }), [q]);
  const [note, setNote] = useState(''); const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  if (d.loading) return <Card title="My goal sheet"><Loading rows={2} /></Card>;
  if (d.error) return <Card title="My goal sheet"><ErrorBox error={d.error} retry={d.reload} /></Card>;
  const s = d.data.sheet;
  if (!s || s.status === 'draft') return <Card title="My goal sheet"><p className="muted" style={{ margin: 0 }}>Your manager has not issued your goal sheet for {qLabel(q)} yet. You will get a notification when it is ready.</p></Card>;
  async function ack() { setBusy(true); setErr(null); try { await rpc('goal_sheet_ack', { p_quarter: q, p_note: note.trim() || null }); toast('Goal sheet acknowledged'); d.reload(); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (
    <Card title={<span>My goal sheet {statusPill(s.status)}</span> as any}>
      <div className="stack">
        <div className="small muted">Issued by {s.issued_by ?? 'your manager'}{s.defaulted ? ' · standard sheet (none was issued by day 10)' : ''} · locks {new Date(d.data.lock_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div>
        <SheetView s={s} q={q} />
        {s.ack_at ? <div className="small"><span className="pill ok small">acknowledged</span> {new Date(s.ack_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{s.ack_note ? ` — “${s.ack_note}”` : ''}</div> : (
          <div className="banner info stack"><b>Please read your goal sheet and acknowledge it.</b>
            <label className="field small">Comment for your manager (optional)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <ErrorBox error={err} /><div><button className="btn primary" disabled={busy} onClick={ack}>I have read my goal sheet</button></div></div>)}
      </div>
    </Card>
  );
}

function TeamSheets({ q }: { q: string }) {
  const d = useLoad(() => rpc<any[]>('goal_sheets_team', { p_quarter: q }), [q]);
  const [open, setOpen] = useState<string | null>(null);
  if (d.loading) return <Loading rows={2} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const rows = d.data ?? [];
  if (!rows.length) return null;
  return (
    <Card title="My team's goal sheets" help="Set 3 to 5 KPIs from the person's scorecard (more can be added as observation, with no weight), the quarter's target with a milestone for each month, and the two personal-growth milestones. Issue it before day 10; it locks then. Until the quarter midpoint, a change needs a reason and only moves later months.">
      <ul className="todo-list">
        {rows.map((r) => <li key={r.person_id} style={{ display: 'block' }}>
          <div className="row"><span><b>{r.name}</b> <span className="small muted">{r.designation}</span><br />{statusPill(r.status)}{r.ack_at && <span className="pill ok small">acknowledged</span>}{r.defaulted && <span className="pill neutral small">standard</span>}
            <span className="small muted"> {r.status === 'none' ? `${r.suggested} KPI${r.suggested === 1 ? '' : 's'} on their scorecard` : `${r.kpis} scored KPIs`}</span></span>
            <span className="spacer" /><button className="btn sm" aria-expanded={open === r.person_id} onClick={() => setOpen(open === r.person_id ? null : r.person_id)}>{open === r.person_id ? 'Close' : r.status === 'none' ? 'Set goals' : 'Open'}</button></div>
          {open === r.person_id && <GoalEditor person={r.person_id} q={q} onDone={d.reload} />}
        </li>)}
      </ul>
    </Card>
  );
}

type Row = { kpi_id: string; name: string; unit?: string; higher_better: boolean; target: string; basis: string; m1: string; m2: string; m3: string; observation: boolean; id?: string };
const toRow = (k: any): Row => ({ kpi_id: k.kpi_id, name: k.name, unit: k.unit, higher_better: k.higher_better, target: String(k.target ?? ''), basis: k.basis ?? '', m1: String(k.m1 ?? ''), m2: String(k.m2 ?? ''), m3: String(k.m3 ?? ''), observation: !!k.observation, id: k.id });

function GoalEditor({ person, q, onDone }: { person: string; q: string; onDone: () => void }) {
  const d = useLoad(() => rpc<any>('goal_sheet_get', { p_person: person, p_quarter: q }), [person, q]);
  if (d.loading) return <Loading rows={3} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  return <GoalEditorBody g={d.data} q={q} onDone={() => { d.reload(); onDone(); }} />;
}

function GoalEditorBody({ g, q, onDone }: { g: any; q: string; onDone: () => void }) {
  const s = g.sheet; const locked = s?.status === 'locked';
  const [rows, setRows] = useState<Row[]>(() => (s ? s.kpis : g.suggested ?? []).map(toRow));
  const gr = (c: string) => s?.growth?.find((x: any) => x.code === c) ?? {};
  const [growth, setGrowth] = useState<Record<string, { milestone: string; completion: string }>>(() => ({ 'A-4': { milestone: gr('A-4').milestone ?? '', completion: gr('A-4').completion ?? '' }, 'A-5': { milestone: gr('A-5').milestone ?? '', completion: gr('A-5').completion ?? '' } }));
  const [note, setNote] = useState(''); const [add, setAdd] = useState(''); const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  const m = monthsOf(q);
  // after the lock, months already under way are fixed (PD-07)
  const today = new Date(g.today + 'T00:00:00'), q0 = new Date(q + 'T00:00:00');
  const under = locked ? today.getMonth() - q0.getMonth() + 12 * (today.getFullYear() - q0.getFullYear()) + 1 : 0;
  const scored = rows.filter((r) => !r.observation).length;
  const set = (i: number, k: keyof Row, v: any) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const payload = () => rows.map((r) => ({ kpi_id: r.kpi_id, higher_better: r.higher_better, target: Number(r.target), basis: r.basis, m1: Number(r.m1), m2: Number(r.m2), m3: Number(r.m3), observation: r.observation }));
  async function save(issue: boolean) {
    setBusy(true); setErr(null);
    try {
      await rpc('goal_sheet_save', { p_person: g.person_id, p_quarter: q, p_kpis: payload(), p_growth: Object.entries(growth).map(([code, v]) => ({ code, ...v })), p_note: note.trim() || null });
      if (issue) await rpc('goal_sheet_issue', { p_person: g.person_id, p_quarter: q });
      toast(issue ? `Goal sheet issued to ${g.name} — they are told` : locked ? 'Goal sheet revised' : 'Goal sheet saved as draft');
      onDone();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  const num = (i: number, k: 'target' | 'm1' | 'm2' | 'm3', l: string, dis = false) => <label className="field small"><span>{l}</span>
    <input type="number" inputMode="decimal" min={0} step="any" disabled={!g.can_edit || dis} value={rows[i][k]} onChange={(e) => set(i, k, e.target.value)} aria-label={`${l} for ${rows[i].name}`} /></label>;
  return (
    <div className="stack panel" style={{ marginTop: 10 }}>
      {locked && <div className="banner info small">Locked{s.defaulted ? ' (standard sheet)' : ''}. {g.can_edit ? `Until ${new Date(g.midpoint).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} you can change targets and the milestones of later months, with a reason.` : 'It can no longer be changed this quarter.'}</div>}
      {rows.length === 0 && <p className="small muted">No KPIs on this person's scorecard. Add 3 to 5 below.</p>}
      {rows.map((r, i) => (
        <div key={r.kpi_id} className="goal-kpi">
          <div className="row"><b>{r.name}</b><span className="small muted">{r.higher_better ? 'higher is better' : 'lower is better'}{r.unit ? ` · ${r.unit}` : ''}</span><span className="spacer" />
            {!locked && g.can_edit && <><label className="small row" style={{ gap: 4 }}><input type="checkbox" checked={r.observation} onChange={(e) => set(i, 'observation', e.target.checked)} /> observation (no weight)</label>
              <button className="btn sm ghost" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={`Remove ${r.name}`}>Remove</button></>}</div>
          <div className="goal-nums">{num(i, 'target', 'Quarter target')}{num(i, 'm1', `${m[0]} milestone`, under >= 1)}{num(i, 'm2', `${m[1]} milestone`, under >= 2)}{num(i, 'm3', `${m[2]} milestone`, under >= 3)}
            <label className="field small" style={{ flex: 2 }}><span>Basis of the target</span><input disabled={!g.can_edit} value={r.basis} onChange={(e) => set(i, 'basis', e.target.value)} placeholder="e.g. last four quarters' average +10%" /></label></div>
        </div>))}
      {!locked && g.can_edit && g.catalogue && <div className="row"><select aria-label="Add a KPI" value={add} onChange={(e) => setAdd(e.target.value)} style={{ maxWidth: 360 }}><option value="">Add a KPI…</option>
        {g.catalogue.filter((c: any) => !rows.some((r) => r.kpi_id === c.kpi_id)).map((c: any) => <option key={c.kpi_id} value={c.kpi_id}>{c.department} · {c.name}</option>)}</select>
        <button className="btn sm" disabled={!add} onClick={() => { const c = g.catalogue.find((x: any) => x.kpi_id === add); setRows((rs) => [...rs, toRow({ ...c, target: '', m1: '', m2: '', m3: '', basis: '', observation: rs.filter((x) => !x.observation).length >= 5 })]); setAdd(''); }}>Add</button></div>}
      <div className={`small ${scored < 3 || scored > 5 ? 'bad-text' : 'muted'}`}>{scored} scored KPI{scored === 1 ? '' : 's'} (3 to 5 needed) — each carries {scored ? (10 / scored).toFixed(2) : '—'} of the 10 KPI points.</div>
      <div className="grid two">
        {(['A-4', 'A-5'] as const).map((c) => <div key={c} className="stack" style={{ gap: 6 }}>
          <b className="small">{c === 'A-4' ? 'A-4 Personal growth — capability' : 'A-5 Personal growth — institutional build'}</b>
          <label className="field small"><span>Milestone this quarter</span><input disabled={!g.can_edit || locked} value={growth[c].milestone} onChange={(e) => setGrowth({ ...growth, [c]: { ...growth[c], milestone: e.target.value } })}
            placeholder={c === 'A-4' ? 'e.g. pass module 2 of the audit certification' : 'e.g. publish the TAT checklist used by two branches'} /></label>
          <label className="field small"><span>Done when (verifiable)</span><input disabled={!g.can_edit || locked} value={growth[c].completion} onChange={(e) => setGrowth({ ...growth, [c]: { ...growth[c], completion: e.target.value } })} placeholder="e.g. certificate ID; adoption sign-off" /></label>
        </div>)}
      </div>
      {locked && g.can_edit && <label className="field small">Reason for the change (required)<input value={note} onChange={(e) => setNote(e.target.value)} /></label>}
      <ErrorBox error={err} />
      {g.can_edit && <div className="row">
        {!locked && <button className="btn" disabled={busy} onClick={() => save(false)}>Save draft</button>}
        {!locked && <button className="btn primary" disabled={busy || scored < 3 || scored > 5} onClick={() => save(true)}>{s?.status === 'issued' ? 'Save and re-issue' : 'Issue to the person'}</button>}
        {locked && <button className="btn primary" disabled={busy || !note.trim()} onClick={() => save(false)}>Save the change</button>}
      </div>}
    </div>
  );
}
