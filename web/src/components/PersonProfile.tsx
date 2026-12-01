import { Me, rpc } from '../lib/api';
import { label } from '../lib/format';
import { Card, ErrorBox, Loading, useLoad } from './ui';
import { AppUsage } from './DataIssues';

/** A person's work record (D-155): role, who they report to and how to reach them. The tool is for performance
 *  management only, so no identity documents, bank details, salary or personal particulars are shown here. */
export function PersonProfile({ personId, hr }: { me?: Me; personId: string; hr?: boolean; onChange?: () => void }) {
  const d = useLoad(() => rpc<any>('person_profile', { p_person: personId }), [personId]);
  if (d.loading) return <Loading rows={3} />;
  if (d.error) return <ErrorBox error={d.error} retry={d.reload} />;
  const x = d.data, p = x.person ?? {}, h = x.profile ?? {};
  const F = (l: string, v: unknown) => <div><span className="muted small">{l}</span><div>{v == null || v === '' ? <span className="muted">—</span> : String(v)}</div></div>;
  return (
    <div className="stack">
      <Card title={p.full_name ?? ''}>
        <div className="grid two">
          {F('Designation', p.designation)}{F('Type', p.resource_type === 'partner' ? 'Partner / BA' : 'CRUX employee')}{F('Status', label(p.status ?? ''))}
          {F('Reports to', (x.managers ?? []).map((m: any) => `${m.name} (${label(m.function)})`).join(', '))}
          {F('Joining / association date', h.joining_date ?? p.joined_on)}{F('Mobile', p.mobile)}
        </div>
      </Card>
      {hr && <Card title="App usage"><AppUsage personId={personId} /></Card>}
    </div>
  );
}
