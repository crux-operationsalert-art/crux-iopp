// 4 Dec: scoring per the HRMS Functional Specification (D-161): quarterly goal sheet, KPI anchors, Attributes A-1..A-5
// with evidence, M = 0.75K + 0.25Att, countersign above 7.5, automatic Score Lock, Functional Head fallback, Unscored, disputes.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, clock, expectError, freshDb } from './db';
import { A, P, seed } from './fixtures';

let db: PGlite;
let K: string[] = [];
const one = async (user: string, sql: string, params: any[] = []) => (await as(db, user, sql, params))[0];
const sys = async (sql: string, params: any[] = []) => (await db.query<any>(sql, params)).rows;
const Q = '2027-01-01', JAN = '2027-01-01';
const growth = JSON.stringify([{ code: 'A-4', milestone: 'Pass the SYNTH audit certification module 1', completion: 'Certificate ID' },
  { code: 'A-5', milestone: 'Publish the SYNTH TAT checklist', completion: 'Adopted by two branches' }]);
const kpis = (ids: string[]) => JSON.stringify(ids.map((id, i) => ({ kpi_id: id, target: 300, basis: 'SYNTH plan', m1: 100, m2: 100, m3: 100, observation: i >= 5 })));
const attrs = (s: number[], ev = true) => JSON.stringify(['A-1', 'A-2', 'A-3', 'A-4', 'A-5'].map((c, i) => ({ code: c, score: s[i], evidence: ev && s[i] > 0 ? `SYNTH-${c}-${i}` : null })));
const scoreItems = async (person: string, anchors: number[]) => {
  const g = (await one(A.admin, `select hrms_score_get($1, $2) j`, [person, JAN])).j;
  return JSON.stringify(g.kpis.map((k: any, i: number) => ({ goal_kpi_id: k.goal_kpi_id, score: anchors[i], evidence: `MIS-${i}` })));
};
const sheetFor = async (manager: string, person: string) => {
  await as(db, manager, `select goal_sheet_save($1, $2, $3::jsonb, $4::jsonb)`, [person, Q, kpis(K.slice(0, 3)), growth]);
  await as(db, manager, `select goal_sheet_issue($1, $2)`, [person, Q]);
};

beforeAll(async () => {
  db = await freshDb(); await seed(db);
  K = (await sys(`select id from kpi_catalogue where active order by name limit 6`)).map((r) => r.id);
  await clock(db, '2027-01-02T10:00:00+05:30');
});

describe('Goal sheet (quarterly, locked on day 10)', () => {
  it('only the manager (or Admin) sets it; issuing needs 3–5 scored KPIs and both growth milestones; the person acknowledges', async () => {
    await expectError(as(db, A.e1, `select goal_sheet_save($1, $2, $3::jsonb, $4::jsonb)`, [P.e1, Q, kpis(K.slice(0, 3)), growth]), /manager or Admin/);
    await as(db, A.bm1, `select goal_sheet_save($1, $2, $3::jsonb, '[]'::jsonb)`, [P.e1, Q, kpis(K.slice(0, 2))]);
    await expectError(as(db, A.bm1, `select goal_sheet_issue($1, $2)`, [P.e1, Q]), /at least 3 scored KPIs/);
    await as(db, A.bm1, `select goal_sheet_save($1, $2, $3::jsonb, '[]'::jsonb)`, [P.e1, Q, kpis(K.slice(0, 3))]);
    await expectError(as(db, A.bm1, `select goal_sheet_issue($1, $2)`, [P.e1, Q]), /personal-growth milestones/);
    await sheetFor(A.bm1, P.e1);
    const mine = (await one(A.e1, `select goal_sheet_get($1, $2) j`, [P.e1, Q])).j;
    expect(mine.sheet.status).toBe('issued');
    expect(mine.sheet.kpis.length).toBe(3);
    expect(mine.can_edit).toBe(false);
    await as(db, A.e1, `select goal_sheet_ack($1, 'Understood')`, [Q]);
    expect((await sys(`select ack_at is not null a from goal_sheets where person_id = $1`, [P.e1]))[0].a).toBe(true);
    expect((await sys(`select count(*)::int c from notifications where person_id = $1 and message like '%acknowledged their goal sheet%'`, [P.bm1]))[0].c).toBe(1);
  });
  it('locks at the end of day 10; then only later months may change, with a reason, until the midpoint', async () => {
    await sheetFor(A.bm1, P.e2); await sheetFor(A.ba1, P.e3);
    await clock(db, '2027-01-11T00:05:00+05:30');
    await sys(`select app.hrms_cycle()`);
    expect((await sys(`select status from goal_sheets where person_id = $1`, [P.e1]))[0].status).toBe('locked');
    const k = (await one(A.bm1, `select goal_sheet_get($1, $2) j`, [P.e1, Q])).j.sheet.kpis.map((x: any) => ({ ...x, m1: x.m1 + 5 }));
    await expectError(as(db, A.bm1, `select goal_sheet_save($1, $2, $3::jsonb, '[]'::jsonb, 'SYNTH revision')`, [P.e1, Q, JSON.stringify(k)]), /already under way/);
    const k2 = k.map((x: any) => ({ ...x, m1: x.m1 - 5, m3: 120 }));
    await expectError(as(db, A.bm1, `select goal_sheet_save($1, $2, $3::jsonb, '[]'::jsonb)`, [P.e1, Q, JSON.stringify(k2)]), /reason/);
    const r = (await one(A.bm1, `select goal_sheet_save($1, $2, $3::jsonb, '[]'::jsonb, 'SYNTH client volume up from March') j`, [P.e1, Q, JSON.stringify(k2)])).j;
    expect(r.kpis[0].m3).toBe(120); expect(r.kpis[0].m1).toBe(100); expect(r.revision).toBe(1);
    await clock(db, '2027-02-20T10:00:00+05:30');
    await expectError(as(db, A.bm1, `select goal_sheet_save($1, $2, $3::jsonb, '[]'::jsonb, 'late')`, [P.e1, Q, JSON.stringify(k2)]), /midpoint has passed/);
  });
});

describe('Monthly score (K, Att, M), countersign, Score Lock', () => {
  it('the old review form is refused for months on the new scheme', async () => {
    await clock(db, '2027-01-29T10:00:00+05:30');
    await expectError(sys(`insert into monthly_scores(person_id, month, status, kpi_given, attr_given) values ($1, $2, 'scored', 7, 7)`, [P.e1, JAN]), /new form/);
  });
  it('every KPI and Attribute is scored in half steps; Attribute points need an evidence ID', async () => {
    await as(db, A.e1, `select hrms_self($1, $2::jsonb, $3::jsonb, 'My view')`, [JAN, await scoreItems(P.e1, [2, 2, 2]), attrs([1, 1, 1, 1, 1], false)]);
    await expectError(as(db, A.bm1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb)`, [P.e1, JAN, await scoreItems(P.e1, [2, 1.3, 1]), attrs([2, 1, 1, 1, 1])]), /0, 0.5, 1, 1.5 or 2/);
    await expectError(as(db, A.bm1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb)`, [P.e1, JAN, await scoreItems(P.e1, [2, 1, 1.5]), attrs([2, 1, 1, 1, 1], false)]), /evidence ID/);
    await expectError(as(db, A.zm1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb)`, [P.e1, JAN, await scoreItems(P.e1, [2, 1, 1.5]), attrs([2, 1, 1, 1, 1])]), /cannot score/);
  });
  it('K = sum(anchor/2) x 10/n, Att = sum of attributes, M = 0.75K + 0.25Att (spec example: 8.5 and 6 give 7.875)', async () => {
    const r = (await one(A.bm1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb, 'Good month') j`, [P.e1, JAN, await scoreItems(P.e1, [2, 1, 1.5]), attrs([2, 1, 1, 1, 1])])).j;
    expect(Number(r.score.k)).toBe(7.5); expect(Number(r.score.att)).toBe(6); expect(Number(r.score.m)).toBe(7.125);
    expect(r.score.countersign).toBe('not_needed');
    const c = (await sys(`select app.hrms_calc('[{"score":2},{"score":2},{"score":1.5},{"score":1.5},{"score":1.5}]', '[{"score":2},{"score":1},{"score":1},{"score":1},{"score":1}]') j`))[0].j;
    expect(c).toEqual({ k: 8.5, att: 6, m: 7.875 });
    // the person sees their score only when it is published
    const own = (await one(A.e1, `select hrms_score_get($1, $2) j`, [P.e1, JAN])).j;
    expect(own.score.kpi_items).toBeNull();
  });
  it('an Attribute total above 7.5 needs the Functional Head to countersign before it locks', async () => {
    const r = (await one(A.bm1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb) j`, [P.e2, JAN, await scoreItems(P.e2, [2, 2, 2]), attrs([2, 2, 1.5, 1.5, 1])])).j;
    expect(r.score.countersign).toBe('pending');
    expect((await sys(`select count(*)::int c from notifications where person_id = $1 and message like 'Countersign needed%'`, [P.zm1]))[0].c).toBe(1);
    await expectError(as(db, A.bm1, `select hrms_countersign($1, $2, true)`, [P.e2, JAN]), /Functional Head/);
  });
  it('at the Score Lock (23:59 on the 3rd working day) scored months lock; pending countersign waits; then the countersign locks it', async () => {
    await clock(db, '2027-02-04T00:10:00+05:30');   // Feb 1, 2, 3 are working days
    await sys(`select app.hrms_cycle()`);
    const st = async (p: string) => (await sys(`select status, countersign from monthly_scores where person_id = $1 and month = $2`, [p, JAN]))[0];
    expect((await st(P.e1)).status).toBe('locked');
    expect((await st(P.e2)).status).toBe('scored');
    await as(db, A.zm1, `select hrms_countersign($1, $2, true, 'Evidence checked')`, [P.e2, JAN]);
    expect(await st(P.e2)).toEqual({ status: 'locked', countersign: 'done' });
    expect((await sys(`select count(*)::int c from notifications where person_id = $1 and message like 'Your January 2027 score is final: 7.13%'`, [P.e1]))[0].c).toBe(1);
  });
  it('the manager missed it: the Functional Head scores in the next 2 working days; after that it is Unscored, never zero', async () => {
    const role = (await one(A.zm1, `select app.hrms_role($1, $2) r`, [P.e3, JAN])).r;
    expect(role).toBe('functional_head');
    await expectError(as(db, A.ba1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb)`, [P.e3, JAN, await scoreItems(P.e3, [1, 1, 1]), attrs([1, 1, 1, 1, 1])]), /cannot score/);
    await clock(db, '2027-02-06T00:10:00+05:30');
    await sys(`select app.hrms_cycle()`);
    const r = (await sys(`select status, final from monthly_scores where person_id = $1 and month = $2`, [P.e3, JAN]))[0];
    expect(r).toEqual({ status: 'unscored', final: null });
    await expectError(as(db, A.admin, `select hrms_score($1, $2, $3::jsonb, $4::jsonb)`, [P.e3, JAN, await scoreItems(P.e3, [1, 1, 1]), attrs([1, 1, 1, 1, 1])]), /reason/);
    const a = (await one(A.admin, `select hrms_score($1, $2, $3::jsonb, $4::jsonb, 'Scored by Business Excellence from the MIS') j`, [P.e3, JAN, await scoreItems(P.e3, [1, 1, 1]), attrs([1, 1, 1, 1, 1])])).j;
    expect(a.score.status).toBe('locked'); expect(a.score.scored_as).toBe('admin');
  });
});

describe('Review / dispute after publication', () => {
  it('raise within 10 working days; manager, then Functional Head; a correction reopens the score for rescoring', async () => {
    const d = (await one(A.e1, `select dispute_raise($1, 'A-3 contribution to the SYNTH audit was not counted') j`, [JAN])).j;
    expect(d.stage).toBe('manager');
    await expectError(as(db, A.e1, `select dispute_raise($1, 'again and again')`, [JAN]), /duplicate|unique|already/i);
    await expectError(as(db, A.zm1, `select dispute_answer($1, 'upheld', 'no')`, [d.id]), /not with you/);
    await as(db, A.bm1, `select dispute_answer($1, 'upheld', 'The evidence ID was not in the request register')`, [d.id]);
    const e = (await one(A.e1, `select dispute_escalate($1, 'The register entry is SYNTH-REQ-9') j`, [d.id])).j;
    expect(e.stage).toBe('functional_head');
    await as(db, A.zm1, `select dispute_answer($1, 'corrected', 'SYNTH-REQ-9 is valid; rescore A-3')`, [d.id]);
    expect((await sys(`select status, reopened_reason is not null r from monthly_scores where person_id = $1 and month = $2`, [P.e1, JAN]))[0]).toEqual({ status: 'self', r: true });
    // the manager rescores; given after the lock time with nothing pending, it locks at once
    const r = (await one(A.bm1, `select hrms_score($1, $2, $3::jsonb, $4::jsonb, 'A-3 corrected') j`, [P.e1, JAN, await scoreItems(P.e1, [2, 1, 1.5]), attrs([2, 1, 2, 1, 1])])).j;
    expect(r.score.status).toBe('locked'); expect(Number(r.score.m)).toBe(7.375);
  });
  it('after 10 working days a review can no longer be raised', async () => {
    await clock(db, '2027-02-25T10:00:00+05:30');
    await expectError(as(db, A.e2, `select dispute_raise($1, 'Too late to raise this one')`, [JAN]), /within 10 working days/);
  });
});
