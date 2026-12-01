-- D-156 (1 Dec 2026): a read-only data feed for other systems ("give me an API link which I can give to my other
-- tool/dashboard which can be used to update the database there in real time"). The edge function iopp-api passes
-- each call here with the caller's key. Keys: one per connected system, created and revoked by Admin, stored as a
-- SHA-256 hash only. Served: performance data and the masters needed to read it. Never served: salary, identity
-- documents or numbers, contact details, chat, or anything from the removed HR functions.
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  created_by uuid references public.persons(id),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  uses bigint not null default 0,
  revoked_at timestamptz
);
alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;

create or replace function public.api_key_create(p_name text) returns jsonb
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare v_key text := 'crux_' || encode(gen_random_bytes(24), 'hex'); v_id uuid;
begin
  if not app.is_admin() then raise exception 'Only Admin can create API keys.' using errcode = '42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Name the system that will use the key.' using errcode = 'P0001'; end if;
  perform set_config('app.reason', 'API key created: ' || p_name, true);
  insert into public.api_keys(name, prefix, key_hash, created_by)
  values (btrim(p_name), left(v_key, 12), encode(digest(v_key, 'sha256'), 'hex'), app.me()) returning id into v_id;
  return jsonb_build_object('id', v_id, 'key', v_key, 'note', 'Copy it now: it is shown only once.');
end $$;

create or replace function public.api_key_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not app.is_admin() then raise exception 'Only Admin can revoke API keys.' using errcode = '42501'; end if;
  perform set_config('app.reason', 'API key revoked', true);
  update public.api_keys set revoked_at = app.clock() where id = p_id and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_keys_list() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.is_admin() then raise exception 'Only Admin can see API keys.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'prefix', k.prefix, 'created_at', k.created_at,
            'created_by', (select full_name from public.persons where id = k.created_by), 'last_used_at', k.last_used_at, 'uses', k.uses,
            'revoked_at', k.revoked_at) order by k.revoked_at nulls first, k.created_at desc), '[]'::jsonb) from public.api_keys k);
end $$;
revoke all on function public.api_key_create(text), public.api_key_revoke(uuid), public.api_keys_list() from public, anon;
grant execute on function public.api_key_create(text), public.api_key_revoke(uuid), public.api_keys_list() to authenticated;

-- the feed itself
create or replace function public.api_read(p_key text, p_resource text, p_from date default null, p_to date default null,
                                           p_since timestamptz default null, p_limit int default null, p_offset int default null) returns jsonb
language plpgsql security definer set search_path = public, app, extensions, pg_temp as $$
declare k public.api_keys; v_to date := coalesce(p_to, app.today()); v_from date; v_lim int := least(greatest(coalesce(p_limit, 1000), 1), 5000);
        v_off int := greatest(coalesce(p_offset, 0), 0); v_rows jsonb; v_next timestamptz;
begin
  select * into k from public.api_keys where key_hash = encode(digest(coalesce(p_key, ''), 'sha256'), 'hex');
  if not found or k.revoked_at is not null then raise exception 'API key not valid (unknown or revoked).' using errcode = '28000'; end if;
  update public.api_keys set last_used_at = now(), uses = uses + 1 where id = k.id;
  v_from := coalesce(p_from, date_trunc('month', v_to)::date);
  if v_to - v_from > 400 then raise exception 'Ask for at most 400 days at a time.' using errcode = 'P0001'; end if;

  if p_resource = 'people' then
    select jsonb_agg(x), max((x->>'updated_at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('person_id', p.id, 'name', p.full_name, 'designation', p.designation, 'department', app.person_department(p.id),
               'type', p.resource_type, 'status', p.status, 'joined_on', p.joined_on, 'exited_on', p.exited_on,
               'roles', (select coalesce(jsonb_agg(distinct ra.role), '[]'::jsonb) from public.role_assignments ra where ra.person_id = p.id and ra.valid @> app.today()),
               'managers', (select coalesce(jsonb_agg(jsonb_build_object('manager_id', r.manager_id, 'function', r.function)), '[]'::jsonb)
                              from public.reporting_lines r where r.person_id = p.id and r.valid @> app.today()),
               'updated_at', p.created_at) x
        from public.persons p where p_since is null or p.created_at > p_since
       order by p.full_name limit v_lim offset v_off) s;
  elsif p_resource = 'masters' then
    v_rows := jsonb_build_object(
      'zones', (select coalesce(jsonb_agg(jsonb_build_object('zone_id', id, 'code', code, 'name', name, 'active', active) order by sort_order, name), '[]') from public.zones),
      'branches', (select coalesce(jsonb_agg(jsonb_build_object('branch_id', b.id, 'code', b.code, 'name', b.name, 'type', b.branch_type, 'state', b.state, 'active', b.active,
                     'zone_id', (select bz.zone_id from public.branch_zones bz where bz.branch_id = b.id and bz.valid @> app.today() limit 1)) order by b.sort_order, b.name), '[]') from public.branches b),
      'clients', (select coalesce(jsonb_agg(jsonb_build_object('client_id', id, 'code', code, 'name', name, 'active', active) order by sort_order, name), '[]') from public.clients),
      'client_locations', (select coalesce(jsonb_agg(jsonb_build_object('client_location_id', cl.id, 'client_id', cl.client_id, 'branch_id', cl.branch_id,
                     'location', l.name, 'process', pr.name, 'valid', cl.valid::text)), '[]')
                     from public.client_locations cl join public.locations l on l.id = cl.location_id left join public.processes pr on pr.id = cl.process_id),
      'kpi_library', (select coalesce(jsonb_agg(jsonb_build_object('kpi_id', id, 'department', department, 'name', name, 'unit', unit, 'cadence', cadence,
                     'higher_better', higher_better, 'automatic', metric is not null, 'active', active) order by department, name), '[]') from public.kpi_catalogue));
    v_next := now();
  elsif p_resource = 'daily' then
    select jsonb_agg(x), max((x->>'updated_at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('line_id', m.id, 'date', m.work_date, 'person_id', m.person_id, 'client_id', m.client_id, 'branch_id', m.branch_id, 'zone_id', m.zone_id,
               'client_location_id', m.client_location_id, 'received', m.entry, 'closed', m.closure, 'cancelled', m.cancelled, 'net_actioned', m.net_actioned,
               'rate', m.rate, 'revenue', m.revenue, 'pending_by_age', jsonb_build_object('0_1', pl.tat_0_1, '1_2', pl.tat_1_2, '2_4', pl.tat_2_4, '4_7', pl.tat_4_7,
               '7_15', pl.tat_7_15, '15_plus', pl.tat_15p), 'source', m.source, 'updated_at', pl.updated_at) x
        from public.v_line_metrics m join public.productivity_lines pl on pl.id = m.id
       where m.work_date between v_from and v_to and (p_since is null or pl.updated_at > p_since)
       order by pl.updated_at, m.id limit v_lim offset v_off) s;
  elsif p_resource = 'collections' then
    select jsonb_agg(x), max((x->>'updated_at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('id', d.id, 'date', d.entry_date, 'person_id', d.person_id, 'branch_id', d.branch_id, 'client_id', d.client_id,
               'bills_count', d.bill_count, 'bills_amount', d.bill_amount,
               'received', jsonb_build_object('lt30', d.rcv_lt30, '30_90', d.rcv_30_90, '90_180', d.rcv_90_180, 'gt180', d.rcv_gt180),
               'reconciled', jsonb_build_object('lt30', d.rec_lt30, '30_90', d.rec_30_90, '90_180', d.rec_90_180, 'gt180', d.rec_gt180),
               'updated_at', coalesce(d.updated_at, d.created_at)) x
        from public.collection_daily d
       where d.entry_date between v_from and v_to and (p_since is null or coalesce(d.updated_at, d.created_at) > p_since)
       order by coalesce(d.updated_at, d.created_at), d.id limit v_lim offset v_off) s;
  elsif p_resource = 'targets' then
    select jsonb_agg(x), max((x->>'updated_at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('target_id', t.id, 'month', t.month, 'metric', t.metric, 'level', t.level, 'zone_id', t.zone_id, 'branch_id', t.branch_id,
               'person_id', t.person_id, 'client_id', t.client_id, 'amount', t.amount, 'version', t.version, 'updated_at', t.created_at) x
        from public.target_allocations t
       where t.is_current and t.month between date_trunc('month', v_from)::date and v_to and (p_since is null or t.created_at > p_since)
       order by t.created_at, t.id limit v_lim offset v_off) s;
  elsif p_resource = 'kpis' then
    select jsonb_agg(x), max(now()) into v_rows, v_next from (
      select jsonb_build_object('person_id', p.id, 'month', date_trunc('month', v_to)::date, 'lines', app.kpi_lines(p.id, v_to),
               'achievement_pct', app.person_achievement(p.id, v_to)) x
        from public.persons p
       where p.status <> 'exited' and exists (select 1 from public.kpi_assignment a where a.person_id = p.id and a.valid @> v_to)
       order by p.full_name limit v_lim offset v_off) s;
  elsif p_resource = 'scores' then
    select jsonb_agg(x), max((x->>'updated_at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('person_id', s.person_id, 'month', s.month, 'kpi_score', s.kpi_final, 'attribute_score', s.attr_final, 'monthly_score', s.final,
               'status', s.status, 'scored_by', s.scored_by, 'scored_at', s.scored_at, 'locked_at', s.locked_at, 'acknowledged_at', s.ack_at,
               'self_kpi', s.self_kpi, 'self_attribute', s.self_attr, 'updated_at', s.updated_at) x
        from public.monthly_scores s
       where s.month between date_trunc('month', v_from)::date and v_to and s.status in ('submitted', 'locked')
         and (p_since is null or s.updated_at > p_since)
       order by s.updated_at limit v_lim offset v_off) s;
  elsif p_resource = 'weekly_reviews' then
    select jsonb_agg(x), max((x->>'updated_at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('person_id', w.person_id, 'week_start', w.week_start, 'commitment_pct', w.commitment_pct, 'achievement_pct', w.achievement_pct,
               'reviewed_by', w.reviewed_by, 'updated_at', w.updated_at) x
        from public.weekly_reviews w
       where w.week_start between v_from - 6 and v_to and (p_since is null or w.updated_at > p_since)
       order by w.updated_at limit v_lim offset v_off) s;
  elsif p_resource = 'changes' then
    -- what changed, not the values: tells the other system which resource to fetch again
    select jsonb_agg(x), max((x->>'at')::timestamptz) into v_rows, v_next from (
      select jsonb_build_object('at', a.at, 'table', a.table_name, 'row_id', a.row_id, 'action', a.action) x
        from public.audit_events a
       where a.at > coalesce(p_since, now() - interval '1 day')
         and a.table_name in ('productivity_lines', 'collection_daily', 'target_allocations', 'kpi_assignment', 'kpi_entry', 'monthly_scores',
                              'weekly_reviews', 'persons', 'reporting_lines', 'certifications', 'clients', 'branches', 'zones', 'client_locations')
       order by a.at limit v_lim offset v_off) s;
  else
    raise exception 'Unknown resource. Use people, masters, daily, collections, targets, kpis, scores, weekly_reviews or changes.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('resource', p_resource, 'from', v_from, 'to', v_to, 'since', p_since, 'limit', v_lim, 'offset', v_off,
    'count', case when p_resource = 'masters' then null else jsonb_array_length(coalesce(v_rows, '[]'::jsonb)) end,
    'next_since', coalesce(v_next, p_since), 'generated_at', now(), 'data', coalesce(v_rows, '[]'::jsonb));
end $$;
revoke all on function public.api_read(text, text, date, date, timestamptz, int, int) from public;
grant execute on function public.api_read(text, text, date, date, timestamptz, int, int) to anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_trigger g join pg_proc f on f.oid = g.tgfoid where g.tgrelid = 'public.api_keys'::regclass and f.proname = 'audit') then
    create trigger audit_api_keys after insert or update of revoked_at on public.api_keys for each row execute function app.audit();
  end if;
end $$;
