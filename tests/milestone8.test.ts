// 10 Nov (later): banks list + validation, data correctness, in-app activity (D-103..D-106).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, clock, expectError, freshDb } from './db';
import { A, P, seed } from './fixtures';

let db: PGlite;
beforeAll(async () => { db = await freshDb(); await seed(db); await clock(db, '2026-11-12T12:00:00+05:30'); });


describe('Data correctness (D-104)', () => {
  it('reports operational gaps for managers (not reported, untallied notes)', async () => {
    const a = (await as(db, A.bm1, `select ops_anomalies() j`))[0].j;
    expect(a).toHaveProperty('not_reported');
    expect(a).toHaveProperty('untallied');
    await expectError(as(db, A.e1, `select ops_anomalies()`), /managers and above/);
  });
});

describe('In-app engagement (D-105)', () => {
  it('records time by hour and shows it to HR/Admin only', async () => {
    await as(db, A.e1, `select record_activity(300)`);   // 5 min, at 12:00 IST (clock set in beforeAll)
    await as(db, A.e1, `select record_activity(120)`);
    const a = (await as(db, A.hr, `select person_activity($1) j`, [P.e1]))[0].j;
    expect(a.total_seconds).toBe(420);
    expect(a.by_hour[12]).toBe(420);
    expect(a.busiest_hour).toBe(12);
    // not visible to a peer / self (only HR + Admin)
    await expectError(as(db, A.e2, `select person_activity($1)`, [P.e1]), /Only HR and Admin/);
    await expectError(as(db, A.e1, `select person_activity($1)`, [P.e1]), /Only HR and Admin/);
    // the table is not readable directly
    await expectError(as(db, A.e1, `select * from app_activity`), /permission denied/);
  });
});

describe('Admin usage report (D-109)', () => {
  it('aggregates in-app time for HR/Admin and refuses others', async () => {
    await as(db, A.e1, `select record_activity(600)`);
    await as(db, A.e2, `select record_activity(300)`);
    const r = (await as(db, A.admin, `select usage_report(30) j`))[0].j;
    expect(r.total_seconds).toBeGreaterThanOrEqual(900);
    expect(r.active_people).toBe(2);
    expect(r.by_hour[12]).toBe(r.total_seconds);   // all activity was at 12:00 IST
    expect(r.people.find((p: any) => p.person_id === P.e1).total_seconds).toBeGreaterThanOrEqual(600);
    await expectError(as(db, A.e1, `select usage_report(30)`), /Only HR and Admin/);
  });
});

describe('Adoption report (D-110)', () => {
  it('summarises sign-up, install, activity and profile completeness by team', async () => {
    const r = (await as(db, A.admin, `select adoption_report(7) j`))[0].j;
    expect(r.overall.total).toBeGreaterThan(0);
    expect(r.overall).toHaveProperty('activated');
    expect(r.overall).toHaveProperty('profile_complete');
    expect(r.overall).toHaveProperty('profile_pending');
    expect(Array.isArray(r.teams)).toBe(true);
    expect(Array.isArray(r.people)).toBe(true);
    await expectError(as(db, A.e1, `select adoption_report(7)`), /Only HR and Admin/);
  });
});
