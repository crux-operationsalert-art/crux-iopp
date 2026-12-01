// iopp-api (D-156): a read-only data feed of the performance tool for other systems (for example a dashboard that
// copies the figures into its own database). One URL, one key per connected system:
//
//   GET https://<project>.supabase.co/functions/v1/iopp-api/<resource>?from=YYYY-MM-DD&to=YYYY-MM-DD&since=<ISO time>&limit=&offset=
//   header  x-api-key: crux_…        (or Authorization: Bearer crux_…)
//
// resources: people, masters, daily, collections, targets, kpis, scores, weekly_reviews, changes. `since` returns only rows
// changed after that time, and every reply carries `next_since` to use on the next call, so polling every minute keeps
// the other system up to date. Keys are created and revoked by Admin in the app (Admin → Data feed (API)); only a hash is stored.
// No salary, identity, document or contact data is ever served.
const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-api-key, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const RESOURCES = ['people', 'masters', 'daily', 'collections', 'targets', 'kpis', 'scores', 'weekly_reviews', 'changes'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'GET') return reply(405, { error: 'Use GET.' });
  const u = new URL(req.url);
  const resource = u.pathname.split('/').filter(Boolean).pop() ?? '';
  if (resource === 'iopp-api' || resource === '') {
    return reply(200, { name: 'CRUX performance data feed', version: 1, resources: RESOURCES,
      usage: 'GET …/iopp-api/<resource>?from=YYYY-MM-DD&to=YYYY-MM-DD&since=<ISO time>&limit=1000&offset=0 with header x-api-key' });
  }
  if (!RESOURCES.includes(resource)) return reply(404, { error: `Unknown resource. Use one of: ${RESOURCES.join(', ')}` });
  const key = (req.headers.get('x-api-key') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '').trim();
  if (!key.startsWith('crux_')) return reply(401, { error: 'Send your API key in the x-api-key header.' });
  const q = (k: string) => u.searchParams.get(k);
  const body = {
    p_key: key, p_resource: resource,
    p_from: q('from'), p_to: q('to'), p_since: q('since'),
    p_limit: q('limit') ? Number(q('limit')) : null, p_offset: q('offset') ? Number(q('offset')) : null,
  };
  const r = await fetch(`${URL_}/rest/v1/rpc/api_read`, {
    method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = 'The data feed is temporarily unavailable.';
    try { const e = JSON.parse(text); if (e?.message) msg = e.message; } catch { /* keep the generic message */ }
    return reply(/key/i.test(msg) ? 401 : 400, { error: msg });
  }
  return new Response(text, { status: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
});
