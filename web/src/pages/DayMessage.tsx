import { Me, rpc } from '../lib/api';
import { dailyMessage, DayLine, Money } from '../lib/messages';
import { Card, CopyBox, ErrorBox, Loading, useLoad } from '../components/ui';

export type Rep = DayLine & { client_location_id: string };
const merge = (a: Rep[], b: Rep[]) => {
  const m = new Map<string, Rep>();
  for (const r of [...a, ...b]) {
    const x = m.get(r.client_location_id);
    if (!x) { m.set(r.client_location_id, { ...r, buckets: null, logged: null }); continue; }
    (['entry', 'closure', 'cancelled', 'mtd_entry', 'mtd_closure', 'mtd_cancelled'] as const).forEach((k) => { x[k] = Number(x[k]) + Number(r[k]); });
    if (r.wip != null) x.wip = Number(x.wip ?? 0) + Number(r.wip);
  }
  return [...m.values()];
};

/** The text of the day's message, built from what is on screen (D-158): it is there before and after sending. */
export function ownMessage(me: Me, date: string, lines: Rep[], money: Money, draft: boolean) {
  return dailyMessage({ date, name: me.full_name, lines, money, draft });
}

/** Copy-paste daily summary (own, and team + own for managers) in the WhatsApp format the zones use. */
export default function DayMessage({ me, date, lines, money, draft }: { me: Me; date: string; lines: Rep[]; money: Money; draft: boolean }) {
  const team = useLoad(async () => {
    if (!me.manages_operations) return null;
    const [tr, ts] = await Promise.all([rpc<Rep[]>('day_report', { p_date: date, p_scope: 'team' }), rpc<any[]>('team_status', { p_work_date: date })]);
    return { tr, ts };
  }, [date]);
  const own = ownMessage(me, date, lines, money, draft);
  const t = team.data;
  const teamText = t ? dailyMessage({ date, name: `${me.full_name} — team (${t.ts.length} people) + own`, title: 'Team summary', lines: merge(t.tr, lines),
    submitted: { done: t.ts.filter((r: any) => r.resolved).length, of: t.ts.length } }) : null;
  return (
    <Card title={draft ? 'Daily message — preview (not sent yet)' : 'Daily message — copy and post on WhatsApp'}>
      <div className="stack">
        {draft && <p className="small muted" style={{ margin: 0 }}>This is what your message will say. Send your update first, then copy it — the copy you post should match what you sent.</p>}
        <CopyBox title="My figures" text={own} />
        {team.loading && <Loading rows={2} />}
        <ErrorBox error={team.error} retry={team.reload} />
        {teamText && <CopyBox title="My team's figures (roll-up + mine)" text={teamText} />}
        <p className="small muted">R = received, Entry = entered in the client portal, C = closed, X = cancelled, Pending = net pendency with its age split (days), MTD = month to date. Billable = received − cancelled.</p>
      </div>
    </Card>
  );
}
