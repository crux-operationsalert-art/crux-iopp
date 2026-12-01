// 13 Nov: pause and resume functions (D-143); the scorecard is the measure (D-144/145); department heads (D-146).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, clock, expectError, freshDb } from './db';
import { A, P, seed } from './fixtures';

let db: PGlite;
const one = async (user: string, sql: string, params: any[] = []) => (await as(db, user, sql, params))[0];
beforeAll(async () => { db = await freshDb(); await seed(db); await clock(db, '2026-11-02T10:00:00+05:30'); });

describe('Pause and resume functions (D-143), and removed functions (D-155)', () => {
  it('only Admin can list and switch functions; removed functions are not offered', async () => {
    const l = (await one(A.admin, `select modules_list() j`)).j;
    expect(l.map((m: any) => m.key)).toEqual(['chat', 'tasks']);
    await expectError(as(db, A.hr, `select modules_list()`), /Only Admin/);
    await expectError(as(db, A.e1, `select module_set('chat', true)`), /Only Admin/);
    for (const k of ['attendance', 'plan', 'payroll', 'hr_docs', 'letters', 'people_reports'])
      await expectError(as(db, A.admin, `select module_set($1, false)`, [k]), /removed from the tool/);
  });

  it('a paused function leaves the menu for everyone, Admin included, and its pages refuse to open; resuming brings it back', async () => {
    await as(db, A.admin, `select module_set('chat', true)`);
    for (const u of [A.admin, A.bm1, A.e1]) {
      const w = (await one(u, `select whoami() j`)).j;
      expect(w.hidden_pages).toContain('chat');
      expect(w.paused_modules).toEqual(['chat']);
    }
    await expectError(as(db, A.admin, `select app.page_enter('chat')`), /paused by Admin/);
    expect((await one(A.admin, `select pages_for_roles('{executive}') j`)).j.hidden).toContain('chat');
    await as(db, A.admin, `select module_set('chat', false)`);
    const w = (await one(A.e1, `select whoami() j`)).j;
    expect(w.hidden_pages).not.toContain('chat');
    expect(w.paused_modules).toEqual([]);
    expect((await db.query<any>(`select count(*)::int c from audit_events where table_name = 'app_modules'`)).rows[0].c).toBeGreaterThan(0);
  });

  it('nobody is held back for profile documents any more', async () => {
    const w = (await one(A.e2, `select whoami() j`)).j;
    expect(w.profile_missing).toEqual([]);
  });

  it('removed functions raise no tasks or alerts and refuse their actions', async () => {
    await db.query(`select app.task_upsert('salary_missing', 'task', 'test:salary:1', $1, $2, 'Salary missing', '{}')`, [P.bm1, P.e1]);
    expect((await db.query<any>(`select count(*)::int c from tasks where dedupe_key = 'test:salary:1'`)).rows[0].c).toBe(0);
    await db.query(`insert into notifications(person_id, kind, message) values ($1, 'payroll', 'pay sheet ready'), ($1, 'task', 'Police verification for SYNTH — not started')`, [P.e1]);
    expect((await db.query<any>(`select count(*)::int c from notifications where message in ('pay sheet ready', 'Police verification for SYNTH — not started')`)).rows[0].c).toBe(0);
    await db.query(`insert into notifications(person_id, kind, message) values ($1, 'task', 'still here'), ($1, 'nudge', 'please send today''s update')`, [P.e1]);
    expect((await db.query<any>(`select count(*)::int c from notifications where message in ('still here', 'please send today''s update')`)).rows[0].c).toBe(2);
    await expectError(as(db, A.e1, `select self_check_in(null)`), /paused by Admin/);
    await expectError(as(db, A.hr, `select set_salary($1, 20000, '2026-11-01', null)`, [P.e1]), /paused by Admin/);
    for (const pg of ['payroll', 'attendance', 'letters', 'adm_compliance'])
      expect((await one(A.admin, `select whoami() j`)).j.hidden_pages).not.toContain(pg);   // gone from the list of pages altogether
  });
});

describe('The scorecard is the measure (D-144/145)', () => {
  it('target achievement is an automatic KPI: null without a target, a percentage with one', async () => {
    await as(db, A.bm1, `select * from set_target('2026-11-01','revenue','person',15000,null,null,$1)`, [P.e1]);
    expect(Number((await db.query<any>(`select app.metric_actual('target_pct_ops', '2026-11-01', app.today(), 'person', null, null, $1, null) v`, [P.e1])).rows[0].v)).toBe(0);
    expect((await db.query<any>(`select app.metric_actual('target_pct_ops', '2026-11-01', app.today(), 'person', null, null, $1, null) v`, [P.e2])).rows[0].v).toBeNull();
  });

  it('Operations and Collections have default scorecards; applying never overwrites a manager’s choice', async () => {
    const d = (await one(A.admin, `select scorecard_defaults() j`)).j;
    const ops = d.departments.find((x: any) => x.department === 'Operations');
    expect(ops.kpis.map((k: any) => [k.name, Number(k.target)])).toEqual([
      ['Target Achievement – Rate %', 80], ['Cases Closed Beyond TAT (over 2 days) – Rate %', 5], ['Average Quality Score – Rate %', 98]]);
    expect(d.departments.find((x: any) => x.department === 'Collections').kpis.length).toBe(3);
    await expectError(as(db, A.bm1, `select scorecard_defaults_apply('Operations')`), /Only HR\/Admin/);
    await db.query(`update persons set department = 'Operations' where id in ($1, $2)`, [P.e1, P.e2]);
    const r1 = (await one(A.hr, `select scorecard_defaults_apply('Operations') j`)).j;
    expect(r1.applied).toBeGreaterThanOrEqual(2);
    expect((await one(A.e1, `select my_scorecard() j`)).j.lines.length).toBe(3);
    const r2 = (await one(A.hr, `select scorecard_defaults_apply('Operations') j`)).j;
    expect(r2.applied).toBe(0);
  });

  it('the reporting manager enters a result for their person; nobody else can', async () => {
    const k = (await db.query<any>(`select id from kpi_catalogue where name = 'Average Quality Score – Rate %'`)).rows[0].id;
    await as(db, A.bm1, `select kpi_entry_for($1, $2, 99, null)`, [P.e1, k]);
    await expectError(as(db, A.e2, `select kpi_entry_for($1, $2, 50, null)`, [P.e1, k]), /Only the reporting manager/);
    const auto = (await db.query<any>(`select id from kpi_catalogue where metric = 'target_pct_ops'`)).rows[0].id;
    await expectError(as(db, A.bm1, `select kpi_entry_for($1, $2, 50, null)`, [P.e1, auto]), /counted automatically/);
    const line = (await one(A.e1, `select my_scorecard() j`)).j.lines.find((l: any) => l.kpi_id === k);
    expect(Number(line.actual)).toBe(99);
    expect(Number(line.pct)).toBe(101);
  });

  it('with a scorecard, only its KPIs count — the old targets count only through the Target Achievement KPI', async () => {
    // e1: target 15000 with no revenue yet = 0%; KPIs: target achievement 0% (auto), quality 101%, TAT not entered
    const ach = Number((await db.query<any>(`select app.person_achievement($1, app.today()) a`, [P.e1])).rows[0].a);
    expect(ach).toBe(50.5);
    // swap the scorecard for one without Target Achievement: the target no longer pulls the score down
    const ids = (await db.query<any>(`select id, name from kpi_catalogue where department = 'Operations' and metric is null and name in ('Average Quality Score – Rate %', 'Cases Closed Beyond TAT (over 2 days) – Rate %', 'Quality Errors – Rate %')`)).rows;
    const attrs = (await db.query<any>(`select array_agg(id) a from (select id from attribute_catalogue where active order by name limit 3) x`)).rows[0].a;
    await as(db, A.bm1, `select scorecard_save($1, 'Operations', $2::jsonb, $3::uuid[])`, [P.e1, JSON.stringify(ids.map((r: any) => ({ kpi_id: r.id, target: r.name.startsWith('Average') ? 98 : 5, cadence: 'monthly', higher_better: r.name.startsWith('Average') }))), attrs]);
    expect(Number((await db.query<any>(`select app.person_achievement($1, app.today()) a`, [P.e1])).rows[0].a)).toBe(101);
    // the score sheet carries each line
    const sheet = (await one(A.bm1, `select score_preview($1, '2026-11-01', 7, 7) j`, [P.e1])).j;
    expect((sheet.sheet ?? sheet).kpi.measures.kpi_lines.length).toBe(3);
  });

  it('a person without a scorecard is still measured on their targets', async () => {
    await db.query(`update kpi_assignment set valid = daterange(lower(valid), lower(valid)) where person_id = $1`, [P.e4]);
    expect((await db.query<any>(`select app.person_achievement($1, app.today()) a`, [P.e4])).rows[0].a).toBeNull();
    await db.query(`insert into target_allocations(month, metric, level, person_id, amount, version, is_current, set_by, reason)
                    select month, metric, level, $1, amount, 1, true, set_by, 'test' from target_allocations where person_id = $2 and is_current limit 1`, [P.e4, P.e1]);
    expect(Number((await db.query<any>(`select app.person_achievement($1, app.today()) a`, [P.e4])).rows[0].a)).toBe(0);
  });
});

describe('Departments and heads (D-146)', () => {
  it('Legal & Compliance and Training exist with their designations; HR/Admin set the head', async () => {
    await as(db, A.hr, `select department_head_set('Training', $1)`, [P.hr]);
    await expectError(as(db, A.bm1, `select department_head_set('Training', $1)`, [P.bm1]), /Only HR\/Admin/);
    const l = (await one(A.admin, `select departments_list() j`)).j;
    expect(l.find((d: any) => d.name === 'Training').head_id).toBe(P.hr);
    expect(l.some((d: any) => d.name === 'Legal & Compliance')).toBe(true);
    const n = (await db.query<any>(`select count(*)::int c from designation_departments where department in ('Training', 'Legal & Compliance')`)).rows[0].c;
    expect(n).toBe(5);
  });
});

describe('The activity log keeps real changes only (D-153)', () => {
  it('re-checking an unchanged task writes nothing to the log', async () => {
    const n = async () => (await db.query<any>(`select count(*)::int c from audit_events where table_name = 'tasks' and action = 'update'`)).rows[0].c;
    await db.query(`select app.task_upsert('assigned', 'task', 'test:noise', $1, $2, 'Same task', '{"a":1}')`, [P.bm1, P.e1]);
    const before = await n();
    for (let i = 0; i < 3; i++) await db.query(`select app.task_upsert('assigned', 'task', 'test:noise', $1, $2, 'Same task', '{"a":1}')`, [P.bm1, P.e1]);
    expect(await n()).toBe(before);
    await db.query(`select app.task_upsert('assigned', 'task', 'test:noise', $1, $2, 'Changed task', '{"a":1}')`, [P.bm1, P.e1]);
    expect(await n()).toBe(before + 1);
  });
});

describe('Data feed for other systems (D-156)', () => {
  it('Admin creates a key; the feed serves performance data with it, refuses without it, and stops when revoked', async () => {
    await expectError(as(db, A.hr, `select api_key_create('Dashboard')`), /Only Admin/);
    const k = (await one(A.admin, `select api_key_create('Dashboard') j`)).j;
    expect(k.key).toMatch(/^crux_[0-9a-f]{48}$/);
    const stored = (await db.query<any>(`select key_hash, prefix from api_keys where id = $1`, [k.id])).rows[0];
    expect(stored.key_hash).not.toContain(k.key.slice(5));                       // only the hash is kept
    await db.exec(`set role anon`);
    try {
      const people = (await db.query<any>(`select api_read($1, 'people') j`, [k.key])).rows[0].j;
      expect(people.count).toBeGreaterThan(5);
      expect(Object.keys(people.data[0])).not.toEqual(expect.arrayContaining(['mobile', 'salary', 'aadhaar']));
      const masters = (await db.query<any>(`select api_read($1, 'masters') j`, [k.key])).rows[0].j;
      expect(masters.data.branches.length).toBeGreaterThan(0);
      for (const r of ['daily', 'collections', 'targets', 'kpis', 'scores', 'weekly_reviews', 'changes'])
        expect((await db.query<any>(`select api_read($1, $2, '2026-10-01', '2026-11-30') j`, [k.key, r])).rows[0].j.resource).toBe(r);
      await expect(db.query(`select api_read('crux_wrong', 'people')`)).rejects.toThrow(/not valid/);
      await expect(db.query(`select api_read($1, 'salaries')`, [k.key])).rejects.toThrow(/Unknown resource/);
      await expect(db.query(`select * from api_keys`)).rejects.toThrow();
    } finally { await db.exec('reset role'); }
    await as(db, A.admin, `select api_key_revoke($1)`, [k.id]);
    await db.exec(`set role anon`);
    try { await expect(db.query(`select api_read($1, 'people')`, [k.key])).rejects.toThrow(/not valid/); } finally { await db.exec('reset role'); }
    expect((await one(A.admin, `select api_keys_list() j`)).j[0].uses).toBeGreaterThan(0);
  });
});
