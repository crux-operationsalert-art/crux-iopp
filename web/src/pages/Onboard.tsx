import { SignOutButton } from '../components/SignOut';
import { FormEvent, useState } from 'react';
import { Me, rpc, select } from '../lib/api';
import { Card, ErrorBox, Loading, useLoad } from '../components/ui';

export function Logo({ me, compact }: { me?: Me | null; compact?: boolean }) {
  return (
    <div className="logo-plate" style={compact ? { padding: '6px 8px' } : undefined}>
      <img src="./crux-logo.png" alt="CRUX — You can bank on us" style={{ width: compact ? 120 : 200, height: 'auto', display: 'block' }} />
      {!compact && me?.company && <div className="small" style={{ color: '#012277', marginTop: 6 }}>{me.company.name} · {me.company.place}{me.company.website ? ` · ${me.company.website}` : ''}</div>}
    </div>
  );
}

/** Step 1: the user agreement, signed by typing the full name. Recorded with time, version, network address and device. */
export function AgreementGate({ me, onDone }: { me: Me; onDone: () => void }) {
  const a = useLoad(() => select('agreement_versions', 'version,title,body', (b) => b.eq('version', me.agreement_version)), [me.agreement_version]);
  const [name, setName] = useState('');
  const [tick, setTick] = useState({ conf: false, true_: false, integrity: false });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const ok = tick.conf && tick.true_ && tick.integrity && name.trim().length >= 3;
  async function sign(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await rpc('accept_agreement', { p_version: me.agreement_version, p_typed_name: name.trim(), p_user_agent: navigator.userAgent }); onDone(); }
    catch (x) { setErr(x); } finally { setBusy(false); }
  }
  const v = a.data?.[0];
  return (
    <div className="gate stack">
      <Logo me={me} />
      <Card title={v ? v.title : 'User agreement'}>
        {a.loading ? <Loading rows={4} /> : <ErrorBox error={a.error} />}
        {v && <div className="agreement" tabIndex={0} aria-label="Agreement text">{v.body.split('\n\n').map((p: string, i: number) => <p key={i}>{p}</p>)}</div>}
        <form className="stack" onSubmit={sign} style={{ marginTop: 12 }}>
          {([['conf', 'I will keep all CRUX, client, customer and colleague information confidential.'],
            ['true_', 'Every figure and detail I enter or certify will be true, complete and on time.'],
            ['integrity', 'I will not alter, hide or bypass records, and I understand all changes are audited.']] as const).map(([k, t]) => (
            <label key={k} className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
              <input type="checkbox" style={{ width: 20, height: 20, margin: 0, flex: 'none' }} checked={(tick as any)[k]} onChange={(e) => setTick({ ...tick, [k]: e.target.checked })} />{t}</label>))}
          <label className="field">Type your full name to sign ({me.full_name})<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
          <ErrorBox error={err} />
          <div className="row"><button className="btn primary" disabled={!ok || busy}>{busy ? 'Signing…' : 'I agree and sign'}</button>
            <SignOutButton className="btn" /></div>
          <p className="small muted">Version {me.agreement_version}. Your acceptance (date, time, network address and device) is recorded and visible to Admin.</p>
        </form>
      </Card>
    </div>
  );
}
