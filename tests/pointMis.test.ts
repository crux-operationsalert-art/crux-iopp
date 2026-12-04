// D-159: My day "Fill from the portal file" — the Point MIS is read in the browser and turned into the day's counts.
// Invented rows only (no applicant data in the repository).
import { describe, expect, it } from 'vitest';
import { bucketOf, cellDate, misFigures, readPointMis, suggestTarget } from '../web/src/lib/pointMis';
import { dailyMessage } from '../web/src/lib/messages';

const H = ['Branch', 'Case ID', 'Point ID', 'Client Code', 'Branch Type', 'Area Office', 'Applicant Name', 'Point Type', 'Created Date', 'Status', 'Report Status', 'Completed Date'];
const serial = (iso: string) => (Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000 + 0.4;   // Excel date with a time of day
const row = (branch: string, cas: string, code: string, area: string, created: string, status = 'Pending', done: string | number = '-') =>
  [branch, cas, cas + '-' + Math.random().toString(36).slice(2, 6), code, 'OTHER', area, 'TEST APPLICANT', 'Residence Verification', serial(created), status, status, done];

const aoa = [
  ['Point MIS report'], [],
  H,
  row('BOM ALPHA', 'C1', 'BOM', 'AMRAVATI ZONE', '2026-12-03'),                      // received today, 2 points
  row('BOM ALPHA', 'C1', 'BOM', 'AMRAVATI ZONE', '2026-12-03'),
  row('BOM BETA', 'C2', 'BOM', 'AMRAVATI ZONE', '2026-12-01'),                       // 2 days old → 2–4 d
  row('BOM BETA', 'C3', 'BOM', 'AMRAVATI ZONE', '2026-11-20', 'Completed', '03-12-2026'),   // closed today
  row('BOM BETA', 'C4', 'BOM', 'AMRAVATI ZONE', '2026-11-25', 'Cancelled', serial('2026-12-03')),   // cancelled today
  row('BOM BETA', 'C5', 'BOM', 'AMRAVATI ZONE', '2026-11-10'),                       // 23 days → 15+
  row('BOM GAMMA', 'C6', 'BOM', 'NAGPUR ZONE', '2026-12-02'),
  row('IDBI AMRAVATI RAC', 'C7', 'IDBI', '-', '2026-11-26'),                       // no area: the bank branch is the place
  row('BOM ALPHA', 'C8', 'BOM', 'AMRAVATI ZONE', '2026-12-04'),                      // after the date: ignored
  ['', '', '', '', '', '', '', '', '', '', '', ''],
  row('BOM ALPHA', '', 'BOM', 'AMRAVATI ZONE', '2026-12-03'),                        // no Case ID: left out
];
const targets = [
  { client_location_id: 'bom-amr', client: 'BOM', location: 'Amaravati (Sudhir)' }, { client_location_id: 'bom-ngp-a', client: 'BOM', location: 'Nagpur (Sudhir)' },
  { client_location_id: 'bom-ngp-b', client: 'BOM', location: 'Nagpur (Yash)' }, { client_location_id: 'msme', client: 'BOM MSME PRE', location: 'Amaravati (Sudhir)' },
  { client_location_id: 'idbi-amr', client: 'IDBI BANK', location: 'Amaravati (Sudhir)' }, { client_location_id: 'lic', client: 'LIC HFL', location: 'Nagpur (Sudhir)' },
];

describe('Point MIS file → My day', () => {
  it('reads dates written in every way the portal and Excel use', () => {
    expect(cellDate(serial('2026-12-02'))).toBe('2026-12-02');
    expect(cellDate('02-12-2026 10:20')).toBe('2026-12-02');
    expect(cellDate('2026-12-02 10:20:00')).toBe('2026-12-02');
    expect(cellDate('2/12/2026')).toBe('2026-12-02');
    expect(cellDate('02-Dec-2026')).toBe('2026-12-02');
    expect(cellDate('-')).toBeNull();
    expect(cellDate('')).toBeNull();
  });
  it('uses the same age groups as My day (0–1, 1–2, 2–4, 4–7, 7–15, 15+ days)', () => {
    expect([0, 1, 2, 3, 4, 6, 7, 14, 15, 40].map((d) => bucketOf('2026-11-01', new Date(Date.UTC(2026, 10, 1 + d)).toISOString().slice(0, 10)))).toEqual([0, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
  it('finds the header below title rows and leaves out rows without a Case ID', () => {
    const r = readPointMis(aoa);
    expect(r.missing).toEqual([]);
    expect(r.points.length).toBe(9);
    expect(r.skipped).toBe(1);
    expect(r.dates).toEqual({ from: '2026-11-10', to: '2026-12-04' });
    expect(readPointMis([['Name', 'Amount'], ['x', 1]]).missing.length).toBeGreaterThan(0);
  });
  it('counts by case: received, closed and cancelled that day, pending by age at the end of the day', () => {
    const g = misFigures(readPointMis(aoa).points, '2026-12-03', 'case');
    const amr = g.find((x) => x.place === 'AMRAVATI ZONE')!;
    expect([amr.received, amr.closed, amr.cancelled, amr.pending]).toEqual([1, 1, 1, 3]);
    expect(amr.buckets).toEqual([1, 0, 1, 0, 0, 1]);
    expect(amr.points).toBe(6);   // C8 (created on the 4th) is not counted
    const idbi = g.find((x) => x.clientCode === 'IDBI')!;
    expect(idbi.place).toBe('IDBI AMRAVATI RAC');
    expect(idbi.buckets).toEqual([0, 0, 0, 0, 1, 0]);
  });
  it('counts by point when asked: a case with two points is two', () => {
    const amr = misFigures(readPointMis(aoa).points, '2026-12-03', 'point').find((x) => x.place === 'AMRAVATI ZONE')!;
    expect([amr.received, amr.pending]).toEqual([2, 4]);
  });
  it('a case is pending until every point is done; closed on the last date', () => {
    const r = readPointMis([H, row('B', 'K1', 'BOM', 'Z', '2026-12-01', 'Completed', '02-12-2026'), row('B', 'K1', 'BOM', 'Z', '2026-12-01')]);
    expect(misFigures(r.points, '2026-12-03', 'case')[0].pending).toBe(1);
    const r2 = readPointMis([H, row('B', 'K1', 'BOM', 'Z', '2026-12-01', 'Completed', '02-12-2026'), row('B', 'K1', 'BOM', 'Z', '2026-12-01', 'Positive', '03-12-2026')]);
    const day2 = misFigures(r2.points, '2026-12-02', 'case')[0], day3 = misFigures(r2.points, '2026-12-03', 'case')[0];
    expect([day2.closed, day2.pending, day3.closed, day3.pending]).toEqual([0, 1, 1, 0]);
  });
  it('suggests the My day row: same client, matching place; never BOM MSME for BOM; asks when it cannot tell', () => {
    const g = misFigures(readPointMis(aoa).points, '2026-12-03', 'case');
    expect(suggestTarget(g.find((x) => x.place === 'AMRAVATI ZONE')!, targets)).toBe('bom-amr');   // AMRAVATI ≈ Amaravati
    expect(suggestTarget(g.find((x) => x.place === 'NAGPUR ZONE')!, targets)).toBeNull();          // two BOM rows in Nagpur
    expect(suggestTarget(g.find((x) => x.clientCode === 'IDBI')!, targets)).toBe('idbi-amr');       // IDBI ≈ IDBI BANK
    expect(suggestTarget({ clientCode: 'LICHFL', place: 'LIC NAGPUR', branches: [] }, targets)).toBe('lic');   // LICHFL = LIC HFL
    expect(suggestTarget({ clientCode: 'XYZ', place: 'AMRAVATI', branches: [] }, targets)).toBeNull();
  });
  it('the WhatsApp message carries every number: entry, pending with its age split, month to date and collections — no attendance', () => {
    const t = dailyMessage({ date: '2026-12-03', name: 'Test Person', draft: true, lines: [{ zone: '', location: 'Amaravati (Sudhir)', client: 'BOM', entry: 6, logged: 5, closure: 2, cancelled: 1,
      wip: 9, buckets: [6, 0, 3, 0, 0, 0], mtd_entry: 40, mtd_closure: 30, mtd_cancelled: 2 }],
      money: { collected_today: 15000, collected_mtd: 90000, billed_today: 0, billed_mtd: 50000, by: [{ client: 'BOM', place: 'Amaravati', collected: 15000, billed: 0, bills: 0 }] } });
    expect(t).toContain('R 6 · Entry 5 · C 2 · X 1 · Pending 9 (0–1d 6, 2–4d 3)');
    expect(t).toContain('MTD R 40 · C 30 · X 2 · Billable 38');
    expect(t).toContain('*Collections*: today ₹15,000 · MTD ₹90,000');
    expect(t).toContain('Not sent yet');
    expect(t).not.toMatch(/Attendance|Shrinkage/);
  });
});
