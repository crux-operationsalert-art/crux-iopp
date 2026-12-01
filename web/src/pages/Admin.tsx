import { HelpTip } from '../components/HelpTip';
import { FormEvent, Fragment, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { authFn, errText, has, Me, paused, rpc, sb, select, TRAINING } from '../lib/api';
import { label, money, time } from '../lib/format';
import { ROLE_NAMES } from '../lib/messages';
import { Card, Empty, ErrorBox, Kpi, Loading, Tabs, useLoad } from '../components/ui';
import { ActivationBanner } from '../components/Onboarding';
import { KpiAdmin } from '../components/KpiAdmin';
import { AccessCard } from '../components/AccessCard';
import { ClientPicker } from '../components/ClientPicker';
import { BulkUpload } from './BulkUpload';
import { SendAlert } from './Notifications';
import { Icon } from '../components/Icon';
import { DesignationInput } from '../components/Designation';
import TeamPeople, { type P } from './TeamPeople';
export { ActivationBanner };

type Section = 'functions' | 'api' | 'people' | 'usage' | 'kpis' | 'access' | 'locations' | 'clients' | 'targets' | 'upload' | 'reopen' | 'close' | 'policy' | 'settings' | 'log';
const SECTIONS: [Section, string, string][] = [
  ['api', 'Data feed (API)', 'A read-only link and keys for other systems, such as a dashboard, to copy the performance figures'],
  ['functions', 'Pause or resume functions', 'Switch chat or tasks off for everyone (and back on) — nothing is deleted'],
  ['people', 'People', 'Add people, change roles, who they report to, the locations they head and the clients they work on'],
  ['usage', 'App usage report', 'How much the team uses CRUX, by person and by hour — view and download to share'],
  ['kpis', 'KPIs', 'The KPI library (add and edit), who holds which KPIs and attributes, and department roll-ups'],
  ['access', 'Who sees what', 'Per role: which pages, and whose daily figures, tasks, scores and KPIs can be opened'],
  ['locations', 'Locations & heads', 'Zones, locations, the Zonal Manager and Branch Manager / BA for each location (also per client)'],
  ['clients', 'Clients & rates', 'Clients, which client is served at which location, per-case rates'],
  ['targets', 'Monthly targets', 'Target cases per location and client for each month'],
  ['upload', 'Bulk upload', 'Load many rows at once from Excel'],
  ['reopen', 'Reopen days', 'Let people or whole locations correct closed days (several dates at once) or a locked target month'],
  ['close', 'Month close & backup', 'Checklist before closing a month, close it, download a full backup'],
  ['policy', 'Holidays', 'National and regional holidays — they are not working days'],
  ['settings', 'Settings', 'Working hours, reporting deadline, target lock, report email'],
  ['log', 'Activity log', 'Who changed what, and when'],
];

const GROUPS: [string, string[]][] = [['People', ['people', 'policy']], ['Performance', ['kpis', 'targets']],
  ['Business set-up', ['locations', 'clients', 'upload', 'reopen']], ['Control', ['functions', 'access', 'api', 'usage', 'close', 'settings', 'log']]];

export default function Admin({ me }: { me: Me }) {
  const isAdmin = has(me, 'admin');
  const hr = has(me, 'hr_admin');
  const list0 = SECTIONS.filter(([k]) => isAdmin || (hr && ['people', 'compliance', 'doccheck', 'letters', 'quality', 'usage', 'kpis', 'locations', 'upload', 'policy'].includes(k)) || k === 'log')
    .filter(([k]) => !(me.hidden_pages ?? []).includes('adm_' + k));
  const [sp, setSp] = useSearchParams();
  const sec = sp.get('s') as Section | null;
  const setSec = (k: Section | null) => setSp(k ? { s: k } : {}, { replace: false });
  // shown in the order the work is done, under four headings
  const list = GROUPS.flatMap(([, ks]) => ks.map((k) => list0.find(([x]) => x === k)).filter(Boolean)) as typeof list0;
  const grouped = GROUPS.map(([g, ks]) => [g, list.filter(([k]) => ks.includes(k))] as const).filter(([, v]) => v.length);
  if (!list.length) return <div className="stack"><h1>Admin</h1><div className="banner neutral">The Admin sections are turned off for your role. Ask Admin if you need one of them.</div></div>;
  // the landing page: every section as a tile, under its heading (D-148)
  if ((!sec || !list.some(([k]) => k === sec)) && list.length > 1) return (
    <div className="stack">
      <div className="topbar"><div><div className="h1row"><h1>Admin</h1><HelpTip k="Admin" /></div><div className="muted">Every change is recorded in the activity log with who made it and when.</div></div>
        {!TRAINING && has(me, 'admin') && <a className="btn" href="./?training#/" target="_blank" rel="noopener">Open training mode</a>}</div>
      {grouped.map(([g, v]) => <section key={g} className="stack" style={{ gap: 8 }}><h2 style={{ margin: '6px 0 0' }}>{g}</h2>
        <div className="tiles">{v.map(([k, l, d]) => <button key={k} className="tile" onClick={() => setSec(k)}><b>{l}</b><span className="small muted">{d}</span></button>)}</div></section>)}
    </div>
  );
  const cur = list.find(([k]) => k === sec) ?? list[0];
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {list.length > 1 && <button className="btn sm ghost" onClick={() => setSec(null)} aria-label="All Admin sections"><Icon name="back" size={16} /> Admin</button>}
        <div style={{ flex: 1, minWidth: 0 }}><h1 style={{ margin: 0 }}>{cur[1]}</h1><div className="small muted">{cur[2]}</div></div>
        {list.length > 1 && <select style={{ width: 230 }} value={cur[0]} onChange={(e) => setSec(e.target.value as Section)} aria-label="Go to another Admin section">{grouped.map(([g, v]) => <optgroup key={g} label={g}>{v.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>)}</select>}
      </div>
      {cur[0] === 'functions' && <Functions />}
      {cur[0] === 'api' && <ApiAccess />}
      {cur[0] === 'people' && <PeopleAdmin me={me} />}
      {cur[0] === 'usage' && <UsageReport />}
      {cur[0] === 'kpis' && <KpiAdmin me={me} />}
      {cur[0] === 'access' && <AccessCard />}
      {cur[0] === 'locations' && <LocationsAdmin me={me} />}
      {cur[0] === 'clients' && <ClientsAdmin />}
      {cur[0] === 'targets' && <TargetsAdmin me={me} />}
      {cur[0] === 'upload' && <BulkUpload me={me} />}
      {cur[0] === 'reopen' && <Reopen me={me} />}
      {cur[0] === 'close' && <MonthClose me={me} />}
      {cur[0] === 'policy' && <Policies />}
      {cur[0] === 'settings' && <SettingsForm />}
      {cur[0] === 'log' && <Audit />}
    </div>
  );
}

function ClientsAdmin() {
  const [t, setT] = useState<'clients' | 'services' | 'rates' | 'types'>('clients');
  return (
    <div className="stack">
      <Tabs tabs={[['clients', 'Clients'], ['services', 'Client at location'], ['rates', 'Per-case rates'], ['types', 'Own / partner branch']]} value={t} onChange={setT} />
      {t === 'clients' && <ClientsList />}
      {t === 'services' && <Services />}
      {t === 'rates' && <Rates />}
      {t === 'types' && <BranchTypes />}
    </div>
  );
}

const HEAD = { zonal_manager: 'Zonal Manager', branch_head: 'Branch Manager / BA' } as Record<string, string>;
const yesterday = (d: string) => { const x = new Date(d + 'T12:00:00+05:30'); x.setDate(x.getDate() - 1); return x.toISOString().slice(0, 10); };
const lowerOf = (r: string) => /^[\[(]([^,]*)/.exec(r ?? '')?.[1] ?? '';

function PeopleAdmin({ me }: { me: Me }) {
  const [edit, setEdit] = useState<P | null>(null);
  const [n, setN] = useState(0);
  if (edit) return <PersonEditor me={me} p={edit} onClose={() => { setEdit(null); setN(n + 1); }} />;
  return <TeamPeople key={n} me={me} onEdit={(p) => { setEdit(p); window.scrollTo(0, 0); }} />;
}

function PersonEditor({ me, p, onClose }: { me: Me; p: P; onClose: () => void }) {
  const d = useLoad(async () => ({
    person: (await select('persons', 'id,full_name,mobile,personal_email,designation,resource_type,status', (b) => b.eq('id', p.person_id)))[0],
    roles: await select('role_assignments', 'id,role,valid,zones(name),branches(name)', (b) => b.eq('person_id', p.person_id).order('created_at')),
    lines: await select('reporting_lines', 'id,function,valid,manager_id', (b) => b.eq('person_id', p.person_id).order('created_at')),
    heads: await select('location_heads', 'id,head_role,valid,branches(name),clients(name)', (b) => b.eq('person_id', p.person_id).order('created_at')),
    people: await select('persons', 'id,full_name,designation', (b) => b.neq('status', 'exited').order('full_name')),
    branches: await select('branches', 'id,name', (b) => b.eq('active', true).order('name')),
    clients: await select('clients', 'id,name', (b) => b.eq('active', true).order('name')),
  }), [p.person_id]);
  const [f, setF] = useState<any>(null);
  const [role, setRole] = useState('');
  const [mgr, setMgr] = useState('');
  const [h, setH] = useState({ branch: '', role: 'branch_head', client: '' });
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState('');
  const [act, setAct] = useState<any>(null);
  const today = me.today;
  const active = (r: string) => { const m = /^[\[(]([^,]*),([^)\]]*)/.exec(r ?? ''); return !!m && (!m[1] || m[1] <= today) && (!m[2] || today < m[2]); };
  const run = async (fn: () => Promise<unknown>, msg: string) => { setErr(null); setOk(''); try { await fn(); setOk(msg); d.reload(); } catch (e) { setErr(e); } };
  if (d.loading) return <Loading rows={5} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const x = d.data!;
  const pf = f ?? x.person;
  const name = (id: string) => x.people.find((q: any) => q.id === id)?.full_name ?? '—';
  const curLine = x.lines.find((l: any) => l.function === 'operations' && active(l.valid));
  const endRow = (table: string, row: any, reason: string) => rpc('end_assignment', { p_table: table, p_id: row.id,
    p_last_day: lowerOf(row.valid) >= today ? today : yesterday(today), p_reason: reason });
  return (
    <div className="stack">
      <div className="row"><button className="btn" onClick={onClose}>‹ Back to people</button><h2 style={{ margin: 0 }}>{x.person.full_name}</h2>
        <span className={`pill ${x.person.status === 'active' ? 'ok' : 'warn'}`}>{x.person.status === 'invited' ? 'Not activated' : label(x.person.status)}</span></div>
      {act && <ActivationBanner a={act} sender={me.full_name} role={act.role} reset={act.reset} onClose={() => setAct(null)} />}
      <ErrorBox error={err} />{ok && <div className="banner ok" role="status">{ok}</div>}
      <div className="grid two">
        <Card title="Details">
          <form className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); run(async () => {
            const { error } = await sb.from('persons').update({ full_name: pf.full_name, mobile: pf.mobile || null, personal_email: pf.personal_email || null,
              designation: pf.designation || null, resource_type: pf.resource_type }).eq('id', p.person_id);
            if (error) throw error; setF(null); }, 'Details saved. If the mobile changed, send a new activation code.'); }}>
            <label className="field">Full name<input value={pf.full_name ?? ''} onChange={(e) => setF({ ...pf, full_name: e.target.value })} /></label>
            <label className="field">Mobile (login ID)<input value={pf.mobile ?? ''} onChange={(e) => setF({ ...pf, mobile: e.target.value.replace(/\D/g, '') })} /></label>
            <label className="field">Email<input value={pf.personal_email ?? ''} onChange={(e) => setF({ ...pf, personal_email: e.target.value })} /></label>
            <label className="field">Designation (required)<DesignationInput value={pf.designation ?? ''} onChange={(v) => setF({ ...pf, designation: v })} />
              <span className="small muted">Pick from the approved list as you type, so levels and letters stay consistent.</span></label>
            <label className="field">Type<select value={pf.resource_type} onChange={(e) => setF({ ...pf, resource_type: e.target.value })}><option value="own_employee">CRUX employee</option><option value="partner">Partner / Business Associate</option></select></label>
            <div className="row"><button className="btn primary" disabled={!f}>Save details</button>
              <button type="button" className="btn" onClick={async () => { try { setAct({ ...(await rpc('issue_activation', { p_person: p.person_id })), role: p.roles[0], reset: x.person.status !== 'invited' }); } catch (e) { setErr(e); } }}>
                {x.person.status === 'invited' ? 'Onboarding message' : 'New activation code'}</button>
              {x.person.status !== 'exited' && <button type="button" className="btn danger" onClick={async () => { const r = window.prompt(`Reason for deactivating ${x.person.full_name}`); if (!r) return;
                run(async () => { await rpc('deactivate_person', { p_person: p.person_id, p_last_day: today, p_reason: r }); await authFn({ action: 'suspend', person_id: p.person_id }); }, 'Deactivated and signed out.'); }}>Deactivate</button>}</div>
          </form>
        </Card>
        <Card title="Roles">
          <div className="stack">
            <table><tbody>{x.roles.filter((r: any) => active(r.valid)).map((r: any) => (
              <tr key={r.id}><td><b>{ROLE_NAMES[r.role] ?? label(r.role)}</b><div className="small muted">since {lowerOf(r.valid)}{r.zones?.name ? ` · ${r.zones.name}` : ''}{r.branches?.name ? ` · ${r.branches.name}` : ''}</div></td>
                <td><button className="btn sm" onClick={() => run(() => endRow('role_assignments', r, 'role removed by admin'), 'Role ended.')}>Remove</button></td></tr>))}</tbody></table>
            <div className="row"><select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Add role"><option value="">Add a role…</option>
              {Object.entries(ROLE_NAMES).filter(([k]) => !x.roles.some((r: any) => r.role === k && active(r.valid))).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <button className="btn" disabled={!role} onClick={() => run(async () => { const { error } = await sb.from('role_assignments').insert({ person_id: p.person_id, role, valid: `[${today},)`, reason: 'added by admin' }); if (error) throw error; setRole(''); }, 'Role added.')}>Add</button></div>
            <p className="small muted">One person can hold several roles — e.g. Operations Head and Zonal Manager. Which locations they look after is set under "Locations they head".</p>
          </div>
        </Card>
        <Card title="Reports to">
          <div className="stack">
            <div>{curLine ? <><b>{name(curLine.manager_id)}</b> <span className="small muted">since {lowerOf(curLine.valid)}</span></> : <span className="muted">Nobody (top of the tree)</span>}</div>
            <div className="row"><select value={mgr} onChange={(e) => setMgr(e.target.value)} aria-label="New manager"><option value="">Change to…</option>
              {x.people.filter((q: any) => q.id !== p.person_id).map((q: any) => <option key={q.id} value={q.id}>{q.full_name}</option>)}</select>
              <button className="btn" disabled={!mgr} onClick={() => run(async () => {
                if (curLine && lowerOf(curLine.valid) >= today) { const { error } = await sb.from('reporting_lines').update({ manager_id: mgr }).eq('id', curLine.id); if (error) throw error; }
                else { if (curLine) await endRow('reporting_lines', curLine, 'manager changed by admin');
                  const { error } = await sb.from('reporting_lines').insert({ person_id: p.person_id, manager_id: mgr, function: 'operations', valid: `[${today},)`, reason: 'manager changed by admin' }); if (error) throw error; }
                setMgr(''); }, 'Manager changed from today. Past figures stay with the previous manager.')}>Save</button></div>
            <p className="small muted">The change applies from today; history is kept.</p>
          </div>
        </Card>
        <AssistantProduct me={me} personId={p.person_id} people={x.people} clients={x.clients} roles={x.roles.filter((r: any) => active(r.valid)).map((r: any) => r.role)} onChange={d.reload} />
        <Card title="Locations they head">
          <div className="stack">
            {x.heads.filter((r: any) => active(r.valid)).length === 0 ? <Empty>None.</Empty> :
              <table><tbody>{x.heads.filter((r: any) => active(r.valid)).map((r: any) => (
                <tr key={r.id}><td><b>{r.branches?.name}</b><div className="small muted">{HEAD[r.head_role]} · {r.clients?.name ?? 'all clients'} · since {lowerOf(r.valid)}</div></td>
                  <td><button className="btn sm" onClick={() => run(() => rpc('end_location_head', { p_id: r.id, p_last_day: lowerOf(r.valid) >= today ? today : yesterday(today), p_reason: 'removed by admin' }), 'Ended.')}>Remove</button></td></tr>))}</tbody></table>}
            <div className="grid two">
              <select value={h.branch} onChange={(e) => setH({ ...h, branch: e.target.value })} aria-label="Location"><option value="">Location…</option>{x.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              <select value={h.role} onChange={(e) => setH({ ...h, role: e.target.value })} aria-label="As"><option value="branch_head">as Branch Manager / BA</option><option value="zonal_manager">as Zonal Manager</option></select>
              <select value={h.client} onChange={(e) => setH({ ...h, client: e.target.value })} aria-label="Client"><option value="">for all clients</option>{x.clients.map((c: any) => <option key={c.id} value={c.id}>only {c.name}</option>)}</select>
              <button className="btn" disabled={!h.branch} onClick={() => run(async () => { await rpc('set_location_head', { p_branch: h.branch, p_person: p.person_id, p_role: h.role, p_client: h.client || null, p_reason: 'set by admin' }); setH({ branch: '', role: 'branch_head', client: '' }); }, 'Saved. Any previous head for that location (and client) ends yesterday.')}>Add</button>
            </div>
            <p className="small muted">The Zonal Manager of a location sees it in the Zonal Tracker and stakeholder totals. A head "for only one client" covers that client at a shared location.</p>
          </div>
        </Card>
      </div>
      <Card title="Clients they work on (appear in their My day)"><ClientPicker person={p.person_id} personName={x.person.full_name.split(' ')[0]} /></Card>
    </div>
  );
}

function LocationsAdmin({ me }: { me: Me }) {
  const d = useLoad(async () => ({
    branches: await select('branches', 'id,code,name,branch_type,type_confirmed,branch_zones(valid,zone_id,zones(name,region))', (b) => b.eq('active', true).order('name')),
    heads: await select('location_heads', 'id,branch_id,head_role,valid,person_id,persons!location_heads_person_id_fkey(full_name),clients(name)'),
    zones: await select('zones', 'id,name,region', (b) => b.order('name')),
    people: await select('persons', 'id,full_name', (b) => b.neq('status', 'exited').order('full_name')),
    services: await select('client_locations', 'id,branch_id,valid,clients(name)'),
    clients: await select('clients', 'id,name', (b) => b.eq('active', true).order('name')),
  }), []);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [nl, setNl] = useState({ name: '', zone: '', type: 'partner' });
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState('');
  const today = me.today;
  const active = (r: string) => { const m = /^[\[(]([^,]*),([^)\]]*)/.exec(r ?? ''); return !!m && (!m[1] || m[1] <= today) && (!m[2] || today < m[2]); };
  const run = async (fn: () => Promise<unknown>, msg: string) => { setErr(null); setOk(''); try { await fn(); setOk(msg); d.reload(); } catch (e) { setErr(e); } };
  const rows = useMemo(() => (d.data?.branches ?? []).map((b: any) => {
    const bz = (b.branch_zones ?? []).find((z: any) => active(z.valid));
    const hs = (d.data!.heads ?? []).filter((h: any) => h.branch_id === b.id && active(h.valid));
    return { ...b, zone: bz?.zones?.name ?? '—', region: bz?.zones?.region ?? '', zm: hs.find((h: any) => h.head_role === 'zonal_manager' && !h.clients),
      heads: hs.filter((h: any) => h.head_role === 'branch_head'), clients: (d.data!.services ?? []).filter((s: any) => s.branch_id === b.id && active(s.valid)).map((s: any) => s.clients?.name) };
  }).filter((b: any) => `${b.name} ${b.zone} ${b.zm?.persons?.full_name ?? ''} ${b.heads.map((h: any) => h.persons?.full_name).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a: any, b: any) => (a.zone + a.name).localeCompare(b.zone + b.name)), [d.data, q]);
  if (d.loading) return <Loading rows={6} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const groups = new Map<string, any[]>(); rows.forEach((r: any) => groups.set(r.zm?.persons?.full_name ?? 'No Zonal Manager', [...(groups.get(r.zm?.persons?.full_name ?? 'No Zonal Manager') ?? []), r]));
  return (
    <div className="stack">
      <ErrorBox error={err} />{ok && <div className="banner ok" role="status">{ok}</div>}
      <Card title="Stakeholder groups (Zonal Manager → locations)">
        <div className="stack">{[...groups.entries()].map(([g, rs]) => <div key={g}><b>{g}</b> <span className="small muted">({rs.length})</span><div className="small">{rs.map((r: any) => r.name).join(' · ')}</div></div>)}</div>
        <p className="small muted">These are the groups in the Zonal Tracker's "Operation Stakeholders" block. Change a location's Zonal Manager below.</p>
      </Card>
      <Card title={`Locations (${rows.length})`} action={<input placeholder="Search location, zone or person…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} aria-label="Search locations" />}>
        <div className="tablewrap" tabIndex={0}><table>
          <thead><tr><th>Location</th><th>Zone</th><th>Zonal Manager</th><th>Branch Manager / BA</th><th className="num">Clients</th><th></th></tr></thead>
          <tbody>{rows.map((b: any) => (
            <Fragment key={b.id}>
              <tr><td><b>{b.name}</b><div className="small muted">{b.branch_type === 'partner' ? 'Partner (BA)' : 'Own branch'}{b.type_confirmed ? '' : ' · type not confirmed'}</div></td>
                <td className="small">{b.zone}<div className="muted">{b.region}</div></td>
                <td>{b.zm?.persons?.full_name ?? <span className="pill warn">none</span>}</td>
                <td className="small">{b.heads.length ? b.heads.map((h: any) => <div key={h.id}>{h.persons?.full_name}{h.clients ? <span className="muted"> — {h.clients.name}</span> : ''}</div>) : <span className="pill warn">none</span>}</td>
                <td className="num">{b.clients.length}</td>
                <td><button className="btn sm" onClick={() => setOpen(open === b.id ? null : b.id)}>{open === b.id ? 'Close' : 'Change'}</button></td></tr>
              {open === b.id && <tr><td colSpan={6}><LocationEditor b={b} d={d.data!} run={run} today={today} /></td></tr>}
            </Fragment>))}</tbody></table></div>
      </Card>
      <TrackerLayout run={run} />
      <Card title="Add a location">
        <form className="row" style={{ alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); run(async () => {
          const zone = d.data!.zones.find((z: any) => z.id === nl.zone)?.name;
          for (const [k, rows] of [['locations', [{ name: nl.name }]], ['branches', [{ name: nl.name, type: nl.type, zone, valid_from: today }]]] as const) {
            const r = await rpc('bulk_import', { p_kind: k, p_rows: rows, p_dry_run: false }); if (r.errors.length) throw new Error(r.errors[0].error);
          }
          setNl({ name: '', zone: '', type: 'partner' }); }, 'Location added. Now open it to add its clients and heads.'); }}>
          <label className="field">Location name<input required value={nl.name} onChange={(e) => setNl({ ...nl, name: e.target.value })} /></label>
          <label className="field">Zone<select required value={nl.zone} onChange={(e) => setNl({ ...nl, zone: e.target.value })}><option value="">Choose…</option>{d.data!.zones.map((z: any) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
          <label className="field">Type<select value={nl.type} onChange={(e) => setNl({ ...nl, type: e.target.value })}><option value="partner">Partner (BA)</option><option value="own">Own branch</option></select></label>
          <button className="btn primary">Add location</button>
        </form>
      </Card>
    </div>
  );
}

/** Zonal Tracker layout: zone order and colours, each location's order and Zone A / Zone B. */
function TrackerLayout({ run }: { run: (fn: () => Promise<unknown>, msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const d = useLoad(async () => open ? {
    zones: await select('zones', 'id,name,region,sort_order,tracker_style', (b) => b.order('sort_order', { nullsFirst: false })),
    branches: await select('branches', 'id,name,tier,sort_order,branch_zones(valid,zones(name))', (b) => b.eq('active', true).order('sort_order', { nullsFirst: false })),
  } : null, [open]);
  const upd = (t: string, id: string, v: Record<string, unknown>) => run(async () => { const { error } = await sb.from(t).update(v).eq('id', id); if (error) throw error; }, 'Tracker layout saved.');
  const col = (z: any, k: string, def: string) => (z.tracker_style?.[k] ? '#' + z.tracker_style[k] : def);
  return (
    <Card title="Zonal Tracker layout" action={<button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Change'}</button>}>
      <p className="small muted">Order of zones and locations, the zone colours, and whether each location counts in Zone A or Zone B. Taken from your 30-Oct tracker; changes apply to the next tracker you open or download.</p>
      {open && (d.loading ? <Loading /> : d.data && <div className="grid two">
        <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Zone</th><th>Region</th><th className="num">Order</th><th>Header</th><th>Rows</th><th>Total</th></tr></thead>
          <tbody>{d.data.zones.map((z: any) => <tr key={z.id}><td>{z.name}</td>
            <td><select defaultValue={z.region ?? ''} onChange={(e) => upd('zones', z.id, { region: e.target.value })}>{['North', 'South', 'East', 'West'].map((r) => <option key={r}>{r}</option>)}</select></td>
            <td className="num"><input type="number" defaultValue={z.sort_order ?? ''} style={{ width: 70 }} onBlur={(e) => upd('zones', z.id, { sort_order: Number(e.target.value) || null })} /></td>
            {(['header', 'leaf', 'total'] as const).map((k) => <td key={k}><input type="color" defaultValue={col(z, k, k === 'header' ? '#BDD7EE' : k === 'leaf' ? '#CFE2F3' : '#9FC5E8')}
              aria-label={`${z.name} ${k} colour`} onChange={(e) => upd('zones', z.id, { tracker_style: { ...(z.tracker_style ?? {}), [k]: e.target.value.slice(1).toUpperCase() } })} style={{ width: 44, padding: 0 }} /></td>)}</tr>)}</tbody></table></div>
        <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Location</th><th>Zone</th><th className="num">Order</th><th>Counts in</th></tr></thead>
          <tbody>{d.data.branches.map((b: any) => <tr key={b.id}><td>{b.name}</td><td className="small muted">{b.branch_zones?.[0]?.zones?.name}</td>
            <td className="num"><input type="number" defaultValue={b.sort_order ?? ''} style={{ width: 70 }} onBlur={(e) => upd('branches', b.id, { sort_order: Number(e.target.value) || null })} /></td>
            <td><select defaultValue={b.tier ?? 'Zone B'} onChange={(e) => upd('branches', b.id, { tier: e.target.value })}><option>Zone A</option><option>Zone B</option></select></td></tr>)}</tbody></table></div>
      </div>)}
    </Card>
  );
}

function LocationEditor({ b, d, run, today }: { b: any; d: any; today: string; run: (fn: () => Promise<unknown>, msg: string) => void }) {
  const [zm, setZm] = useState('');
  const [hd, setHd] = useState({ person: '', client: '' });
  const [zone, setZone] = useState('');
  const [add, setAdd] = useState<string[]>([]);
  const missing = d.clients.filter((c: any) => !b.clients.includes(c.name));
  return (
    <div className="grid two" style={{ padding: 8 }}>
      <div className="stack">
        <b>Zonal Manager</b>
        <div className="row"><select value={zm} onChange={(e) => setZm(e.target.value)} aria-label="Zonal Manager"><option value="">Change to…</option>{d.people.map((p: any) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
          <button className="btn sm" disabled={!zm} onClick={() => run(() => rpc('set_location_head', { p_branch: b.id, p_person: zm, p_role: 'zonal_manager', p_reason: 'changed by admin' }), 'Zonal Manager changed from today.')}>Save</button></div>
        <b>Add a Branch Manager / BA</b>
        <div className="row"><select value={hd.person} onChange={(e) => setHd({ ...hd, person: e.target.value })} aria-label="Head"><option value="">Person…</option>{d.people.map((p: any) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
          <select value={hd.client} onChange={(e) => setHd({ ...hd, client: e.target.value })} aria-label="For client"><option value="">for all clients</option>{d.clients.filter((c: any) => b.clients.includes(c.name)).map((c: any) => <option key={c.id} value={c.id}>only {c.name}</option>)}</select>
          <button className="btn sm" disabled={!hd.person} onClick={() => run(() => rpc('set_location_head', { p_branch: b.id, p_person: hd.person, p_role: 'branch_head', p_client: hd.client || null, p_reason: 'changed by admin' }), 'Head saved from today; the previous head for the same scope ends yesterday.')}>Save</button></div>
        {b.heads.map((h: any) => <div key={h.id} className="row small">{h.persons?.full_name}{h.clients ? ` — ${h.clients.name}` : ' — all clients'}
          <button className="btn sm" onClick={() => run(() => rpc('end_location_head', { p_id: h.id, p_last_day: yesterday(today), p_reason: 'removed by admin' }), 'Head removed.')}>Remove</button></div>)}
        <p className="small muted">Heads decide who sees the location's numbers. Who enters figures is set by each person's clients (People → Edit → Clients).</p>
      </div>
      <div className="stack">
        <b>Zone</b>
        <div className="row"><select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Zone"><option value="">Move to zone…</option>{d.zones.map((z: any) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
          <button className="btn sm" disabled={!zone} onClick={() => run(async () => {
            const all = await select('branch_zones', 'id,valid', (q) => q.eq('branch_id', b.id));
            for (const z of all) if (/,\)$/.test(z.valid)) {
              if (lowerOf(z.valid) >= today) { const { error } = await sb.from('branch_zones').update({ zone_id: zone }).eq('id', z.id); if (error) throw error; return; }
              await rpc('end_assignment', { p_table: 'branch_zones', p_id: z.id, p_last_day: yesterday(today), p_reason: 'zone changed by admin' });
            }
            const { error } = await sb.from('branch_zones').insert({ branch_id: b.id, zone_id: zone, valid: `[${today},)` }); if (error) throw error; }, 'Zone changed from today.')}>Save</button></div>
        <b>Clients served here ({b.clients.length})</b>
        <div className="small">{b.clients.join(', ') || 'none'}</div>
        <select multiple value={add} onChange={(e) => setAdd([...e.target.selectedOptions].map((o) => o.value))} style={{ minHeight: 110 }} aria-label="Add clients">
          {missing.map((c: any) => <option key={c.id} value={c.name}>{c.name}</option>)}</select>
        <button className="btn sm" disabled={!add.length} onClick={() => run(async () => {
          const r = await rpc('bulk_import', { p_kind: 'services', p_rows: add.map((c) => ({ client: c, location: b.name, branch: b.code })), p_dry_run: false });
          if (r.errors.length) throw new Error(`${r.errors[0].error} (nothing saved)`); setAdd([]); }, 'Clients added to this location. Add their rates under Clients & rates.')}>Add selected clients</button>
      </div>
    </div>
  );
}

function TargetsAdmin({ me }: { me: Me }) {
  const [month, setMonth] = useState(me.today.slice(0, 7));
  const m1 = month + '-01';
  const d = useLoad(() => rpc<any[]>('location_targets', { p_month: m1 }), [m1]);
  const lock = useLoad(() => rpc<any>('target_lock_info', { p_month: m1 }), [m1]);
  const [val, setVal] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState('');
  const [prev, setPrev] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const prevMonth = (() => { const x = new Date(m1 + 'T12:00:00'); x.setMonth(x.getMonth() - 1); return x.toISOString().slice(0, 7) + '-01'; })();
  const rows = (d.data ?? []).filter((r) => `${r.branch} ${r.zone} ${r.client}`.toLowerCase().includes(q.toLowerCase()));
  const key = (r: any) => r.branch_id + '|' + r.client_id;
  const cur = (r: any) => (val[key(r)] !== undefined ? Number(val[key(r)] || 0) : Number(r.target_cases ?? 0));
  const tot = rows.reduce((a, r) => ({ c: a.c + cur(r), v: a.v + cur(r) * Number(r.rate ?? 0) }), { c: 0, v: 0 });
  const changed = Object.keys(val).length;
  async function save() {
    setBusy(true); setErr(null); setOk('');
    try {
      for (const [k, v] of Object.entries(val)) { const [b, c] = k.split('|');
        await rpc('set_target', { p_month: m1, p_metric: 'entry', p_level: 'branch', p_amount: Number(v || 0), p_branch_id: b, p_client_id: c, p_reason: 'set in Admin → Monthly targets' }); }
      setVal({}); setOk(`${changed} target(s) saved.`); d.reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  async function copy(apply: boolean, source: string) {
    setErr(null); setOk('');
    try { const r = await rpc('copy_targets', { p_to_month: m1, p_from_month: prevMonth, p_source: source, p_apply: apply });
      if (apply) { setPrev(null); setOk(`${r.rows} targets copied.`); d.reload(); } else setPrev({ ...r, source }); }
    catch (e) { setErr(e); }
  }
  return (
    <div className="stack">
      <Card title="Monthly targets (cases per location and client)">
        <div className="stack">
          <div className="row">
            <label className="field">Month<input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setVal({}); setPrev(null); }} /></label>
            <span className="small muted">{lock.data ? (lock.data.locked ? `Locked since ${time(lock.data.lock_at)} — changes need a reopen.` : `Open for changes until ${time(lock.data.lock_at)}.`) : ''}</span>
          </div>
          <div className="row">
            <button className="btn" onClick={() => copy(false, 'targets')}>Fill from last month's targets</button>
            <button className="btn" onClick={() => copy(false, 'tracker')}>Fill from last month's Zonal Tracker</button>
          </div>
          {prev && <div className="banner warn">{prev.rows === 0 ? 'Nothing to copy from that source.' : <>This will set <b>{prev.rows}</b> location × client targets totalling <b>{new Intl.NumberFormat('en-IN').format(prev.target_cases)}</b> cases for {month}, overwriting any already set.
            <div className="row" style={{ marginTop: 6 }}><button className="btn primary sm" onClick={() => copy(true, prev.source)}>Yes, copy them</button><button className="btn sm" onClick={() => setPrev(null)}>Cancel</button></div></>}</div>}
          <ErrorBox error={err} />{ok && <div className="banner ok">{ok}</div>}
          <div className="row"><b>{new Intl.NumberFormat('en-IN').format(tot.c)} cases · {money(tot.v)} revenue target</b><span className="spacer" />
            <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} aria-label="Search targets" />
            <button className="btn primary" disabled={!changed || busy} onClick={save}>{busy ? 'Saving…' : `Save ${changed || ''} change(s)`}</button></div>
          {d.loading ? <Loading rows={4} /> : <ErrorBox error={d.error} />}
          {d.data && <div className="tablewrap" tabIndex={0}><table>
            <thead><tr><th>Location</th><th>Client</th><th className="num">Rate</th><th className="num">Last month</th><th className="num">Target cases</th><th className="num">Revenue target</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={key(r)}><td>{r.branch}<div className="small muted">{r.zone}</div></td><td>{r.client}</td><td className="num">{r.rate ? money(r.rate) : <span className="pill warn">no rate</span>}</td>
              <td className="num small muted">{r.last_month_cases == null ? '—' : new Intl.NumberFormat('en-IN').format(r.last_month_cases)}</td>
              <td className="num"><input type="number" min={0} inputMode="numeric" style={{ width: 90 }} value={val[key(r)] ?? (r.target_cases ?? '')} placeholder="0"
                onChange={(e) => setVal({ ...val, [key(r)]: e.target.value })} aria-label={`Target ${r.branch} ${r.client}`} /></td>
              <td className="num">{money(cur(r) * Number(r.rate ?? 0))}</td></tr>)}</tbody></table></div>}
          <p className="small muted">Revenue target = target cases × the rate in force. Targets feed the Zonal Tracker and Revenue Status. Every change is versioned with who set it.</p>
        </div>
      </Card>
    </div>
  );
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Pause or resume whole functions for everyone (D-143). Nothing is deleted; resuming brings it all back. */
function Functions() {
  const d = useLoad(() => rpc<any[]>('modules_list', {}), []);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState<unknown>(null); const [ok, setOk] = useState('');
  async function flip(m: any) {
    setBusy(m.key); setErr(null); setOk('');
    try { const r = await rpc<any>('module_set', { p_key: m.key, p_paused: !m.paused });
      setOk(`${m.label} ${r.paused ? 'paused' : 'resumed'}${r.tasks_closed ? ` · ${r.tasks_closed} open follow-up${r.tasks_closed === 1 ? '' : 's'} closed` : ''}. Everyone sees the change the next time they open the app.`); d.reload(); }
    catch (e) { setErr(e); } finally { setBusy(''); }
  }
  return (
    <Card title="Functions" help="A paused function leaves the menu for everyone, Admin included, and its pages refuse to open. Its reminders, tasks and notifications stop. Nothing it holds is deleted.">
      {ok && <div className="banner ok small" role="status">{ok}</div>}
      {err ? <div className="banner bad">{errText(err)}</div> : null}
      {d.loading ? <Loading rows={4} /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : (d.data ?? []).map((m: any) => (
        <div key={m.key} className="switchrow">
          <div style={{ flex: 1 }}><b>{m.label}</b> <span className={`pill ${m.paused ? 'warn' : 'ok'} small`}>{m.paused ? 'Paused' : 'On'}</span>
            <div className="small muted">{m.description}</div>
            {m.updated_at && <div className="small muted">{m.paused ? 'Paused' : 'Turned on'} by {m.updated_by ?? 'Admin'} · {time(m.updated_at)}</div>}</div>
          <button className={`btn sm${m.paused ? ' primary' : ''}`} disabled={busy === m.key} onClick={() => flip(m)}>{busy === m.key ? '…' : m.paused ? 'Resume' : 'Pause'}</button>
        </div>))}
      <p className="small muted" style={{ marginBottom: 0 }}>Performance (KPIs, reviews and scores), targets and the daily update are always on.</p>
    </Card>
  );
}

const API_URL = `${String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/$/, '')}/functions/v1/iopp-api`;

/** Data feed (D-156): one read-only link; each connected system gets its own key, shown once, revocable. */
function ApiAccess() {
  const d = useLoad(() => rpc<any[]>('api_keys_list', {}), []);
  const [name, setName] = useState(''); const [made, setMade] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<unknown>(null);
  const copy = (t: string) => navigator.clipboard?.writeText(t).catch(() => undefined);
  return (
    <div className="stack">
      <Card title="The link" help="Other systems call this link with their key. It only reads; nothing in the tool can be changed through it.">
        <div className="row"><code style={{ wordBreak: 'break-all' }}>{API_URL}/&lt;resource&gt;</code><button className="btn sm" onClick={() => copy(API_URL)}>Copy link</button></div>
        <p className="small" style={{ marginBottom: 4 }}>Send the key in the <code>x-api-key</code> header. Resources: <b>people</b>, <b>masters</b> (zones, branches, clients, KPI library), <b>daily</b> (received, closed, cancelled, revenue, pending by age), <b>collections</b>, <b>targets</b>, <b>kpis</b>, <b>scores</b>, <b>weekly_reviews</b>, <b>changes</b>.</p>
        <p className="small muted" style={{ margin: 0 }}>Options: <code>from</code> and <code>to</code> (dates, up to 400 days), <code>since</code> (only rows changed after this time — every reply gives <code>next_since</code> for the next call, so calling every minute keeps the other system current), <code>limit</code> (up to 5000) and <code>offset</code>. No salary, identity, contact or chat data is ever served.</p>
      </Card>
      <Card title="Keys">
        {made && <div className="banner ok"><div><b>Copy this key now — it is shown only once.</b></div><div className="row" style={{ marginTop: 6 }}><code style={{ wordBreak: 'break-all' }}>{made}</code><button className="btn sm" onClick={() => copy(made)}>Copy key</button></div></div>}
        {err ? <div className="banner bad">{errText(err)}</div> : null}
        <form className="row" style={{ alignItems: 'end' }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(null);
          try { const r = await rpc<any>('api_key_create', { p_name: name }); setMade(r.key); setName(''); d.reload(); } catch (x) { setErr(x); } finally { setBusy(false); } }}>
          <label className="field" style={{ flex: 1 }}>System that will use it<input required value={name} placeholder="e.g. Management dashboard" onChange={(e) => setName(e.target.value)} /></label>
          <button className="btn primary" disabled={busy}>Create key</button></form>
        {d.loading ? <Loading rows={2} /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : (d.data ?? []).length === 0 ? <Empty>No keys yet.</Empty> :
          <div className="tablewrap" tabIndex={0}><table><thead><tr><th>System</th><th>Key starts</th><th>Created</th><th>Last used</th><th className="num">Calls</th><th /></tr></thead>
            <tbody>{(d.data ?? []).map((k: any) => <tr key={k.id}><td><b>{k.name}</b>{k.revoked_at && <span className="pill small" style={{ marginLeft: 6 }}>revoked</span>}</td><td><code>{k.prefix}…</code></td>
              <td className="small">{time(k.created_at)}{k.created_by ? ` · ${k.created_by}` : ''}</td><td className="small">{k.last_used_at ? time(k.last_used_at) : 'never'}</td><td className="num">{k.uses}</td>
              <td>{!k.revoked_at && <button className="btn sm" onClick={async () => { try { await rpc('api_key_revoke', { p_id: k.id }); d.reload(); } catch (x) { setErr(x); } }}>Revoke</button>}</td></tr>)}</tbody></table></div>}
      </Card>
    </div>
  );
}

function SettingsForm() {
  const d = useLoad(() => select('settings', 'key,value,label,help,kind,section,editable,updated_at', (b) => b.order('section').order('label')), []);
  const [val, setVal] = useState<Record<string, any>>({});
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState('');
  async function save(s: any) {
    setErr(null); setOk('');
    let v = val[s.key];
    if (s.kind === 'number') v = Number(v);
    if (s.kind === 'emails') v = String(v).split(/[\s,;]+/).filter(Boolean).join(', ');
    try { await rpc('set_setting', { p_key: s.key, p_value: v }); setOk(`Saved: ${s.label}`); setVal((x) => { const n = { ...x }; delete n[s.key]; return n; }); d.reload(); }
    catch (e) { setErr(e); }
  }
  if (d.loading) return <Loading rows={5} />;
  if (d.error) return <ErrorBox error={d.error} />;
  const list = (d.data ?? []).filter((s: any) => s.label);
  const sections = [...new Set(list.map((s: any) => s.section))];
  return (
    <div className="stack">
      <ErrorBox error={err} />{ok && <div className="banner ok" role="status">{ok}</div>}
      {sections.map((sec) => (
        <Card key={sec} title={sec}>
          <div className="stack">{list.filter((s: any) => s.section === sec).map((s: any) => {
            const v = val[s.key] ?? s.value; const dirty = val[s.key] !== undefined;
            const set = (x: any) => setVal({ ...val, [s.key]: x });
            let input;
            if (!s.editable) input = <span>{s.kind === 'toggle' ? (s.value ? 'On' : 'Off') : String(s.value)}</span>;
            else if (s.kind === 'time') input = <input type="time" value={v} onChange={(e) => set(e.target.value)} style={{ maxWidth: 160 }} />;
            else if (s.kind === 'number') input = <input type="number" min={0} value={v} onChange={(e) => set(e.target.value)} style={{ maxWidth: 160 }} />;
            else if (s.kind === 'weekdays') input = <div className="row">{DOW.map((n, i) => <label key={n} className="row small" style={{ gap: 4 }}><input type="checkbox" style={{ width: 18, height: 18, margin: 0 }}
              checked={(v as number[]).includes(i)} onChange={(e) => set(e.target.checked ? [...v, i].sort() : (v as number[]).filter((x) => x !== i))} />{n}</label>)}</div>;
            else if (s.kind?.startsWith('choice:')) input = <select value={v} onChange={(e) => set(e.target.value)} style={{ maxWidth: 220 }}>{s.kind.slice(7).split(',').map((o: string) => <option key={o} value={o}>{label(o)}</option>)}</select>;
            else if (s.kind === 'emails') input = <textarea rows={3} value={v} onChange={(e) => set(e.target.value)} placeholder="name@company.com, other@company.com" />;
            else input = <input value={v} onChange={(e) => set(e.target.value)} />;
            return (
              <div key={s.key} className="stack" style={{ gap: 4, borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
                <b>{s.label}</b><span className="small muted">{s.help}</span>
                <div className="row">{input}{s.editable && <button className="btn sm primary" disabled={!dirty} onClick={() => save(s)}>Save</button>}
                  {!s.editable && <span className="small muted">(fixed)</span>}</div>
              </div>);
          })}</div>
        </Card>))}
      <p className="small muted">Last change: {list.length ? time([...list].sort((a: any, b: any) => b.updated_at.localeCompare(a.updated_at))[0].updated_at) : '—'}. Each change is in the activity log.</p>
    </div>
  );
}

function useMasters() {
  return useLoad(async () => ({
    zones: await select('zones', 'id,name', (b) => b.order('name')), branches: await select('branches', 'id,name', (b) => b.order('name')),
    clients: await select('clients', 'id,name', (b) => b.order('name')), locations: await select('locations', 'id,name', (b) => b.order('name')),
    processes: await select('processes', 'id,name', (b) => b.order('name')),
  }), []);
}
const Opt = ({ list }: { list?: any[] }) => <><option value="">Choose…</option>{(list ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</>;
const EVENTS = [['entry', 'Received cases less cancelled (default)'], ['closure', 'Closures only'], ['net_actioned', 'Net actioned']] as const;

export function SimpleMaster({ table, fields }: { table: string; fields: { k: string; l: string; opts?: string[] }[] }) {
  const d = useLoad(() => select(table, '*', (b) => b.order('name')), [table]);
  const [f, setF] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const { error } = await sb.from(table).insert(f);
    if (error) setErr(error); else { setF({}); d.reload(); }
  }
  return (
    <Card title={label(table)}>
      <form className="row" style={{ alignItems: 'end' }} onSubmit={add}>
        {fields.map((x) => <label key={x.k} className="field">{x.l}{x.opts
          ? <select required value={f[x.k] ?? ''} onChange={(e) => setF({ ...f, [x.k]: e.target.value })}><option value="">Choose…</option>{x.opts.map((o) => <option key={o}>{o}</option>)}</select>
          : <input required={x.k === 'code' || x.k === 'name'} value={f[x.k] ?? ''} onChange={(e) => setF({ ...f, [x.k]: e.target.value })} />}</label>)}
        <button className="btn primary">Add</button>
      </form>
      <ErrorBox error={err} />
      {d.loading ? <Loading /> : d.data && (d.data.length === 0 ? <Empty>None yet.</Empty> :
        <div className="tablewrap" tabIndex={0}><table><thead><tr>{fields.map((x) => <th key={x.k}>{x.l}</th>)}<th>Active</th></tr></thead>
          <tbody>{d.data.map((r: any) => <tr key={r.id}>{fields.map((x) => <td key={x.k}>{r[x.k]}</td>)}<td>{r.active ? 'Yes' : 'No'}</td></tr>)}</tbody></table></div>)}
    </Card>
  );
}

function Services() {
  const m = useMasters();
  const d = useLoad(() => select('client_locations', 'id,valid,clients(name),locations(name),processes(name),branches(name)'), []);
  const [f, setF] = useState({ client_id: '', location_id: '', process_id: '', branch_id: '', from: '' });
  const [err, setErr] = useState<unknown>(null);
  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const { from, ...rest } = f;
    const { error } = await sb.from('client_locations').insert({ ...rest, valid: `[${from},)` });
    if (error) setErr(error); else d.reload();
  }
  return (
    <Card title="Client-location services (who serves which client where)">
      <form className="row" style={{ alignItems: 'end' }} onSubmit={add}>
        {(['client', 'location', 'process', 'branch'] as const).map((k) => <label key={k} className="field">{label(k)}<select required value={(f as any)[k + '_id']} onChange={(e) => setF({ ...f, [k + '_id']: e.target.value })}><Opt list={(m.data as any)?.[k === 'process' ? 'processes' : k === 'branch' ? 'branches' : k + 's']} /></select></label>)}
        <label className="field">From<input required type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <button className="btn primary">Add</button>
      </form>
      <ErrorBox error={err} />
      {d.data && (d.data.length === 0 ? <Empty>No services yet.</Empty> : <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Client</th><th>Location</th><th>Process</th><th>Branch</th><th>Valid</th></tr></thead>
        <tbody>{d.data.map((r: any) => <tr key={r.id}><td>{r.clients?.name}</td><td>{r.locations?.name}</td><td>{r.processes?.name}</td><td>{r.branches?.name}</td><td className="small">{r.valid}</td></tr>)}</tbody></table></div>)}
    </Card>
  );
}

function Rates() {
  const m = useMasters();
  const d = useLoad(() => select('rate_cards', 'id,rate,billable_event,valid,version,reason,clients(name),locations(name),processes(name)', (b) => b.order('created_at', { ascending: false })), []);
  const [f, setF] = useState({ client_id: '', location_id: '', process_id: '', billable_event: 'entry', rate: '', from: '', to: '', reason: '' });
  const [err, setErr] = useState<unknown>(null);
  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const { error } = await sb.from('rate_cards').insert({ client_id: f.client_id, location_id: f.location_id, process_id: f.process_id, billable_event: f.billable_event,
      rate: Number(f.rate), valid: `[${f.from},${f.to ? f.to : ''})`, reason: f.reason });
    if (error) setErr(/exclusion/.test(error.message) ? new Error('This rate overlaps an existing rate for the same client, location and process. End the old rate first (set its "to" date).') : error);
    else d.reload();
  }
  return (
    <Card title="Rate cards (effective-dated)">
      <p className="small muted">Revenue for targets = cases × rate: an entered case earns once it is in WIP or closed, and a cancellation is subtracted. A new rate applies only from its start date. Earlier work keeps the rate that applied on its date. Rates for a closed month cannot be changed.</p>
      <form className="row" style={{ alignItems: 'end' }} onSubmit={add}>
        {(['client', 'location', 'process'] as const).map((k) => <label key={k} className="field">{label(k)}<select required value={(f as any)[k + '_id']} onChange={(e) => setF({ ...f, [k + '_id']: e.target.value })}><Opt list={(m.data as any)?.[k === 'process' ? 'processes' : k + 's']} /></select></label>)}
        <label className="field">Earns on<select value={f.billable_event} onChange={(e) => setF({ ...f, billable_event: e.target.value })}>{EVENTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label className="field">Rate ₹<input required type="number" min={0} step="0.01" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></label>
        <label className="field">From<input required type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="field">Until (exclusive)<input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <label className="field">Reason<input required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        <button className="btn primary">Add rate</button>
      </form>
      <ErrorBox error={err} />
      {d.data && (d.data.length === 0 ? <Empty>No rate cards yet.</Empty> : <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Client</th><th>Location</th><th>Process</th><th>Earns on</th><th className="num">Rate</th><th>Valid</th><th>Reason</th></tr></thead>
        <tbody>{d.data.map((r: any) => <tr key={r.id}><td>{r.clients?.name}</td><td>{r.locations?.name}</td><td>{r.processes?.name}</td><td>{EVENTS.find(([v]) => v === r.billable_event)?.[1] ?? r.billable_event}</td><td className="num">{money(r.rate)}</td><td className="small">{r.valid}</td><td className="small">{r.reason}</td></tr>)}</tbody></table></div>)}
    </Card>
  );
}

/** Searchable tick list used for choosing several people or locations. */
function MultiPick({ title, items, value, onChange }: { title: string; items: { id: string; name: string; sub?: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const shown = items.filter((i) => `${i.name} ${i.sub ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row"><b>{title}</b><span className="small muted">{value.length} chosen</span><span className="spacer" />
        {value.length > 0 && <button type="button" className="btn sm ghost" onClick={() => onChange([])}>Clear</button>}</div>
      <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${title}`} />
      <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 6 }}>
        {shown.map((i) => <label key={i.id} className="row small" style={{ padding: '3px 2px', gap: 8 }}>
          <input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={value.includes(i.id)} onChange={() => toggle(i.id)} />
          <span>{i.name}{i.sub && <span className="muted"> · {i.sub}</span>}</span></label>)}
        {shown.length === 0 && <div className="small muted">Nothing matches.</div>}
      </div>
    </div>
  );
}

function Reopen({ me }: { me: Me }) {
  const persons = useLoad(() => select('persons', 'id,full_name,designation', (b) => b.neq('status', 'exited').order('full_name')), []);
  const branches = useLoad(() => select('branches', 'id,name', (b) => b.eq('active', true).order('name')), []);
  const grants = useLoad(() => select('reopen_grants', '*,persons!reopen_grants_person_id_fkey(full_name)', (b) => b.order('created_at', { ascending: false }).limit(60)), []);
  const [kind, setKind] = useState<'submission' | 'target'>('submission');
  const [people, setPeople] = useState<string[]>([]);
  const [locs, setLocs] = useState<string[]>([]);
  const [f, setF] = useState({ from: me.today, to: me.today, month: me.today.slice(0, 7), team: false, fn: 'operations', hours: '24', reason: '', person: '' });
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState('');
  const days = Math.round((Date.parse(f.to) - Date.parse(f.from)) / 864e5) + 1;
  async function go(e: FormEvent) {
    e.preventDefault(); setErr(null); setOk('');
    try {
      const exp = new Date(Date.now() + Number(f.hours) * 3.6e6).toISOString();
      if (kind === 'submission') {
        const r = await rpc('grant_reopen_many', { p_persons: people, p_branches: locs, p_from: f.from, p_to: f.to, p_reason: f.reason, p_expires_at: exp, p_include_team: f.team, p_function: f.fn });
        setOk(`Reopened ${r.grants} day(s) for ${r.people} people (everyone working at or heading the chosen locations is included).`);
      } else {
        await rpc('grant_reopen', { p_kind: 'target', p_person: f.person, p_reason: f.reason, p_expires_at: exp, p_target_month: f.month + '-01', p_include_team: f.team, p_function: f.fn });
        setOk('Target month reopened.');
      }
      grants.reload();
    } catch (x) { setErr(x); }
  }
  return (
    <div className="stack">
      <Card title="Reopen closed days">
        <form className="stack" onSubmit={go}>
          <div className="chips"><button type="button" className={`chip ${kind === 'submission' ? 'on' : ''}`} onClick={() => setKind('submission')}>Daily figures (several people, locations, dates)</button>
            <button type="button" className={`chip ${kind === 'target' ? 'on' : ''}`} onClick={() => setKind('target')}>A locked target month</button></div>
          {kind === 'submission' ? <>
            <div className="grid two">
              <MultiPick title="People" items={(persons.data ?? []).map((p: any) => ({ id: p.id, name: p.full_name, sub: p.designation }))} value={people} onChange={setPeople} />
              <MultiPick title="Locations (everyone working there)" items={(branches.data ?? []).map((b: any) => ({ id: b.id, name: b.name }))} value={locs} onChange={setLocs} />
            </div>
            <div className="row" style={{ alignItems: 'end' }}>
              <label className="field">From<input type="date" value={f.from} max={me.today} onChange={(e) => setF({ ...f, from: e.target.value, to: e.target.value > f.to ? e.target.value : f.to })} /></label>
              <label className="field">To<input type="date" value={f.to} min={f.from} max={me.today} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
              <span className="small muted" style={{ alignSelf: 'center' }}>{days > 0 ? `${days} day(s)` : ''}{days > 32 ? ' — at most 31 days at a time' : ''}</span>
            </div>
          </> : <div className="row" style={{ alignItems: 'end' }}>
            <label className="field">Person<select required value={f.person} onChange={(e) => setF({ ...f, person: e.target.value })}><option value="">Choose…</option>{(persons.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
            <label className="field">Month<input type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></label></div>}
          <div className="row" style={{ alignItems: 'end' }}>
            <label className="field">Function<select value={f.fn} onChange={(e) => setF({ ...f, fn: e.target.value })}><option value="operations">Operations</option><option value="collections">Collections</option></select></label>
            <label className="field">Open for (hours)<input type="number" min={1} max={168} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></label>
            <label className="field" style={{ alignSelf: 'center' }}><span><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={f.team} onChange={(e) => setF({ ...f, team: e.target.checked })} /> Include their teams</span></label>
            <label className="field" style={{ flex: 1 }}>Reason<input required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
            <button className="btn primary" disabled={kind === 'submission' && (!people.length && !locs.length || days < 1 || days > 32)}>Reopen</button>
          </div>
        </form>
        <ErrorBox error={err} />{ok && <div className="banner ok" role="status">{ok}</div>}
      </Card>
      <Card title="Recent reopenings">
        {grants.data && <div className="tablewrap" tabIndex={0}><table><tbody>{grants.data.map((g: any) => <tr key={g.id}><td>{label(g.kind)}</td><td>{g.persons?.full_name}{g.include_team ? ' + team' : ''}</td><td>{g.work_date ?? g.target_month}</td><td className="small">until {time(g.expires_at)}</td><td className="small">{g.reason}</td></tr>)}</tbody></table></div>}
      </Card>
    </div>
  );
}

function MonthClose({ me }: { me: Me }) {
  const prev = (() => { const d = new Date(me.today.slice(0, 7) + '-01T12:00:00'); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();
  const [m, setM] = useState(prev);
  const c = useLoad(() => rpc<any>('month_close_check', { p_month: m + '-01' }), [m]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState('');
  async function close() { setErr(null); setBusy('close'); try { await rpc('close_month', { p_month: m + '-01', p_reason: note }); c.reload(); } catch (x) { setErr(x); } finally { setBusy(''); } }
  async function backup() {
    setErr(null); setBusy('backup');
    try {
      const b = await rpc('admin_backup');
      const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `crux-iopp-backup-${me.today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (x) { setErr(x); } finally { setBusy(''); }
  }
  const x = c.data;
  const issues: [string, number][] = x ? [['Open misses in the month', +x.open_misses], ['Days not reported', +x.unsubmitted_days], ['Teams not certified', +x.uncertified],
    ['Collections not reported', +x.collections_missing], ['Services without a rate (any month)', +x.missing_rates], ['Reopened days still open', +x.open_reopens]] : [];
  return (
    <div className="stack">
      <Card title="Month close">
        <div className="row"><label className="field">Month<input type="month" value={m} max={me.today.slice(0, 7)} onChange={(e) => e.target.value && setM(e.target.value)} /></label></div>
        {c.loading ? <Loading /> : <ErrorBox error={c.error} retry={c.reload} />}
        {x && <>
          <div className="grid kpis">
            <div className="kpi"><div className="small muted">Cases (net)</div><b>{Number(x.cases).toLocaleString('en-IN')}</b></div>
            <div className="kpi"><div className="small muted">Revenue</div><b>{money(x.revenue)}</b></div>
            <div className="kpi"><div className="small muted">Billed</div><b>{money(x.billed)}</b></div>
            <div className="kpi"><div className="small muted">Received</div><b>{money(x.received)}</b></div>
          </div>
          <table><tbody>{issues.map(([l, v]) => <tr key={l}><td>{l}</td><td className="num">{v ? <span className="pill warn">{v}</span> : <span className="pill ok">0</span>}</td></tr>)}</tbody></table>
          {x.closed ? <div className="banner ok">Closed on {time(x.closed_info.closed_at)} — {x.closed_info.reason}. Figures and rates for this month are locked; corrections need an Admin reopen.</div> : <>
            <p className="small muted">Closing locks the month's figures and rate cards. Clear the items above first where possible; anything left stays visible as an open miss.</p>
            <div className="row" style={{ alignItems: 'end' }}><label className="field" style={{ flex: 1 }}>Note (required)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Reviewed with Operations Head" /></label>
              <button className="btn primary" disabled={!note.trim() || busy === 'close' || m >= me.today.slice(0, 7)} onClick={close}>Close {m}</button></div></>}
        </>}
        <ErrorBox error={err} />
      </Card>
      <Card title="Full backup">
        <p className="muted">Downloads every table (people, assignments, figures, targets, rates, collections, tasks, agreements, HR profile summaries and salaries) as one file. Keep it somewhere safe — it contains personal data. It can be restored into a fresh database with <code>tools/restore_backup.sql</code> (tested automatically on every change).</p>
        <button className="btn" onClick={backup} disabled={busy === 'backup'}>{busy === 'backup' ? 'Preparing…' : 'Download backup'}</button>
      </Card>
    </div>
  );
}

function Audit() {
  const [tab, setTab] = useState<'changes' | 'access'>('changes');
  return (<div className="stack">
    <Tabs tabs={[['changes', 'Changes'], ['access', 'Sign-ins and devices']]} value={tab} onChange={setTab} />
    {tab === 'changes' ? <AuditChanges /> : <AccessLog />}
  </div>);
}
/** Every change, with who made it, when, why, and from which network address and device (D-139). */
function AuditChanges() {
  const [t, setT] = useState('');
  const d = useLoad(async () => ({
    rows: await select('audit_events', 'id,at,table_name,action,reason,actor_person,row_id,before,after,ip,user_agent', (b) => (t ? b.eq('table_name', t) : b).order('at', { ascending: false }).limit(200)),
    people: await select('persons', 'id,full_name') }), [t]);
  const who = (id: string | null) => (id ? d.data?.people.find((p: any) => p.id === id)?.full_name ?? 'Someone' : 'System');
  const dev = (ua: string | null) => (!ua ? '' : /Android/.test(ua) ? 'Android phone' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows computer' : /Mac OS/.test(ua) ? 'Mac' : 'Other device');
  return (
    <Card title="Changes (latest 200)" help="Every addition, change and removal in the records, newest first. Entries made by the system itself (reminders, daily roll-ups) show System. The network address and device are recorded from 12 Nov 2026."
      action={<input placeholder="Filter by table, e.g. rate_cards" aria-label="Filter by table" value={t} onChange={(e) => setT(e.target.value.trim())} style={{ width: 240 }} />}>
      {d.loading && !d.data ? <Loading /> : <ErrorBox error={d.error} />}
      {d.data && <div className="tablewrap" tabIndex={0}><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Reason</th><th>From</th><th>Change</th></tr></thead>
        <tbody>{d.data.rows.map((a: any) => <tr key={a.id}><td className="small">{time(a.at)}</td><td>{who(a.actor_person)}</td><td>{label(a.table_name)}<div className="small muted">{a.action}</div></td><td className="small">{a.reason}</td>
          <td className="small">{a.ip ?? '—'}<div className="muted">{dev(a.user_agent)}</div></td>
          <td className="small"><details><summary>View</summary><pre style={{ whiteSpace: 'pre-wrap', maxWidth: 520 }}>{JSON.stringify({ before: a.before, after: a.after }, null, 1)}</pre></details></td></tr>)}</tbody></table></div>}
    </Card>
  );
}
/** Each time someone opens the app: when, on which device, from which network address, and where (if they allow location). */
function AccessLog() {
  const [q, setQ] = useState(''); const [days, setDays] = useState(7);
  const d = useLoad(() => rpc<any[]>('access_log_list', { p_from: null, p_to: null, p_person: null }), []);
  const rows = (d.data ?? []).filter((r) => (Date.now() - new Date(r.at).getTime()) < days * 864e5 && (!q.trim() || `${r.person} ${r.ip} ${r.device}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <Card title="Sign-ins and devices" help="One line each time a person opens the app (at most one per device every half hour). Location appears only for people who have allowed location for the app. A phone's IMEI number cannot be read by a web or installed web app; each device instead gets its own ID here, so a new or shared device stands out."
      action={<div className="row"><select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period"><option value={1}>Today</option><option value={3}>3 days</option><option value={7}>7 days</option></select>
        <input placeholder="Search person, device, address" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} /></div>}>
      {d.loading && !d.data ? <Loading /> : <ErrorBox error={d.error} retry={d.reload} />}
      {d.data && (rows.length === 0 ? <Empty>No sign-ins recorded for this period yet. Recording started on 12 Nov 2026.</Empty> :
        <div className="tablewrap" tabIndex={0}><table><thead><tr><th>When</th><th>Person</th><th>Device</th><th>Network address</th><th>Location</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td className="small">{time(r.at)}<div className="muted">{r.kind === 'sign_in' ? 'Signed in' : 'Opened'}</div></td>
            <td><b>{r.person}</b><div className="small muted">{r.designation}</div></td>
            <td className="small">{r.device ?? '—'}<div className="muted">{[r.app_mode, r.screen, r.tz].filter(Boolean).join(' · ')}</div>
              <div className="muted">Device {String(r.device_id ?? '').slice(0, 8) || '—'}{r.devices > 1 ? <span className="pill warn small" style={{ marginLeft: 6 }}>{r.devices} devices</span> : null}</div></td>
            <td className="small">{r.ip ?? '—'}</td>
            <td className="small">{r.lat != null ? <a href={`https://www.google.com/maps?q=${r.lat},${r.lng}`} target="_blank" rel="noreferrer">{Number(r.lat).toFixed(4)}, {Number(r.lng).toFixed(4)}</a> : 'Not shared'}{r.accuracy_m ? <div className="muted">within {r.accuracy_m} m</div> : null}</td></tr>)}</tbody></table></div>)}
    </Card>
  );
}

function BranchTypes() {
  const d = useLoad(() => select('branches', 'id,name,branch_type,type_confirmed', (b) => b.eq('type_confirmed', false).order('name')), []);
  const [err, setErr] = useState<unknown>(null);
  async function set(id: string, t: string) {
    const { error } = await sb.from('branches').update({ branch_type: t, type_confirmed: true }).eq('id', id);
    if (error) setErr(error); else d.reload();
  }
  return (
    <Card title="Confirm branch type (own / partner)">
      <ErrorBox error={err} />
      {d.data && (d.data.length === 0 ? <Empty>All branch types are confirmed.</Empty> : <table><tbody>{d.data.map((b: any) => <tr key={b.id}><td>{b.name}</td>
        <td><div className="row"><button className="btn sm" onClick={() => set(b.id, 'own')}>Own branch</button><button className="btn sm" onClick={() => set(b.id, 'partner')}>Partner (BA)</button></div></td></tr>)}</tbody></table>)}
      <p className="small muted">Branches loaded from the Zonal Tracker are marked unconfirmed until you choose.</p>
    </Card>
  );
}

/** Leave types (monthly credit), national / regional holidays and penalty rules. Empty until the owner sets a policy. */
function Policies() {
  const hol = useLoad(() => select('holidays', '*', (b) => b.order('holiday_date')), []);
  const [h, setH] = useState({ holiday_date: '', name: '', scope: 'national', state: '' });
  const [err, setErr] = useState<unknown>(null);
  const run = async (fn: () => PromiseLike<{ error: unknown }>, done: () => void) => { setErr(null); const r = await fn(); if (r.error) setErr(r.error); else done(); };
  return (
    <div className="stack">
      <ErrorBox error={err} />
      <Card title="Holidays — national and regional">
        <p className="small muted">Holidays are not working days: no daily update is due, and they do not count towards the score lock on the 3rd working day.</p>
        {hol.data && (hol.data.length === 0 ? <Empty>No holidays entered.</Empty> : <table><tbody>{hol.data.map((x: any) => <tr key={x.id}><td>{x.holiday_date}</td><td>{x.name}</td><td>{x.scope === 'national' ? 'National' : `Regional · ${x.state ?? ''}`}</td></tr>)}</tbody></table>)}
        <form className="row" style={{ alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); run(() => sb.from('holidays').insert({ holiday_date: h.holiday_date, name: h.name.trim(), scope: h.scope, state: h.scope === 'regional' ? h.state.trim().toUpperCase() : null }),
          () => { setH({ holiday_date: '', name: '', scope: 'national', state: '' }); hol.reload(); }); }}>
          <label className="field">Date<input type="date" required value={h.holiday_date} onChange={(e) => setH({ ...h, holiday_date: e.target.value })} /></label>
          <label className="field">Name<input required value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} /></label>
          <label className="field">Applies to<select value={h.scope} onChange={(e) => setH({ ...h, scope: e.target.value })}><option value="national">National</option><option value="regional">Regional (one state)</option></select></label>
          {h.scope === 'regional' && <label className="field">State code<input required placeholder="e.g. MH" value={h.state} onChange={(e) => setH({ ...h, state: e.target.value })} style={{ width: 90 }} /></label>}
          <button className="btn">Add holiday</button></form>
      </Card>
    </div>
  );
}
function ClientsList() {
  const d = useLoad(async () => ({
    clients: await select('clients', 'id,code,name,client_family,active', (b) => b.order('name')),
    heads: await select('product_heads', 'id,client_id,product,valid,persons(full_name)'),
    people: await select('persons', 'id,full_name', (b) => b.in('status', ['active', 'invited']).order('full_name')),
  }), []);
  const [f, setF] = useState({ name: '', code: '', head: '', product: '' });
  const [err, setErr] = useState<unknown>(null);
  const [added, setAdded] = useState('');
  const [busy, setBusy] = useState(false);
  const live = (v: string) => { const m = /^[\[(]([^,]*),([^)\]]*)/.exec(v ?? ''); return !!m && (!m[2] || new Date().toISOString().slice(0, 10) < m[2]); };
  return (
    <div className="stack">
      <Card title="Add a client">
        <form className="grid two" onSubmit={async (e: FormEvent) => {
          e.preventDefault(); setBusy(true); setErr(null); setAdded('');
          try { await rpc('add_client', { p_name: f.name.trim(), p_code: f.code.trim() || null, p_product_head: f.head || null, p_product: f.product.trim() || null });
            setAdded(f.name.trim().toUpperCase()); setF({ name: '', code: '', head: '', product: '' }); d.reload(); }
          catch (x) { setErr(x); } finally { setBusy(false); }
        }}>
          <label className="field">Client name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="field">Short code (optional)<input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></label>
          <label className="field">Product Head (optional)<select value={f.head} onChange={(e) => setF({ ...f, head: e.target.value })}><option value="">None</option>
            {(d.data?.people ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
          <label className="field">Product name (optional, e.g. BOM MSME)<input value={f.product} disabled={!f.head} onChange={(e) => setF({ ...f, product: e.target.value })} /></label>
          <div><button className="btn primary" disabled={busy || !f.name.trim()}>Add client</button></div>
        </form>
        <p className="small muted">Names are saved in capitals. Next: Client at location (where it is served) and Per-case rates. A Product Head sees every location and person for their product.</p>
        <ErrorBox error={err} />
      </Card>
      {added && <SendAlert key={added} title={`Tell people about ${added}`} initial={`New client ${added} has been added. Tick it in My day if you work on it.`} />}
      <Card title="Clients">
        {d.loading ? <Loading /> : <ErrorBox error={d.error} retry={d.reload} />}
        {d.data && <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Client</th><th>Code</th><th>Family</th><th>Product Head</th><th>Active</th></tr></thead>
          <tbody>{d.data.clients.map((c: any) => <tr key={c.id}><td><b>{c.name}</b></td><td>{c.code}</td><td>{c.client_family ?? ''}</td>
            <td>{d.data!.heads.filter((h: any) => h.client_id === c.id && live(h.valid)).map((h: any) => `${h.persons?.full_name} (${h.product})`).join(', ') || '—'}</td>
            <td>{c.active ? 'Yes' : 'No'}</td></tr>)}</tbody></table></div>}
      </Card>
    </div>
  );
}

/** Assistant to a leader — an Executive Assistant (sees what the leader sees, cannot enter figures) or an Assistant Branch Manager
 *  (sees what their Branch Manager sees and keeps their own work and team) — and Product Head for clients. */
function AssistantProduct({ me, personId, people, clients, roles, onChange }: { me: Me; personId: string; people: any[]; clients: any[]; roles: string[]; onChange: () => void }) {
  const d = useLoad(async () => ({
    ea: await select('ea_assignments', 'id,principal,valid', (b) => b.eq('ea_person', personId)),
    ph: await select('product_heads', 'id,client_id,product,valid,clients(name)', (b) => b.eq('person_id', personId)),
  }), [personId]);
  const [pr, setPr] = useState('');
  const [pc, setPc] = useState({ client: '', product: '' });
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState('');
  const today = me.today;
  const live = (v: string) => { const m = /^[\[(]([^,]*),([^)\]]*)/.exec(v ?? ''); return !!m && (!m[1] || m[1] <= today) && (!m[2] || today < m[2]); };
  const nm = (id: string) => people.find((q) => q.id === id)?.full_name ?? '—';
  // an Assistant Branch Manager (or anyone who already works as a manager) keeps their own role; only a pure assistant gets the EA role
  const deputy = /assistant branch manager/i.test(people.find((q) => q.id === personId)?.designation ?? '') || roles.some((r) => ['manager', 'bm', 'zm'].includes(r));
  const ensureRole = async (role: string) => { if (!roles.includes(role)) { const { error } = await sb.from('role_assignments').insert({ person_id: personId, role, valid: `[${today},)`, reason: 'added by admin' }); if (error) throw error; } };
  const run = async (fn: () => Promise<unknown>, msg: string) => { setErr(null); setOk(''); try { await fn(); setOk(msg); d.reload(); onChange(); } catch (e) { setErr(e); } };
  const end = (table: string, id: string) => run(() => rpc('end_assignment', { p_table: table, p_id: id, p_last_day: today, p_reason: 'ended by admin' }), 'Ended (last day today).');
  const ea = (d.data?.ea ?? []).filter((r: any) => live(r.valid));
  const ph = (d.data?.ph ?? []).filter((r: any) => live(r.valid));
  return (
    <Card title="Assistant to · Product Head for">
      <div className="stack">
        {d.loading ? <Loading rows={2} /> : <>
          {ea.map((r: any) => <div key={r.id} className="row small"><span>{deputy ? 'Assistant Branch Manager to' : 'Executive Assistant to'} <b>{nm(r.principal)}</b> since {lowerOf(r.valid)}</span><span className="spacer" /><button className="btn sm" onClick={() => end('ea_assignments', r.id)}>End</button></div>)}
          {ph.map((r: any) => <div key={r.id} className="row small"><span>Product Head · <b>{r.product}</b> ({r.clients?.name})</span><span className="spacer" /><button className="btn sm" onClick={() => end('product_heads', r.id)}>End</button></div>)}
          {!ea.length && !ph.length && <Empty>Neither.</Empty>}</>}
        <div className="row"><select value={pr} onChange={(e) => setPr(e.target.value)} aria-label="Assistant to"><option value="">{deputy ? 'Make Assistant Branch Manager to…' : 'Make Executive Assistant to…'}</option>
          {people.filter((q) => q.id !== personId).map((q) => <option key={q.id} value={q.id}>{q.full_name}</option>)}</select>
          <button className="btn" disabled={!pr} onClick={() => run(async () => {
            const { error } = await sb.from('ea_assignments').insert({ ea_person: personId, principal: pr, valid: `[${today},)`, reason: 'set by admin' }); if (error) throw error;
            if (!deputy) await ensureRole('ea'); setPr(''); }, deputy ? 'Saved. They now also see what their Branch Manager sees (read only) and can assign tasks on the Branch Manager\'s behalf. Their own work and team are unchanged.'
              : 'Saved. They now see what their leader sees (read only), and can assign tasks on the leader\'s behalf.')}>Save</button></div>
        <div className="row"><select value={pc.client} onChange={(e) => setPc({ ...pc, client: e.target.value })} aria-label="Product client"><option value="">Make Product Head for client…</option>
          {clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input placeholder="Product name (e.g. BOM MSME)" value={pc.product} onChange={(e) => setPc({ ...pc, product: e.target.value })} aria-label="Product name" />
          <button className="btn" disabled={!pc.client} onClick={() => run(async () => {
            const { error } = await sb.from('product_heads').insert({ person_id: personId, client_id: pc.client, product: (pc.product.trim() || clients.find((c: any) => c.id === pc.client)?.name).toUpperCase(), valid: `[${today},)`, reason: 'set by admin' });
            if (error) throw error; await ensureRole('product_head'); setPc({ client: '', product: '' }); }, 'Saved. They see every location and person for this product, and can correct figures (the person is told).')}>Save</button></div>
        <p className="small muted">A product made of several clients (e.g. BOM MSME PRE and POST): add each client with the same product name.</p>
        <ErrorBox error={err} />{ok && <div className="banner ok" role="status">{ok}</div>}
      </div>
    </Card>
  );
}

/** App usage report (D-109): in-app time across the team, by person and by hour, with a CSV to share. In-app only. */
function UsageReport() {
  const [days, setDays] = useState(21);
  const d = useLoad(() => rpc<any>('usage_report', { p_days: days }), [days]);
  const ad = useLoad(() => rpc<any>('adoption_report', { p_days: 7 }), []);
  const hh = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;
  const mins = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
  function download() {
    const rows = (d.data?.people ?? []) as any[];
    const head = ['Name', 'Designation', 'Total minutes', 'Days active', 'Busiest hour', 'App installed', 'Last active'];
    const csv = [head.join(',')].concat(rows.map((r) => [
      r.full_name, r.designation ?? '', Math.round((r.total_seconds ?? 0) / 60), r.days_active ?? 0,
      r.busiest_hour != null ? hh(r.busiest_hour) : '', r.installed ? 'Yes' : 'No',
      r.last_active ? new Date(r.last_active).toLocaleString('en-IN') : ''].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','))).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' }); const url = URL.createObjectURL(blob);
    const el = document.createElement('a'); el.href = url; el.download = `crux-app-usage-${d.data?.from ?? ''}.csv`; el.click(); URL.revokeObjectURL(url);
  }
  const hours: number[] = d.data?.by_hour ?? []; const max = Math.max(1, ...hours);
  return (
    <div className="stack">
      <div className="row"><span className="small muted">Last</span>
        {[7, 21, 60].map((n) => <button key={n} className={`chip${days === n ? ' on' : ''}`} onClick={() => setDays(n)}>{n} days</button>)}
        <span className="spacer" /><button className="btn sm" disabled={!d.data} onClick={download}><Icon name="download" size={16} /> Download CSV</button></div>
      {d.loading ? <Loading rows={4} /> : <ErrorBox error={d.error} retry={d.reload} />}
      {ad.data && (() => { const o = ad.data.overall; return <>
        <Card title="Who is signed up and using CRUX" help="Signed up = has an activation / login. Using = opened the app in the last 7 days. Profile complete = all required details and documents are in.">
          <div className="grid kpis">
            <Kpi label="People" value={o.total} sub={`${o.activated} signed up · ${o.invited} not yet`} />
            <Kpi label="Have the app installed" value={o.installed} sub={`${o.browser_only} on browser · ${o.never_opened} never opened`} />
            <Kpi label="Using (last 7 days)" value={o.active} sub={`${o.inactive} signed up but not using`} />
            <Kpi label="Profile complete" value={o.profile_complete} sub={`${o.profile_pending} still pending`} />
          </div>
        </Card>
        {!paused(null, 'hr_docs') && <Card title="By team — profile pending vs complete" help="Each person grouped under the operations manager they report to.">
          <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Manager</th><th className="num">Members</th><th className="num">Signed up</th><th className="num">Using</th><th className="num">Complete</th><th className="num">Pending</th></tr></thead>
            <tbody>{(ad.data.teams ?? []).map((t: any) => <tr key={t.manager_id}>
              <td><b>{t.manager}</b></td><td className="num">{t.members}</td><td className="num">{t.activated}</td><td className="num">{t.active}</td>
              <td className="num">{t.profile_complete}</td><td className="num">{t.profile_pending > 0 ? <span className="pill warn small">{t.profile_pending}</span> : 0}</td></tr>)}</tbody></table></div>
        </Card>}
      </>; })()}
      <h3 style={{ margin: '14px 0 0' }}>Time in the app</h3>
      {d.data && <>
        <div className="grid kpis">
          <Kpi label="People using CRUX" value={`${d.data.active_people} of ${d.data.total_people}`} sub={`in the last ${d.data.days} days`} />
          <Kpi label="Total time in app" value={mins(d.data.total_seconds)} sub={d.data.active_people ? `~${mins(d.data.total_seconds / d.data.active_people)} per active person` : ''} />
          <Kpi label="Busiest hour" value={hours.length ? hh(hours.indexOf(Math.max(...hours))) : '—'} sub="across the team" />
        </div>
        <Card title="When the team is active" help="In-app time added up across everyone, by hour of day (IST).">
          <div className="hourbars" aria-label="Team activity by hour">
            {hours.map((s, h) => <div key={h} className="hourbar" title={`${hh(h)}: ${mins(s)}`}><div className="hb-fill" style={{ height: `${Math.round((s / max) * 100)}%` }} />{h % 6 === 0 && <span className="hb-label">{hh(h)}</span>}</div>)}
          </div>
        </Card>
        <Card collapsible defaultOpen={false} title={`By person (${(d.data.people ?? []).length})`}>
          <div className="tablewrap" tabIndex={0}><table><thead><tr><th>Person</th><th className="num">Time</th><th className="num">Days</th><th>Busiest</th><th>Installed</th><th>Last active</th></tr></thead>
            <tbody>{(d.data.people ?? []).map((r: any) => <tr key={r.person_id}>
              <td><b>{r.full_name}</b><div className="small muted">{r.designation ?? ''}</div></td>
              <td className="num">{mins(r.total_seconds ?? 0)}</td><td className="num">{r.days_active ?? 0}</td>
              <td>{r.busiest_hour != null ? hh(r.busiest_hour) : <span className="muted">—</span>}</td>
              <td>{r.installed ? <span className="pill ok small">Yes</span> : <span className="pill neutral small">No</span>}</td>
              <td className="small muted">{r.last_active ? new Date(r.last_active).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never'}</td></tr>)}</tbody></table></div>
          <p className="small muted">In-app time only — the time people spend in CRUX. CRUX cannot see other apps on a phone.</p>
        </Card>
      </>}
    </div>
  );
}
