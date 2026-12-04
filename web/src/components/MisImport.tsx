import { useMemo, useState } from 'react';
import { misFigures, MisRead, readPointMis, suggestTarget, Target, Unit } from '../lib/pointMis';
import { nice, num } from '../lib/format';
import { Icon } from './Icon';

/** What the file puts into one My day row. */
export type FileFill = { entry: number; closure: number; cancelled: number; buckets: number[]; groups: string[] };

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: not remembered */ } },
};

/** D-159: "Fill from the portal file" in My day. The Point MIS export is read on this phone or computer only; the counts
 *  for the chosen date fill the form, the person checks and changes anything, then sends as usual. */
export function MisImport({ personId, date, targets, onApply }: { personId: string; date: string; targets: Target[]; onApply: (fill: Record<string, FileFill>) => void }) {
  const [file, setFile] = useState<{ name: string; read: MisRead } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState<Unit>(() => store.get(`crux-mis-unit:${personId}`, 'case'));
  const [map, setMap] = useState<Record<string, string>>(() => store.get(`crux-mis-map:${personId}`, {}));

  async function pick(f: File | undefined) {
    if (!f) return;
    setErr(''); setBusy(true); setFile(null);
    try {
      const { read, utils } = await import('xlsx');
      const wb = read(await f.arrayBuffer(), { cellDates: false });
      const ws = wb.Sheets[wb.SheetNames.find((n) => /point|mis/i.test(n)) ?? wb.SheetNames[0]];
      const r = readPointMis(utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null }));
      if (r.missing.length) setErr(`This does not look like the Point MIS export: the columns ${r.missing.join(', ')} were not found. Download the Point MIS from the client portal and choose it again.`);
      else if (!r.points.length) setErr('No rows with a Case ID and Created Date were found in this file.');
      else setFile({ name: f.name, read: r });
    } catch { setErr('This file could not be read. Choose the Excel file (.xlsx or .xls) downloaded from the client portal.'); }
    finally { setBusy(false); }
  }

  const groups = useMemo(() => (file ? misFigures(file.read.points, date, unit) : []), [file, date, unit]);
  const target = (k: string, g: (typeof groups)[number]) => map[k] ?? suggestTarget(g, targets) ?? '';
  const choices = (code: string) => {
    const n = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return [...targets].sort((a, b) => Number(n(b.client).startsWith(n(code).slice(0, 3))) - Number(n(a.client).startsWith(n(code).slice(0, 3))) || a.client.localeCompare(b.client));
  };
  const unresolved = groups.filter((g) => !target(g.key, g));
  const fill = useMemo(() => {
    const out: Record<string, FileFill> = {};
    for (const g of groups) {
      const t = target(g.key, g); if (!t || t === 'skip') continue;
      const x = out[t] ?? { entry: 0, closure: 0, cancelled: 0, buckets: [0, 0, 0, 0, 0, 0], groups: [] };
      x.entry += g.received; x.closure += g.closed; x.cancelled += g.cancelled; x.buckets = x.buckets.map((b, i) => b + g.buckets[i]); x.groups.push(`${g.clientCode} · ${g.place}`);
      out[t] = x;
    }
    return out;
  }, [groups, map, targets]);   // eslint-disable-line react-hooks/exhaustive-deps

  function choose(k: string, v: string) { const m = { ...map, [k]: v }; setMap(m); store.set(`crux-mis-map:${personId}`, m); }
  function setU(u: Unit) { setUnit(u); store.set(`crux-mis-unit:${personId}`, u); }
  const label = (id: string) => { const t = targets.find((x) => x.client_location_id === id); return t ? `${t.client} · ${t.location}` : ''; };
  const n = Object.keys(fill).length;

  return (
    <details className="card mis" open={!!file}>
      <summary style={{ cursor: 'pointer' }}><b><Icon name="file" size={16} /> Fill from the portal file</b> <span className="muted small">— upload the Point MIS and the counts are worked out for you</span></summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>Choose the Point MIS Excel downloaded from the client portal. It is read on this device only — the file and the applicants' details are never uploaded; only the counts go into your form.
          It fills Received, Entry, Closed, Cancelled and pending by age for <b>{nice(date)}</b>. Collections and BOM MSME counts are not in this file — enter those yourself.</p>
        <label className="btn" style={{ alignSelf: 'flex-start' }}>
          {busy ? 'Reading…' : file ? 'Choose another file' : 'Choose the Point MIS file'}
          <input type="file" accept=".xlsx,.xls,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {err && <div className="banner bad small" role="alert">{err}</div>}
        {file && (
          <>
            <div className="small"><b>{file.name}</b>: {num(file.read.points.length)} points in {num(new Set(file.read.points.map((p) => p.clientCode + p.caseId)).size)} cases, created {file.read.dates.from ? nice(file.read.dates.from) : '—'} to {file.read.dates.to ? nice(file.read.dates.to) : '—'}
              {file.read.skipped ? <span className="muted"> · {file.read.skipped} row(s) without a Case ID or Created Date left out</span> : null}
              {file.read.dates.to && file.read.dates.to < date ? <div className="banner warn small" style={{ marginTop: 6 }}>Nothing in this file was created on {nice(date)}, so Received will be 0. If you downloaded it before today's cases came in, download it again.</div> : null}</div>
            <div className="row small" role="radiogroup" aria-label="Count by">
              <span>Count by</span>
              {(['case', 'point'] as const).map((u) => <button key={u} role="radio" aria-checked={unit === u} className={`chip${unit === u ? ' on' : ''}`} onClick={() => setU(u)}>{u === 'case' ? 'Cases (one Case ID)' : 'Points (each verification)'}</button>)}
            </div>
            <ul className="mis-list">
              {groups.map((g) => { const t = target(g.key, g); return (
                <li key={g.key} className={!t ? 'need-row' : ''}>
                  <div><b>{g.clientCode}</b> · {g.place}{g.branches.length > 1 || (g.branches[0] && g.branches[0] !== g.place) ? <div className="small muted">{g.branches.slice(0, 3).join(', ')}{g.branches.length > 3 ? ` +${g.branches.length - 3} more` : ''}</div> : null}</div>
                  <div className="small">Received <b>{num(g.received)}</b> · Closed <b>{num(g.closed)}</b> · Cancelled <b>{num(g.cancelled)}</b> · Pending <b>{num(g.pending)}</b>
                    <span className="muted"> ({['0–1', '1–2', '2–4', '4–7', '7–15', '15+'].map((l, i) => (g.buckets[i] ? `${l} d: ${g.buckets[i]}` : '')).filter(Boolean).join(', ') || 'none'})</span></div>
                  <label className="field small">Goes to My day row
                    <select value={t} onChange={(e) => choose(g.key, e.target.value)}>
                      <option value="">Choose…</option>
                      {choices(g.clientCode).map((x) => <option key={x.client_location_id} value={x.client_location_id}>{x.client} · {x.location}</option>)}
                      <option value="skip">Leave out</option></select></label>
                </li>); })}
            </ul>
            {unresolved.length > 0 && <div className="banner warn small">Choose the My day row for {unresolved.length} line{unresolved.length === 1 ? '' : 's'} (or “Leave out”). Your choices are remembered on this device for next time.</div>}
            {n > 0 && <div className="small">Will fill: {Object.entries(fill).map(([id, f]) => `${label(id)} (R ${f.entry} · C ${f.closure} · X ${f.cancelled} · pending ${f.buckets.reduce((a, b) => a + b, 0)})`).join('; ')}.
              <span className="muted"> Entry is set equal to Received (everything in the portal file is already entered there). Rows not in the file are not changed.</span></div>}
            <div className="row">
              <button className="btn primary" disabled={!n || unresolved.length > 0} onClick={() => { onApply(fill); setFile(null); }}>Fill {n || ''} row{n === 1 ? '' : 's'} in My day</button>
              <button className="btn" onClick={() => setFile(null)}>Cancel</button>
            </div>
          </>)}
      </div>
    </details>
  );
}
