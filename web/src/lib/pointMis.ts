// D-159: read the client portal's "Point MIS" export (one row per verification point) and turn it into the My day
// figures for one work date: Received, Entry, Closed, Cancelled and pending by age, per client and branch / area.
// Everything happens in the browser: the file (which holds applicants' names, PAN, Aadhaar and phone numbers) is
// never uploaded or stored; only the counts are put into the form. Collections and BOM MSME counts are not in the file.
import { EDGES } from './aging';

export type Unit = 'case' | 'point';
export type MisPoint = { caseId: string; clientCode: string; branch: string; area: string; status: 'pending' | 'closed' | 'cancelled';
  created: string | null; done: string | null };
export type MisGroup = { key: string; clientCode: string; place: string; branches: string[];
  received: number; closed: number; cancelled: number; buckets: number[]; pending: number; points: number; cases: number };
export type MisRead = { points: MisPoint[]; rows: number; skipped: number; dates: { from: string | null; to: string | null }; missing: string[] };

const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const clean = (s: unknown) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t === '-' ? '' : t; };
const COLS = { caseId: ['CASEID', 'CASENO', 'CASENUMBER'], clientCode: ['CLIENTCODE', 'CLIENT', 'CLIENTNAME'], branch: ['BRANCH', 'BRANCHNAME'],
  area: ['AREAOFFICE', 'ZONE', 'REGION'], status: ['STATUS', 'CASESTATUS', 'POINTSTATUS'], report: ['REPORTSTATUS'],
  created: ['CREATEDDATE', 'CREATEDON', 'RECEIVEDDATE', 'INITIATIONDATE'], completed: ['COMPLETEDDATE', 'COMPLETEDON', 'CLOSEDDATE', 'CLOSUREDATE'],
  cancelledOn: ['CANCELLEDDATE', 'CANCELDATE', 'CANCELLATIONDATE'] } as const;
const REQUIRED: (keyof typeof COLS)[] = ['caseId', 'status', 'created'];

/** A date cell as YYYY-MM-DD: an Excel serial number, or text like 02-12-2026, 2026-12-02 or 02/12/2026 10:20. */
export function cellDate(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v) && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);   // Indian order: day first
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const mon = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{4})/);
  if (mon) { const i = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.indexOf(mon[2].toUpperCase()); if (i >= 0) return `${mon[3]}-${String(i / 3 + 1).padStart(2, '0')}-${mon[1].padStart(2, '0')}`; }
  return null;
}

const statusOf = (status: string, report: string, done: string | null, cancelledOn: string | null): MisPoint['status'] => {
  const s = `${status} ${report}`.toUpperCase();
  if (cancelledOn || /CANCEL|WITHDRAW|DUPLICATE|DROPPED/.test(s)) return 'cancelled';
  if (done || /COMPLET|CLOSED|POSITIVE|NEGATIVE|REFER|SUBMITTED|VERIFIED|DONE/.test(s)) return 'closed';
  return 'pending';
};

/** Rows as read from the sheet (arrays). Finds the header row by its column names, so title rows above it are fine. */
export function readPointMis(aoa: unknown[][]): MisRead {
  const hi = aoa.findIndex((r) => { const h = (r ?? []).map(norm); return h.includes('CASEID') && h.includes('STATUS'); });
  const head = hi >= 0 ? aoa[hi].map(norm) : [];
  const col = (k: keyof typeof COLS) => { for (const name of COLS[k]) { const i = head.indexOf(name); if (i >= 0) return i; } return -1; };
  const at = Object.fromEntries((Object.keys(COLS) as (keyof typeof COLS)[]).map((k) => [k, col(k)])) as Record<keyof typeof COLS, number>;
  const missing = REQUIRED.filter((k) => at[k] < 0).map((k) => ({ caseId: 'Case ID', status: 'Status', created: 'Created Date' } as Record<string, string>)[k]);
  if (hi < 0 || missing.length) return { points: [], rows: 0, skipped: 0, dates: { from: null, to: null }, missing: hi < 0 ? ['Case ID', 'Status'] : missing };
  const points: MisPoint[] = []; let skipped = 0;
  for (const r of aoa.slice(hi + 1)) {
    if (!r || r.every((c) => c == null || c === '')) continue;
    const caseId = clean(r[at.caseId]);
    const created = cellDate(r[at.created]);
    if (!caseId || !created) { skipped++; continue; }
    const done = at.completed >= 0 ? cellDate(r[at.completed]) : null;
    const cancelledOn = at.cancelledOn >= 0 ? cellDate(r[at.cancelledOn]) : null;
    const status = statusOf(clean(r[at.status]), at.report >= 0 ? clean(r[at.report]) : '', done, cancelledOn);
    points.push({ caseId, clientCode: clean(at.clientCode >= 0 ? r[at.clientCode] : '') || 'Unknown client', branch: at.branch >= 0 ? clean(r[at.branch]) : '',
      area: at.area >= 0 ? clean(r[at.area]) : '', status, created, done: status === 'pending' ? null : (cancelledOn ?? done) });
  }
  const ds = points.map((p) => p.created!).sort();
  return { points, rows: points.length + skipped, skipped, dates: { from: ds[0] ?? null, to: ds[ds.length - 1] ?? null }, missing: [] };
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
/** Age group (0–1, 1–2, 2–4, 4–7, 7–15, 15+ days) for something received on `from` and still pending on `to`. */
export const bucketOf = (from: string, to: string) => { const d = Math.max(0, daysBetween(from, to)); let j = 0; while (j < EDGES.length - 2 && d >= EDGES[j + 1]) j++; return j; };
/** Where a row belongs: the area office (zone) when given, else the bank branch. */
export const placeOf = (p: Pick<MisPoint, 'area' | 'branch'>) => p.area || p.branch || 'Unknown place';

type Unit_ = { client: string; place: string; branch: string; status: MisPoint['status']; created: string; done: string | null };
/** Cases (all points of one Case ID) or single points, as units to count. A case is closed when all its points are closed
 *  or cancelled (on the last of those dates), cancelled when every point is cancelled, otherwise pending since its first point. */
function units(points: MisPoint[], unit: Unit): Unit_[] {
  if (unit === 'point') return points.map((p) => ({ client: p.clientCode, place: placeOf(p), branch: p.branch, status: p.status, created: p.created!, done: p.done }));
  const by = new Map<string, MisPoint[]>();
  for (const p of points) { const k = p.clientCode + '|' + p.caseId; by.set(k, [...(by.get(k) ?? []), p]); }
  return [...by.values()].map((ps) => {
    const created = ps.map((p) => p.created!).sort()[0];
    const allCancelled = ps.every((p) => p.status === 'cancelled');
    const open = ps.some((p) => p.status === 'pending');
    const done = open ? null : ps.map((p) => p.done ?? created).sort().reverse()[0];
    return { client: ps[0].clientCode, place: placeOf(ps[0]), branch: ps[0].branch, status: allCancelled ? 'cancelled' : open ? 'pending' : 'closed', created, done };
  });
}

/** The day's figures per client and place, as they stood at the end of `date`. Rows received after `date` are ignored. */
export function misFigures(points: MisPoint[], date: string, unit: Unit): MisGroup[] {
  const out = new Map<string, MisGroup>();
  const pts = new Map<string, Set<string>>();
  for (const u of units(points, unit)) {
    if (u.created > date) continue;
    const key = norm(u.client) + '|' + norm(u.place);
    const g = out.get(key) ?? { key, clientCode: u.client, place: u.place, branches: [], received: 0, closed: 0, cancelled: 0, buckets: [0, 0, 0, 0, 0, 0], pending: 0, points: 0, cases: 0 };
    if (u.branch && !g.branches.includes(u.branch)) g.branches.push(u.branch);
    if (u.created === date) g.received++;
    const openAtEnd = u.status === 'pending' || (u.done != null && u.done > date);
    if (!openAtEnd && u.done === date) { if (u.status === 'cancelled') g.cancelled++; else g.closed++; }
    if (openAtEnd) { g.buckets[bucketOf(u.created, date)]++; g.pending++; }
    out.set(key, g);
  }
  for (const p of points) {
    if (p.created! > date) continue;
    const key = norm(p.clientCode) + '|' + norm(placeOf(p));
    const s = pts.get(key) ?? new Set<string>(); s.add(p.caseId); pts.set(key, s);
    const g = out.get(key); if (g) g.points++;
  }
  for (const [k, s] of pts) { const g = out.get(k); if (g) g.cases = s.size; }
  return [...out.values()].sort((a, b) => a.clientCode.localeCompare(b.clientCode) || a.place.localeCompare(b.place));
}

/** Edit distance, for matching "AMRAVATI ZONE" to the location "Amaravati (Sudhir)". */
function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const words = (s: string) => s.toUpperCase().replace(/\(.*?\)/g, ' ').split(/[^A-Z]+/).filter((w) => w.length >= 4 && !['ZONE', 'AREA', 'OFFICE', 'BRANCH', 'REGION', 'RACPC'].includes(w));
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && lev(a, b) <= 1);

export type Target = { client_location_id: string; client: string; location: string; code?: string | null };
/** Client code in the file vs the client in My day: BOM = BOM, IDBI ≈ IDBI BANK, LICHFL = LIC HFL. */
export function clientMatches(code: string, t: Target) {
  const c = norm(code); if (!c) return false;
  return [t.client, t.code ?? ''].map(norm).filter(Boolean).some((n) => n === c || n.replace(/^C/, '') === c || (c.length >= 3 && (n.startsWith(c) || c.startsWith(n))));
}
/** Best My day row for a group: same client, and the place named in the file matches the location; with one row for that
 *  client, that row. Null when it cannot be told (the person chooses). Exact client names win over partial ones. */
export function suggestTarget(g: Pick<MisGroup, 'clientCode' | 'place' | 'branches'>, targets: Target[]): string | null {
  const exact = targets.filter((t) => norm(t.client) === norm(g.clientCode));
  const same = exact.length ? exact : targets.filter((t) => clientMatches(g.clientCode, t));
  if (!same.length) return null;
  const placeWords = [g.place, ...g.branches].flatMap(words);
  const hit = same.filter((t) => words(t.location).some((w) => placeWords.some((p) => sameWord(w, p))));
  if (hit.length === 1) return hit[0].client_location_id;
  return same.length === 1 ? same[0].client_location_id : null;
}
