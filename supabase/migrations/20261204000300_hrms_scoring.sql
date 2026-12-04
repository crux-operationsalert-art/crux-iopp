-- D-161 (4 Dec 2026): monthly scoring per the CRUX Performance Management HRMS Functional Specification.
-- Owner, 4 Dec: "I trust your decisions so you answer them with best". Decisions (docs/DECISIONS.md D-161):
--   PD-01  3 to 5 scored KPIs per person (from the person's scorecard); observation KPIs shown, weight 0.
--   PD-02  every Attribute A-1..A-5 is scored 0, 0.5, 1, 1.5 or 2 (Annexure C sub-scale not used).
--   PD-03  any Attribute point above 0 needs a named evidence ID (covers the "score of 10" rule).
--   PD-04  K = sum over scored KPIs of (anchor / 2) x (10 / n); stored to 4 places, shown to 2 (7.875 -> 7.88).
--   PD-05  equal weights only until a registered weighting is approved.
--   PD-06  manager misses the lock: the Functional Head scores within 2 further working days; then "Unscored —
--          policy owner action" (never an automatic zero); Admin (Business Excellence) may score it with a reason.
--   PD-07  a target change before the quarter midpoint changes only later months' milestones; past months stay.
--   M = 0.75 K + 0.25 Att. Score Lock: 23:59 IST on the 3rd working day of the next month (automatic).
--   Functional Head = the manager's own manager; countersigns when Att > 7.5, before the score locks.
--   Goal sheet: per quarter; issued, acknowledged, locked at the end of Day 10; if none, a standard one is applied.
--   Disputes: raise within 10 working days of publication; manager 5, Functional Head 5, Admin (appeal) 10.
-- Applies to months from scoring_config.cfg->>'hrms_from' (default 2027-01-01); earlier months keep the old method.

-- ---------------------------------------------------------------- settings and calendar helpers
update public.scoring_config set cfg = cfg || jsonb_build_object('hrms_from', coalesce(cfg->>'hrms_from', '2027-01-01'), 'countersign_above', coalesce((cfg->>'countersign_above')::numeric, 7.5))
 where id;
create or replace function app.hrms_from() returns date language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select (cfg->>'hrms_from')::date from public.scoring_config where id), '2027-01-01'::date) $$;
create or replace function app.is_hrms(p_month date) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select date_trunc('month', p_month)::date >= app.hrms_from() $$;

/** The date p_n working days after p_from (p_n >= 1). */
create or replace function app.wd_after(p_from date, p_n int) returns date language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d date := p_from; k int := 0;
begin
  loop d := d + 1; if app.is_working_day(d) then k := k + 1; end if; exit when k >= greatest(p_n, 1); end loop;
  return d;
end $$;
/** The k-th working day of a month. */
create or replace function app.nth_wd(p_month date, p_k int) returns date language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d date := date_trunc('month', p_month)::date; k int := 0;
begin
  loop if app.is_working_day(d) then k := k + 1; end if; exit when k >= p_k; d := d + 1; end loop;
  return d;
end $$;
/** Score Lock: 23:59 IST on the 3rd working day of the following month (returned as the next midnight). */
create or replace function app.score_lock_at(p_month date) returns timestamptz language sql stable security definer set search_path = public, app, pg_temp as $$
  select ((app.nth_wd((date_trunc('month', p_month) + interval '1 month')::date, 3) + 1)::timestamp) at time zone app.tz() $$;
/** Functional Head fallback: two further working days after the Score Lock date. */
create or replace function app.score_fallback_at(p_month date) returns timestamptz language sql stable security definer set search_path = public, app, pg_temp as $$
  select ((app.wd_after(app.nth_wd((date_trunc('month', p_month) + interval '1 month')::date, 3), 2) + 1)::timestamp) at time zone app.tz() $$;
/** Functional Head of a person: the manager's own manager(s). */
create or replace function app.fh_of(p_person uuid) returns setof uuid language sql stable security definer set search_path = public, app, pg_temp as $$
  select distinct f from app.managers_of(p_person) m, lateral app.managers_of(m) f where f <> p_person $$;
create or replace function app.is_fh(p_person uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.me() in (select app.fh_of(p_person)) $$;
create or replace function app.is_rm(p_person uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.me() in (select app.managers_of(p_person)) $$;
create or replace function app.quarter_of(p_date date) returns date language sql immutable as $$ select date_trunc('quarter', p_date)::date $$;
/** Goal sheets lock at the end of Day 10 of the quarter. */
create or replace function app.goal_lock_at(p_quarter date) returns timestamptz language sql stable security definer set search_path = public, app, pg_temp as $$
  select ((date_trunc('quarter', p_quarter)::date + 10)::timestamp) at time zone app.tz() $$;
create or replace function app.quarter_mid(p_quarter date) returns date language sql immutable as $$
  select (date_trunc('quarter', p_quarter) + interval '45 days')::date $$;

-- ---------------------------------------------------------------- the five Attributes (spec 3.2)
create table if not exists public.attribute_defs (
  code text primary key, name text not null, kind text not null check (kind in ('mandatory', 'personal_growth')),
  measures text not null, evidence text not null, sort int not null);
alter table public.attribute_defs enable row level security;
drop policy if exists read_attribute_defs on public.attribute_defs;
create policy read_attribute_defs on public.attribute_defs for select to authenticated using (true);
grant select on public.attribute_defs to authenticated;
insert into public.attribute_defs values
 ('A-1', 'Process and control discipline', 'mandatory', 'SOP conformance; escalation within defined windows; no open audit observation attributable to the role.', 'Assurance audit log and escalation register.', 1),
 ('A-2', 'Data and reporting hygiene', 'mandatory', 'MIS submitted complete and on time; system record accurate; no retrospective data edits.', 'MIS submission log and system audit trail.', 2),
 ('A-3', 'Organisational contribution beyond the role', 'mandatory', 'Verified cross-functional contribution with a named requesting role and a measurable outcome.', 'Named artefact ID; requester and outcome recorded.', 3),
 ('A-4', 'Personal growth — capability', 'personal_growth', 'Progress against the registered development milestone for the quarter.', 'Registered development milestone and evidence artefact.', 4),
 ('A-5', 'Personal growth — institutional build', 'personal_growth', 'An adopted SOP, reusable tool, published analysis or training asset used beyond the originating team.', 'Named adopted / used artefact; production or adoption evidence.', 5)
on conflict (code) do update set name = excluded.name, kind = excluded.kind, measures = excluded.measures, evidence = excluded.evidence, sort = excluded.sort;

-- ---------------------------------------------------------------- quarterly goal sheets
create table if not exists public.goal_sheets (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.persons(id),
  quarter date not null check (quarter = date_trunc('quarter', quarter)::date),
  status text not null default 'draft' check (status in ('draft', 'issued', 'locked')),
  defaulted boolean not null default false,
  issued_by uuid references public.persons(id), issued_at timestamptz,
  ack_at timestamptz, ack_note text,
  locked_at timestamptz, revision int not null default 0, revised_note text,
  created_by uuid references public.persons(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (person_id, quarter));
create table if not exists public.goal_kpis (
  id uuid primary key default gen_random_uuid(),
  sheet_id uuid not null references public.goal_sheets(id) on delete cascade,
  kpi_id uuid not null references public.kpi_catalogue(id),
  name text not null, unit text, higher_better boolean not null default true,
  target numeric not null check (target >= 0), basis text,
  m1 numeric not null check (m1 >= 0), m2 numeric not null check (m2 >= 0), m3 numeric not null check (m3 >= 0),
  observation boolean not null default false, sort int not null default 0,
  unique (sheet_id, kpi_id));
create table if not exists public.goal_growth (
  sheet_id uuid not null references public.goal_sheets(id) on delete cascade,
  code text not null check (code in ('A-4', 'A-5')), milestone text not null, completion text not null,
  primary key (sheet_id, code));
alter table public.goal_sheets enable row level security;
alter table public.goal_kpis enable row level security;
alter table public.goal_growth enable row level security;
revoke all on public.goal_sheets, public.goal_kpis, public.goal_growth from anon, authenticated;

-- ---------------------------------------------------------------- monthly score: new columns, states
alter table public.monthly_scores add column if not exists scheme text not null default 'v1';
alter table public.monthly_scores add column if not exists kpi_items jsonb;
alter table public.monthly_scores add column if not exists attr_items jsonb;
alter table public.monthly_scores add column if not exists self_kpi_items jsonb;
alter table public.monthly_scores add column if not exists self_attr_items jsonb;
alter table public.monthly_scores add column if not exists countersign text not null default 'not_needed';
alter table public.monthly_scores add column if not exists countersigned_by uuid references public.persons(id);
alter table public.monthly_scores add column if not exists countersigned_at timestamptz;
alter table public.monthly_scores add column if not exists countersign_note text;
alter table public.monthly_scores add column if not exists scored_as text;           -- manager | functional_head | admin
alter table public.monthly_scores add column if not exists flags jsonb;               -- overlap of evidence between KPI and Attribute
alter table public.monthly_scores add column if not exists reopened_reason text;
alter table public.monthly_scores drop constraint if exists monthly_scores_status_check;
alter table public.monthly_scores add constraint monthly_scores_status_check check (status in ('self', 'scored', 'locked', 'unscored'));
alter table public.monthly_scores drop constraint if exists monthly_scores_countersign_check;
alter table public.monthly_scores add constraint monthly_scores_countersign_check check (countersign in ('not_needed', 'pending', 'done', 'returned'));

-- months on the new scheme can only be written by the new functions (which set scheme = 'hrms')
create or replace function app.hrms_guard() returns trigger language plpgsql as $$
begin
  if app.is_hrms(new.month) and new.scheme <> 'hrms' then
    raise exception 'From % scores are given on the new form (goal sheet, KPI anchors and attributes with evidence).', to_char(app.hrms_from(), 'FMMonth YYYY') using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists hrms_guard on public.monthly_scores;
create trigger hrms_guard before insert or update on public.monthly_scores for each row execute function app.hrms_guard();

-- ---------------------------------------------------------------- goal sheets: read, save, issue, acknowledge
create or replace function app.can_set_goals(p_person uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.is_admin() or app.is_rm(p_person) $$;
create or replace function app.can_see_goals(p_person uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_person = app.me() or app.is_admin() or app.has_role('hr_admin') or app.is_rm(p_person) or app.is_fh(p_person) or app.sees_all() $$;

create or replace function app.goal_sheet_json(p_sheet uuid) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', g.id, 'person_id', g.person_id, 'quarter', g.quarter, 'status', g.status, 'defaulted', g.defaulted,
    'issued_at', g.issued_at, 'issued_by', (select full_name from public.persons where id = g.issued_by), 'ack_at', g.ack_at, 'ack_note', g.ack_note,
    'locked_at', g.locked_at, 'lock_at', app.goal_lock_at(g.quarter), 'revision', g.revision, 'revised_note', g.revised_note,
    'kpis', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'kpi_id', k.kpi_id, 'name', k.name, 'unit', k.unit, 'higher_better', k.higher_better,
              'target', k.target, 'basis', k.basis, 'm1', k.m1, 'm2', k.m2, 'm3', k.m3, 'observation', k.observation) order by k.sort, k.name), '[]') from public.goal_kpis k where k.sheet_id = g.id),
    'growth', (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'milestone', x.milestone, 'completion', x.completion) order by x.code), '[]') from public.goal_growth x where x.sheet_id = g.id))
  from public.goal_sheets g where g.id = p_sheet $$;

/** The person's KPIs on their scorecard for the quarter, as a starting point (target, and milestones: a rate repeats, a volume splits in three). */
create or replace function app.goal_suggest(p_person uuid, p_quarter date) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('kpi_id', c.id, 'name', c.name, 'unit', c.unit, 'higher_better', coalesce(a.higher_better, c.higher_better),
           -- the scorecard target is monthly: a rate stays the same for the quarter, a volume is three months' worth
           'target', case when c.unit = '%' or c.name ilike '%rate%' then coalesce(a.target, 0) else coalesce(a.target, 0) * 3 end, 'basis', 'Scorecard target',
           'm1', coalesce(a.target, 0), 'm2', coalesce(a.target, 0), 'm3', coalesce(a.target, 0),
           'observation', false) order by c.name), '[]')
    from public.kpi_assignment a join public.kpi_catalogue c on c.id = a.kpi_id
   where a.person_id = p_person and a.valid && daterange(p_quarter, (p_quarter + interval '3 months')::date) $$;

create or replace function public.goal_sheet_get(p_person uuid, p_quarter date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare q date := app.quarter_of(p_quarter); s public.goal_sheets;
begin
  if not app.can_see_goals(p_person) then raise exception 'You cannot see this goal sheet.' using errcode = '42501'; end if;
  select * into s from public.goal_sheets where person_id = p_person and quarter = q;
  return jsonb_build_object('person_id', p_person, 'name', (select full_name from public.persons where id = p_person), 'quarter', q,
    'lock_at', app.goal_lock_at(q), 'midpoint', app.quarter_mid(q), 'today', app.today(),
    'sheet', case when s.id is null then null else app.goal_sheet_json(s.id) end,
    'suggested', case when s.id is null then app.goal_suggest(p_person, q) else null end,
    'catalogue', case when app.can_set_goals(p_person) then (select coalesce(jsonb_agg(jsonb_build_object('kpi_id', c.id, 'name', c.name, 'unit', c.unit, 'department', c.department, 'higher_better', c.higher_better) order by c.department, c.name), '[]')
                    from public.kpi_catalogue c where c.active) end,
    'attributes', (select jsonb_agg(to_jsonb(d) order by d.sort) from public.attribute_defs d),
    'can_edit', app.can_set_goals(p_person) and (s.id is null or s.status <> 'locked' or app.today() < app.quarter_mid(q)),
    'mine', p_person = app.me());
end $$;

/** Save the goal sheet (manager or Admin). Before the lock anything may change; after the lock (a revision, before the
 *  quarter midpoint) only milestones of months after the current one, and targets, may change — never past months (PD-07). */
create or replace function public.goal_sheet_save(p_person uuid, p_quarter date, p_kpis jsonb, p_growth jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q date := app.quarter_of(p_quarter); s public.goal_sheets; k jsonb; g jsonb; v_cur int; old public.goal_kpis; i int := 0;
begin
  if not app.can_set_goals(p_person) then raise exception 'Only the person''s manager or Admin can set the goal sheet.' using errcode = '42501'; end if;
  if jsonb_typeof(p_kpis) <> 'array' then raise exception 'KPIs are missing.' using errcode = '22023'; end if;
  select * into s from public.goal_sheets where person_id = p_person and quarter = q for update;
  if s.id is not null and s.status = 'locked' then
    if app.today() >= app.quarter_mid(q) then raise exception 'The goal sheet is locked and the quarter midpoint has passed; changes apply from next quarter.' using errcode = 'P0001'; end if;
    if coalesce(btrim(p_note), '') = '' then raise exception 'Give the reason for changing a locked goal sheet.' using errcode = 'P0001'; end if;
  end if;
  if s.id is null then
    insert into public.goal_sheets(person_id, quarter, created_by) values (p_person, q, app.me()) returning * into s;
  end if;
  v_cur := case when s.status = 'locked' then (extract(month from app.today())::int - extract(month from q)::int) + 1 else 0 end;   -- months already under way
  perform set_config('app.reason', coalesce('Goal sheet: ' || nullif(btrim(p_note), ''), 'Goal sheet saved'), true);
  if s.status = 'locked' then
    -- a revision: kept KPIs only, past and current months fixed
    for k in select * from jsonb_array_elements(p_kpis) loop
      select * into old from public.goal_kpis where sheet_id = s.id and kpi_id = (k->>'kpi_id')::uuid;
      if old.id is null then raise exception 'A KPI cannot be added to a locked goal sheet.' using errcode = 'P0001'; end if;
      if (v_cur >= 1 and (k->>'m1')::numeric is distinct from old.m1) or (v_cur >= 2 and (k->>'m2')::numeric is distinct from old.m2) or (v_cur >= 3 and (k->>'m3')::numeric is distinct from old.m3) then
        raise exception 'Milestones of months already under way cannot change (%).', old.name using errcode = 'P0001';
      end if;
      update public.goal_kpis set target = (k->>'target')::numeric, m1 = (k->>'m1')::numeric, m2 = (k->>'m2')::numeric, m3 = (k->>'m3')::numeric,
             basis = nullif(btrim(k->>'basis'), '') where id = old.id;
    end loop;
    update public.goal_sheets set revision = revision + 1, revised_note = btrim(p_note), updated_at = app.clock() where id = s.id;
  else
    delete from public.goal_kpis where sheet_id = s.id;
    for k in select * from jsonb_array_elements(p_kpis) loop
      i := i + 1;
      if coalesce((k->>'target')::numeric, -1) < 0 or coalesce((k->>'m1')::numeric, -1) < 0 or coalesce((k->>'m2')::numeric, -1) < 0 or coalesce((k->>'m3')::numeric, -1) < 0 then
        raise exception 'Give a target and the three monthly milestones for every KPI.' using errcode = 'P0001';
      end if;
      insert into public.goal_kpis(sheet_id, kpi_id, name, unit, higher_better, target, basis, m1, m2, m3, observation, sort)
      select s.id, c.id, c.name, c.unit, coalesce((k->>'higher_better')::boolean, c.higher_better), (k->>'target')::numeric, nullif(btrim(k->>'basis'), ''),
             (k->>'m1')::numeric, (k->>'m2')::numeric, (k->>'m3')::numeric, coalesce((k->>'observation')::boolean, false), i
        from public.kpi_catalogue c where c.id = (k->>'kpi_id')::uuid;
      if not found then raise exception 'Unknown KPI.' using errcode = 'P0001'; end if;
    end loop;
    delete from public.goal_growth where sheet_id = s.id;
    for g in select * from jsonb_array_elements(coalesce(p_growth, '[]')) loop
      if coalesce(btrim(g->>'milestone'), '') <> '' then
        insert into public.goal_growth(sheet_id, code, milestone, completion) values (s.id, g->>'code', btrim(g->>'milestone'), coalesce(nullif(btrim(g->>'completion'), ''), 'Evidence artefact named at scoring'));
      end if;
    end loop;
    update public.goal_sheets set updated_at = app.clock() where id = s.id;
  end if;
  return app.goal_sheet_json(s.id);
end $$;

create or replace function app.goal_sheet_check(p_sheet uuid) returns text language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when (select count(*) from public.goal_kpis where sheet_id = p_sheet and not observation) < 3 then 'A goal sheet needs at least 3 scored KPIs.'
    when (select count(*) from public.goal_kpis where sheet_id = p_sheet and not observation) > 5 then 'A goal sheet has at most 5 scored KPIs (mark the rest as observation).'
    when (select count(*) from public.goal_growth where sheet_id = p_sheet) < 2 then 'Write both personal-growth milestones (A-4 capability and A-5 institutional build), each with a defined completion state.'
    else null end $$;

create or replace function public.goal_sheet_issue(p_person uuid, p_quarter date) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s public.goal_sheets; v_err text;
begin
  if not app.can_set_goals(p_person) then raise exception 'Only the person''s manager or Admin can issue the goal sheet.' using errcode = '42501'; end if;
  select * into s from public.goal_sheets where person_id = p_person and quarter = app.quarter_of(p_quarter) for update;
  if s.id is null then raise exception 'Save the goal sheet first.' using errcode = 'P0002'; end if;
  if s.status = 'locked' then raise exception 'This goal sheet is already locked.' using errcode = 'P0001'; end if;
  v_err := app.goal_sheet_check(s.id); if v_err is not null then raise exception '%', v_err using errcode = 'P0001'; end if;
  update public.goal_sheets set status = 'issued', issued_by = app.me(), issued_at = app.clock(), ack_at = null, updated_at = app.clock() where id = s.id;
  insert into public.notifications(person_id, kind, message, link)
  values (p_person, 'review', 'Your goal sheet for ' || to_char(s.quarter, 'FMMon') || '–' || to_char(s.quarter + interval '2 months', 'FMMon YYYY') || ' is ready. Read it and acknowledge it before it locks on day 10 of the quarter.', '/goals');
  return app.goal_sheet_json(s.id);
end $$;

create or replace function public.goal_sheet_ack(p_quarter date, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s public.goal_sheets;
begin
  select * into s from public.goal_sheets where person_id = app.me() and quarter = app.quarter_of(p_quarter) for update;
  if s.id is null or s.status = 'draft' then raise exception 'Your goal sheet has not been issued yet.' using errcode = 'P0002'; end if;
  update public.goal_sheets set ack_at = app.clock(), ack_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = app.clock() where id = s.id;
  insert into public.notifications(person_id, kind, message, link)
  select m, 'review', (select full_name from public.persons where id = s.person_id) || ' acknowledged their goal sheet' || coalesce(': "' || nullif(btrim(p_note), '') || '"', '.'), '/goals'
    from app.managers_of(s.person_id) m;
  return app.goal_sheet_json(s.id);
end $$;

/** People whose goal sheet I set (my direct reports; Admin: everyone with a scorecard), with the sheet status. */
create or replace function public.goal_sheets_team(p_quarter date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare q date := app.quarter_of(p_quarter);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('person_id', p.id, 'name', p.full_name, 'designation', p.designation,
            'status', coalesce(g.status, 'none'), 'issued_at', g.issued_at, 'ack_at', g.ack_at, 'defaulted', g.defaulted,
            'kpis', (select count(*) from public.goal_kpis k where k.sheet_id = g.id and not k.observation),
            'suggested', (select count(*) from public.kpi_assignment a where a.person_id = p.id and a.valid && daterange(q, (q + interval '3 months')::date))) order by p.full_name), '[]')
    from public.persons p left join public.goal_sheets g on g.person_id = p.id and g.quarter = q
   where p.status = 'active' and p.id <> app.me()
     and (app.is_rm(p.id) or (app.is_admin() and exists (select 1 from public.kpi_assignment a where a.person_id = p.id and a.valid && daterange(q, (q + interval '3 months')::date)))));
end $$;

-- ---------------------------------------------------------------- monthly scoring
create or replace function app.half_step(v numeric) returns boolean language sql immutable as $$ select v is not null and v between 0 and 2 and (v * 2) = round(v * 2) $$;

/** K, Att and M from the items (PD-04). Observation KPIs carry no weight. */
create or replace function app.hrms_calc(p_kpis jsonb, p_attrs jsonb) returns jsonb language sql immutable as $$
  with k as (select (x->>'score')::numeric s from jsonb_array_elements(coalesce(p_kpis, '[]')) x where not coalesce((x->>'observation')::boolean, false)),
       a as (select (x->>'score')::numeric s from jsonb_array_elements(coalesce(p_attrs, '[]')) x),
       kv as (select case when (select count(*) from k) = 0 then null else round((select sum(s / 2) from k) * 10.0 / (select count(*) from k), 4) end v),
       av as (select round(coalesce(sum(s), 0), 4) v from a)
  select jsonb_build_object('k', (select v from kv), 'att', (select v from av),
    'm', case when (select v from kv) is null then null else round(0.75 * (select v from kv) + 0.25 * (select v from av), 4) end) $$;

/** This month's milestone of a goal KPI: m1, m2 or m3 by the month's position in the quarter. */
create or replace function app.milestone(k public.goal_kpis, p_month date) returns numeric language sql immutable as $$
  select case (extract(month from p_month)::int - 1) % 3 when 0 then k.m1 when 1 then k.m2 else k.m3 end $$;

/** Anchor the system suggests from the measured result vs the month's milestone (the manager decides). */
create or replace function app.anchor_suggest(p_actual numeric, p_milestone numeric, p_higher boolean) returns numeric language sql immutable as $$
  select case when p_actual is null or p_milestone is null then null
    when p_higher then case when p_actual >= p_milestone then 2 when p_milestone > 0 and p_actual >= p_milestone * 0.5 then 1 else 0 end
    else case when p_actual <= p_milestone then 2 when p_actual <= greatest(p_milestone * 1.5, p_milestone + 1) then 1 else 0 end end $$;

create or replace function app.hrms_role(p_person uuid, p_month date) returns text language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare n timestamptz := app.clock(); r public.monthly_scores;
begin
  select * into r from public.monthly_scores where person_id = p_person and month = date_trunc('month', p_month)::date;
  if r.status = 'locked' then return null; end if;
  if r.reopened_reason is not null and (app.is_rm(p_person) or app.is_admin()) then return case when app.is_rm(p_person) then 'manager' else 'admin' end; end if;
  if n < ((date_trunc('month', p_month) + interval '1 month')::date - 3)::timestamp at time zone app.tz() then return null; end if;   -- opens 3 days before month end
  if n < app.score_lock_at(p_month) and app.is_rm(p_person) then return 'manager'; end if;
  if n >= app.score_lock_at(p_month) and n < app.score_fallback_at(p_month) and app.is_fh(p_person) and coalesce(r.status, 'self') = 'self' then return 'functional_head'; end if;
  if app.is_admin() and (r.status = 'unscored' or (n >= app.score_fallback_at(p_month) and coalesce(r.status, 'self') = 'self')) then return 'admin'; end if;
  return null;
end $$;

create or replace function public.hrms_score_get(p_person uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date; s public.goal_sheets; r public.monthly_scores; v_lines jsonb;
begin
  if not app.can_see_goals(p_person) then raise exception 'You cannot see this score.' using errcode = '42501'; end if;
  select * into s from public.goal_sheets where person_id = p_person and quarter = app.quarter_of(m);
  select * into r from public.monthly_scores where person_id = p_person and month = m;
  v_lines := coalesce(app.kpi_lines(p_person, (m + interval '1 month - 1 day')::date), '[]');
  return jsonb_build_object('person_id', p_person, 'name', (select full_name from public.persons where id = p_person), 'month', m, 'hrms', app.is_hrms(m),
    'lock_at', app.score_lock_at(m), 'fallback_at', app.score_fallback_at(m), 'now', app.clock(), 'countersign_above', (select (cfg->>'countersign_above')::numeric from public.scoring_config where id),
    'sheet_status', s.status,
    'kpis', (select coalesce(jsonb_agg(jsonb_build_object('goal_kpi_id', k.id, 'kpi_id', k.kpi_id, 'name', k.name, 'unit', k.unit, 'higher_better', k.higher_better,
               'target', k.target, 'milestone', app.milestone(k, m), 'observation', k.observation,
               'actual', (select (l->>'actual')::numeric from jsonb_array_elements(v_lines) l where (l->>'kpi_id')::uuid = k.kpi_id limit 1),
               'suggest', app.anchor_suggest((select (l->>'actual')::numeric from jsonb_array_elements(v_lines) l where (l->>'kpi_id')::uuid = k.kpi_id limit 1), app.milestone(k, m), k.higher_better))
             order by k.sort, k.name), '[]') from public.goal_kpis k where k.sheet_id = s.id),
    'attributes', (select jsonb_agg(to_jsonb(d) || jsonb_build_object('milestone', (select gg.milestone from public.goal_growth gg where gg.sheet_id = s.id and gg.code = d.code),
                     'completion', (select gg.completion from public.goal_growth gg where gg.sheet_id = s.id and gg.code = d.code)) order by d.sort) from public.attribute_defs d),
    'score', case when r.person_id is null then null else jsonb_build_object('status', r.status, 'k', r.kpi_final, 'att', r.attr_final, 'm', r.final,
               'kpi_items', case when p_person = app.me() and r.status <> 'locked' then null else r.kpi_items end,
               'attr_items', case when p_person = app.me() and r.status <> 'locked' then null else r.attr_items end,
               'self_kpi_items', r.self_kpi_items, 'self_attr_items', r.self_attr_items, 'self_note', r.self_note, 'self_at', r.self_at,
               'note', case when p_person = app.me() and r.status <> 'locked' then null else r.note end, 'scored_at', r.scored_at, 'scored_as', r.scored_as,
               'scored_by', (select full_name from public.persons where id = r.scored_by), 'countersign', r.countersign, 'countersign_note', r.countersign_note,
               'countersigned_by', (select full_name from public.persons where id = r.countersigned_by), 'locked_at', r.locked_at, 'flags', r.flags,
               'ack_at', r.ack_at, 'reopened_reason', r.reopened_reason) end,
    'can', jsonb_build_object('score', app.hrms_role(p_person, m), 'self', p_person = app.me() and coalesce(r.status, 'self') = 'self' and r.scored_at is null and app.clock() < app.score_lock_at(m),
           'countersign', r.countersign = 'pending' and (app.is_fh(p_person) or app.is_admin()), 'lock', app.is_admin() and r.status = 'scored' and r.countersign in ('not_needed', 'done'),
           'dispute', p_person = app.me() and r.status = 'locked' and app.today() <= app.wd_after((r.locked_at at time zone app.tz())::date, 10)
                      and not exists (select 1 from public.score_disputes d where d.person_id = p_person and d.month = m)));
end $$;

/** Validate items: every KPI and every Attribute scored in half steps; evidence for every Attribute point above 0. */
create or replace function app.hrms_items(p_person uuid, p_month date, p_kpis jsonb, p_attrs jsonb, p_strict boolean) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare s public.goal_sheets; k public.goal_kpis; x jsonb; ki jsonb := '[]'; ai jsonb := '[]'; d public.attribute_defs;
begin
  select * into s from public.goal_sheets where person_id = p_person and quarter = app.quarter_of(p_month);
  if s.id is null or s.status = 'draft' then raise exception 'There is no issued goal sheet for this quarter, so the month cannot be scored yet.' using errcode = 'P0001'; end if;
  for k in select * from public.goal_kpis where sheet_id = s.id order by sort loop
    select e into x from jsonb_array_elements(coalesce(p_kpis, '[]')) e where (e->>'goal_kpi_id')::uuid = k.id;
    if x is null or not app.half_step((x->>'score')::numeric) then
      raise exception 'Score every KPI: 0, 0.5, 1, 1.5 or 2 (missing: %).', k.name using errcode = 'P0001'; end if;
    ki := ki || jsonb_build_object('goal_kpi_id', k.id, 'name', k.name, 'milestone', app.milestone(k, p_month), 'observation', k.observation, 'score', (x->>'score')::numeric,
                                   'evidence', nullif(btrim(x->>'evidence'), ''), 'note', nullif(btrim(x->>'note'), ''));
  end loop;
  for d in select * from public.attribute_defs order by sort loop
    select e into x from jsonb_array_elements(coalesce(p_attrs, '[]')) e where e->>'code' = d.code;
    if x is null or not app.half_step((x->>'score')::numeric) then
      raise exception 'Score every Attribute: 0, 0.5, 1, 1.5 or 2 (missing: % %).', d.code, d.name using errcode = 'P0001'; end if;
    if p_strict and (x->>'score')::numeric > 0 and coalesce(btrim(x->>'evidence'), '') = '' then
      raise exception '% % needs an evidence ID (ticket, audit clearance, sign-off or document number) for any point above 0.', d.code, d.name using errcode = 'P0001'; end if;
    ai := ai || jsonb_build_object('code', d.code, 'name', d.name, 'score', (x->>'score')::numeric, 'evidence', nullif(btrim(x->>'evidence'), ''), 'note', nullif(btrim(x->>'note'), ''));
  end loop;
  return jsonb_build_object('kpis', ki, 'attrs', ai);
end $$;

create or replace function public.hrms_self(p_month date, p_kpis jsonb, p_attrs jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date; it jsonb; r public.monthly_scores;
begin
  if not app.is_hrms(m) then raise exception 'This month uses the earlier review form.' using errcode = 'P0001'; end if;
  select * into r from public.monthly_scores where person_id = app.me() and month = m;
  if r.scored_at is not null then raise exception 'Your manager has already scored this month.' using errcode = 'P0001'; end if;
  if app.clock() >= app.score_lock_at(m) then raise exception 'The self-evaluation window for this month has closed.' using errcode = 'P0001'; end if;
  it := app.hrms_items(app.me(), m, p_kpis, p_attrs, false);
  insert into public.monthly_scores(person_id, month, status, scheme, self_kpi_items, self_attr_items, self_note, self_at, updated_at)
  values (app.me(), m, 'self', 'hrms', it->'kpis', it->'attrs', nullif(btrim(coalesce(p_note, '')), ''), app.clock(), app.clock())
  on conflict (person_id, month) do update set self_kpi_items = excluded.self_kpi_items, self_attr_items = excluded.self_attr_items, self_note = excluded.self_note,
     self_at = excluded.self_at, scheme = 'hrms', updated_at = app.clock();
  return public.hrms_score_get(app.me(), m);
end $$;

create or replace function public.hrms_score(p_person uuid, p_month date, p_kpis jsonb, p_attrs jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date; v_role text := app.hrms_role(p_person, p_month); it jsonb; c jsonb; v_cs text; v_flags jsonb; v_lim numeric;
begin
  if not app.is_hrms(m) then raise exception 'This month uses the earlier review form.' using errcode = 'P0001'; end if;
  if v_role is null then raise exception 'You cannot score this month for this person now (only the manager before the Score Lock, the Functional Head in the 2 working days after, or Admin when unscored).' using errcode = '42501'; end if;
  if v_role = 'admin' and coalesce(btrim(p_note), '') = '' then raise exception 'Give the reason for scoring as Admin.' using errcode = 'P0001'; end if;
  it := app.hrms_items(p_person, m, p_kpis, p_attrs, true);
  c := app.hrms_calc(it->'kpis', it->'attrs');
  select (cfg->>'countersign_above')::numeric into v_lim from public.scoring_config where id;
  v_cs := case when (c->>'att')::numeric > coalesce(v_lim, 7.5) and v_role <> 'admin' then 'pending' else 'not_needed' end;
  -- the same evidence cannot score both as a KPI and as an Attribute (spec 3.3): flag for Business Excellence
  select coalesce(jsonb_agg(distinct a->>'evidence'), '[]') into v_flags from jsonb_array_elements(it->'attrs') a, jsonb_array_elements(it->'kpis') k
   where a->>'evidence' is not null and lower(a->>'evidence') = lower(k->>'evidence');
  perform set_config('app.reason', 'Monthly score (' || v_role || ')' || coalesce(': ' || nullif(btrim(p_note), ''), ''), true);
  insert into public.monthly_scores(person_id, month, status, scheme, kpi_items, attr_items, kpi_final, attr_final, final, note, scored_by, scored_at, scored_as,
                                    countersign, countersigned_by, countersigned_at, countersign_note, flags, updated_at)
  values (p_person, m, 'scored', 'hrms', it->'kpis', it->'attrs', (c->>'k')::numeric, (c->>'att')::numeric, (c->>'m')::numeric, nullif(btrim(coalesce(p_note, '')), ''),
          app.me(), app.clock(), v_role, v_cs, null, null, null, case when jsonb_array_length(v_flags) > 0 then jsonb_build_object('overlap', v_flags) end, app.clock())
  on conflict (person_id, month) do update set status = 'scored', scheme = 'hrms', kpi_items = excluded.kpi_items, attr_items = excluded.attr_items,
     kpi_final = excluded.kpi_final, attr_final = excluded.attr_final, final = excluded.final, note = excluded.note, scored_by = excluded.scored_by,
     scored_at = excluded.scored_at, scored_as = excluded.scored_as, countersign = excluded.countersign, countersigned_by = null, countersigned_at = null,
     countersign_note = null, flags = excluded.flags, updated_at = app.clock();
  if v_cs = 'pending' then
    insert into public.notifications(person_id, kind, message, link)
    select f, 'review', 'Countersign needed: ' || (select full_name from public.persons where id = p_person) || '''s ' || to_char(m, 'FMMonth') || ' attributes total ' || to_char((c->>'att')::numeric, 'FM90.0') || ' (above ' || coalesce(v_lim, 7.5) || ').', '/reviews'
      from app.fh_of(p_person) f;
  end if;
  -- a score given after the lock time (fallback, Admin, or a reopened score) locks at once when nothing is pending
  if app.clock() >= app.score_lock_at(m) and v_cs = 'not_needed' then
    update public.monthly_scores set status = 'locked', locked_at = app.clock(), locked_by = app.me(), reopened_reason = null where person_id = p_person and month = m;
  end if;
  return public.hrms_score_get(p_person, m);
end $$;

create or replace function public.hrms_countersign(p_person uuid, p_month date, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date; r public.monthly_scores;
begin
  if not (app.is_fh(p_person) or app.is_admin()) then raise exception 'Only the Functional Head (or Admin) countersigns.' using errcode = '42501'; end if;
  select * into r from public.monthly_scores where person_id = p_person and month = m for update;
  if r.countersign is distinct from 'pending' then raise exception 'Nothing is waiting for countersignature.' using errcode = 'P0001'; end if;
  if not p_approve and coalesce(btrim(p_note), '') = '' then raise exception 'Say why it goes back to the manager.' using errcode = 'P0001'; end if;
  perform set_config('app.reason', case when p_approve then 'Countersigned' else 'Countersignature declined: ' || p_note end, true);
  if p_approve then
    update public.monthly_scores set countersign = 'done', countersigned_by = app.me(), countersigned_at = app.clock(), countersign_note = nullif(btrim(coalesce(p_note, '')), ''),
           status = case when app.clock() >= app.score_lock_at(m) then 'locked' else status end,
           locked_at = case when app.clock() >= app.score_lock_at(m) then app.clock() else locked_at end, updated_at = app.clock()
     where person_id = p_person and month = m;
  else
    update public.monthly_scores set countersign = 'returned', countersign_note = btrim(p_note), status = 'self', scored_at = null, reopened_reason = 'Returned by the Functional Head: ' || btrim(p_note), updated_at = app.clock()
     where person_id = p_person and month = m;
    insert into public.notifications(person_id, kind, message, link)
    select x, 'review', 'The Functional Head returned ' || (select full_name from public.persons where id = p_person) || '''s ' || to_char(m, 'FMMonth') || ' score: ' || btrim(p_note), '/reviews'
      from app.managers_of(p_person) x;
  end if;
  return public.hrms_score_get(p_person, m);
end $$;

create or replace function public.hrms_lock(p_person uuid, p_month date) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date;
begin
  if not app.is_admin() then raise exception 'Only Admin (Business Excellence) can lock before the Score Lock time.' using errcode = '42501'; end if;
  update public.monthly_scores set status = 'locked', locked_by = app.me(), locked_at = app.clock(), reopened_reason = null, updated_at = app.clock()
   where person_id = p_person and month = m and status = 'scored' and countersign in ('not_needed', 'done');
  if not found then raise exception 'Only a scored month with nothing pending can be locked.' using errcode = 'P0001'; end if;
  return public.hrms_score_get(p_person, m);
end $$;

/** Admin reopens a locked month for correction (for example after a dispute); the manager rescores and it locks again. */
create or replace function public.hrms_reopen(p_person uuid, p_month date, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date;
begin
  if not app.is_admin() then raise exception 'Only Admin can reopen a locked score.' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give the reason.' using errcode = 'P0001'; end if;
  perform set_config('app.reason', 'Score reopened: ' || p_reason, true);
  update public.monthly_scores set status = 'self', scored_at = null, reopened_reason = btrim(p_reason), updated_at = app.clock() where person_id = p_person and month = m and status in ('locked', 'unscored', 'scored');
  if not found then raise exception 'There is no score to reopen.' using errcode = 'P0002'; end if;
  return public.hrms_score_get(p_person, m);
end $$;

-- ---------------------------------------------------------------- disputes (raise 10 WD; manager 5; Functional Head 5; Admin 10)
create table if not exists public.score_disputes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.persons(id), month date not null,
  reason text not null, raised_at timestamptz not null default now(),
  stage text not null default 'manager' check (stage in ('manager', 'functional_head', 'admin', 'closed')),
  due date not null, history jsonb not null default '[]', outcome text check (outcome in ('upheld', 'corrected', 'withdrawn')),
  closed_at timestamptz, unique (person_id, month));
alter table public.score_disputes enable row level security;
revoke all on public.score_disputes from anon, authenticated;

create or replace function app.dispute_json(d public.score_disputes) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select to_jsonb(d) || jsonb_build_object('name', (select full_name from public.persons where id = d.person_id),
    'can_answer', d.stage <> 'closed' and ((d.stage = 'manager' and app.is_rm(d.person_id)) or (d.stage = 'functional_head' and app.is_fh(d.person_id)) or (d.stage = 'admin' and app.is_admin()) or app.is_admin()),
    'can_escalate', d.person_id = app.me() and d.stage in ('manager', 'functional_head') and jsonb_array_length(d.history) > 0 and (d.history -> -1 ->> 'by_stage') = d.stage,
    'overdue', d.stage <> 'closed' and app.today() > d.due) $$;

create or replace function public.dispute_raise(p_month date, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m date := date_trunc('month', p_month)::date; r public.monthly_scores; d public.score_disputes;
begin
  select * into r from public.monthly_scores where person_id = app.me() and month = m;
  if r.status is distinct from 'locked' then raise exception 'Only a published (locked) score can be disputed.' using errcode = 'P0001'; end if;
  if app.today() > app.wd_after((r.locked_at at time zone app.tz())::date, 10) then raise exception 'A review must be raised within 10 working days of publication.' using errcode = 'P0001'; end if;
  if coalesce(length(btrim(p_reason)), 0) < 10 then raise exception 'Say what you disagree with and why.' using errcode = 'P0001'; end if;
  insert into public.score_disputes(person_id, month, reason, due) values (app.me(), m, btrim(p_reason), app.wd_after(app.today(), 5)) returning * into d;
  insert into public.notifications(person_id, kind, message, link)
  select x, 'review', (select full_name from public.persons where id = d.person_id) || ' asked for a review of their ' || to_char(m, 'FMMonth') || ' score. Reply within 5 working days.', '/reviews'
    from app.managers_of(d.person_id) x;
  return app.dispute_json(d);
end $$;

create or replace function public.dispute_answer(p_id uuid, p_outcome text, p_note text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d public.score_disputes; v_by text;
begin
  select * into d from public.score_disputes where id = p_id for update;
  if d.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  if not ((app.dispute_json(d)->>'can_answer')::boolean) then raise exception 'This review is not with you.' using errcode = '42501'; end if;
  if p_outcome not in ('upheld', 'corrected') or coalesce(btrim(p_note), '') = '' then raise exception 'Choose keep or correct, and write your reply.' using errcode = 'P0001'; end if;
  v_by := d.stage;
  update public.score_disputes set history = history || jsonb_build_array(jsonb_build_object('at', app.clock(), 'by', (select full_name from public.persons where id = app.me()), 'by_stage', v_by, 'outcome', p_outcome, 'note', btrim(p_note))),
         stage = case when p_outcome = 'corrected' or v_by = 'admin' then 'closed' else stage end,
         outcome = case when p_outcome = 'corrected' then 'corrected' when v_by = 'admin' then 'upheld' else outcome end,
         closed_at = case when p_outcome = 'corrected' or v_by = 'admin' then app.clock() else closed_at end
   where id = p_id returning * into d;
  if p_outcome = 'corrected' then
    perform set_config('app.reason', 'Score corrected after review: ' || btrim(p_note), true);
    update public.monthly_scores set status = 'self', scored_at = null, reopened_reason = 'Review upheld the request: ' || btrim(p_note), updated_at = app.clock() where person_id = d.person_id and month = d.month;
  end if;
  insert into public.notifications(person_id, kind, message, link)
  values (d.person_id, 'review', 'Your ' || to_char(d.month, 'FMMonth') || ' score review: ' || case when p_outcome = 'corrected' then 'the score will be corrected — ' else 'the score stays — ' end || btrim(p_note)
          || case when d.stage <> 'closed' then ' You can take it to the next level if you still disagree.' else '' end, '/reviews');
  return app.dispute_json(d);
end $$;

create or replace function public.dispute_escalate(p_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d public.score_disputes;
begin
  select * into d from public.score_disputes where id = p_id for update;
  if d.id is null or d.person_id <> app.me() then raise exception 'Not found.' using errcode = 'P0002'; end if;
  if not ((app.dispute_json(d)->>'can_escalate')::boolean) then raise exception 'This review cannot go further now.' using errcode = 'P0001'; end if;
  update public.score_disputes set stage = case stage when 'manager' then 'functional_head' else 'admin' end,
         due = app.wd_after(app.today(), case stage when 'manager' then 5 else 10 end),
         history = history || jsonb_build_array(jsonb_build_object('at', app.clock(), 'by', 'Employee', 'by_stage', 'escalated', 'note', nullif(btrim(coalesce(p_note, '')), '')))
   where id = p_id returning * into d;
  insert into public.notifications(person_id, kind, message, link)
  select x, 'review', (select full_name from public.persons where id = d.person_id) || ' took their ' || to_char(d.month, 'FMMonth') || ' score review to you. Reply by ' || to_char(d.due, 'DD Mon') || '.', '/reviews'
    from (select f x from app.fh_of(d.person_id) f where d.stage = 'functional_head'
          union select ra.person_id from public.role_assignments ra where d.stage = 'admin' and ra.role = 'admin' and ra.valid @> app.today()) z;
  return app.dispute_json(d);
end $$;

create or replace function public.disputes_mine() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(app.dispute_json(d) order by d.raised_at desc), '[]') from public.score_disputes d
   where d.person_id = app.me() or app.is_admin() or (d.stage = 'manager' and app.is_rm(d.person_id)) or (d.stage = 'functional_head' and app.is_fh(d.person_id))
      or app.is_rm(d.person_id) or app.is_fh(d.person_id) $$;

-- ---------------------------------------------------------------- what needs me: scoring, countersigning, fallback, unscored, goal sheets
create or replace function public.hrms_queue(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m date := coalesce(date_trunc('month', p_month)::date, (date_trunc('month', app.today() - 5) )::date);
begin
  return jsonb_build_object('month', m, 'hrms', app.is_hrms(m), 'hrms_from', app.hrms_from(), 'today', app.today(), 'is_admin', app.is_admin(), 'lock_at', app.score_lock_at(m), 'fallback_at', app.score_fallback_at(m),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('person_id', p.id, 'name', p.full_name, 'designation', p.designation,
                 'status', coalesce(r.status, case when r.self_at is not null then 'self' else 'none' end), 'self_done', r.self_at is not null, 'm', r.final, 'k', r.kpi_final, 'att', r.attr_final,
                 'countersign', r.countersign, 'role', app.hrms_role(p.id, m), 'sheet', (select g.status from public.goal_sheets g where g.person_id = p.id and g.quarter = app.quarter_of(m)),
                 'relation', case when app.is_rm(p.id) then 'manager' when app.is_fh(p.id) then 'functional_head' else 'admin' end) order by p.full_name), '[]')
               from public.persons p left join public.monthly_scores r on r.person_id = p.id and r.month = m
              where p.status = 'active' and p.id <> app.me()
                and (app.is_rm(p.id) or app.is_fh(p.id) or (app.is_admin() and (r.person_id is not null or exists (select 1 from public.goal_sheets g where g.person_id = p.id and g.quarter = app.quarter_of(m)))))));
end $$;

-- ---------------------------------------------------------------- the clock: goal sheets lock on day 10; scores lock, fall back, or become Unscored
create or replace function app.hrms_cycle() returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q date := app.quarter_of(app.today()); n_goal int := 0; n_def int := 0; n_lock int := 0; n_un int := 0; n_fh int := 0; k int; s record; v_sheet uuid; m date;
begin
  if app.today() < app.hrms_from() - 40 then return jsonb_build_object('skipped', true); end if;
  perform set_config('app.reason', 'Automatic: goal sheet / Score Lock (D-161)', true);
  -- goal sheets: lock issued and draft sheets at the end of day 10; with none, apply the standard sheet from the scorecard
  if app.clock() >= app.goal_lock_at(q) and q >= app.quarter_of(app.hrms_from()) then
    update public.goal_sheets set status = 'locked', locked_at = app.clock(), updated_at = app.clock() where quarter = q and status <> 'locked' and app.goal_sheet_check(id) is null;
    get diagnostics n_goal = row_count;
    for s in select p.id from public.persons p where p.status = 'active'
               and not exists (select 1 from public.goal_sheets g where g.person_id = p.id and g.quarter = q)
               and (select count(*) from public.kpi_assignment a where a.person_id = p.id and a.valid && daterange(q, (q + interval '3 months')::date)) >= 3 loop
      insert into public.goal_sheets(person_id, quarter, status, defaulted, locked_at) values (s.id, q, 'locked', true, app.clock()) returning id into v_sheet;
      insert into public.goal_kpis(sheet_id, kpi_id, name, unit, higher_better, target, basis, m1, m2, m3, observation, sort)
      select v_sheet, (x->>'kpi_id')::uuid, x->>'name', x->>'unit', (x->>'higher_better')::boolean, (x->>'target')::numeric, 'Standard sheet (none issued by day 10)',
             (x->>'m1')::numeric, (x->>'m2')::numeric, (x->>'m3')::numeric, (row_number() over ()) > 5, row_number() over ()
        from jsonb_array_elements(app.goal_suggest(s.id, q)) x;
      insert into public.notifications(person_id, kind, message, link) values (s.id, 'review', 'No goal sheet was issued by day 10, so the standard one from your scorecard now applies this quarter.', '/goals');
      n_def := n_def + 1;
    end loop;
  end if;
  -- the last two months: lock what is ready; tell the Functional Head; mark Unscored after the fallback
  for m in select generate_series(greatest(app.hrms_from(), (date_trunc('month', app.today()) - interval '2 months')::date), date_trunc('month', app.today())::date - 1, interval '1 month')::date loop
    if app.clock() >= app.score_lock_at(m) then
      update public.monthly_scores set status = 'locked', locked_at = app.clock(), updated_at = app.clock()
       where month = m and status = 'scored' and countersign in ('not_needed', 'done') and reopened_reason is null;
      get diagnostics k = row_count; n_lock := n_lock + k;
      -- Functional Head fallback notice, once
      insert into public.notifications(person_id, kind, message, link)
      select distinct f, 'review', 'Fallback scoring: ' || p.full_name || '''s ' || to_char(m, 'FMMonth') || ' score was not given by the manager. Score it by ' || to_char((app.score_fallback_at(m) at time zone app.tz()) - interval '1 minute', 'DD Mon HH24:MI') || ' or it becomes Unscored.', '/reviews'
        from public.goal_sheets g join public.persons p on p.id = g.person_id and p.status = 'active', app.fh_of(g.person_id) f
       where g.quarter = app.quarter_of(m) and g.status = 'locked' and app.clock() < app.score_fallback_at(m)
         and not exists (select 1 from public.monthly_scores r where r.person_id = g.person_id and r.month = m and r.scored_at is not null)
         and not exists (select 1 from public.notifications n where n.person_id = f and n.message like 'Fallback scoring: ' || p.full_name || '''s ' || to_char(m, 'FMMonth') || '%');
      get diagnostics k = row_count; n_fh := n_fh + k;
    end if;
    if app.clock() >= app.score_fallback_at(m) then
      insert into public.monthly_scores(person_id, month, status, scheme, updated_at)
      select g.person_id, m, 'unscored', 'hrms', app.clock() from public.goal_sheets g join public.persons p on p.id = g.person_id and p.status = 'active'
       where g.quarter = app.quarter_of(m) and g.status = 'locked'
         and not exists (select 1 from public.monthly_scores r where r.person_id = g.person_id and r.month = m)
      on conflict do nothing;
      update public.monthly_scores set status = 'unscored', updated_at = app.clock() where month = m and status = 'self' and scored_at is null and reopened_reason is null and scheme = 'hrms';
      get diagnostics k = row_count; n_un := n_un + k;
    end if;
  end loop;
  return jsonb_build_object('goal_locked', n_goal, 'goal_default', n_def, 'locked', n_lock, 'fh_told', n_fh, 'unscored', n_un);
end $$;

do $cron$
begin
  perform cron.unschedule('iopp-hrms-cycle');
exception when others then null;
end $cron$;
do $cron$
begin
  perform cron.schedule('iopp-hrms-cycle', '*/15 * * * *', 'select app.hrms_cycle()');
exception when others then raise notice 'pg_cron not available: %', sqlerrm;
end $cron$;

-- notifications for the new states (the earlier trigger said "HR will confirm"; now the lock is automatic)
create or replace function app.score_notify() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_name text := (select full_name from public.persons where id = new.person_id); v_mon text := to_char(new.month, 'FMMonth YYYY'); v_new boolean := new.scheme = 'hrms';
begin
  if new.self_at is not null and (tg_op = 'INSERT' or old.self_at is distinct from new.self_at) and new.scored_at is null then
    insert into public.notifications(person_id, kind, message, link)
    select m, 'review', v_name || ' has submitted their ' || case when v_new then 'self-evaluation' else 'self-review' end || ' for ' || v_mon || '. It is now your turn to score.', '/reviews' from app.managers_of(new.person_id) m;
  end if;
  if new.status = 'scored' and (tg_op = 'INSERT' or old.status is distinct from 'scored') then
    insert into public.notifications(person_id, kind, message, link)
    values (new.person_id, 'review', 'Your manager has scored your ' || v_mon || ' review. ' || case when v_new then 'It is published when the month locks.' else 'HR will confirm it; you will see the final score here.' end, '/reviews');
  end if;
  if new.status = 'locked' and tg_op = 'UPDATE' and old.status is distinct from 'locked' then
    insert into public.notifications(person_id, kind, message, link)
    values (new.person_id, 'review', 'Your ' || v_mon || ' score is final: ' || to_char(new.final, case when v_new then 'FM90.00' else 'FM90.0' end) || ' out of 10. Open My review to see the details and acknowledge it'
            || case when v_new then ' — you can ask for a review within 10 working days.' else '.' end, '/reviews');
  end if;
  if new.status = 'unscored' and (tg_op = 'INSERT' or old.status is distinct from 'unscored') then
    insert into public.notifications(person_id, kind, message, link)
    select ra.person_id, 'review', v_name || '''s ' || v_mon || ' score is Unscored (manager and Functional Head did not score it). Business Excellence action needed.', '/reviews'
      from public.role_assignments ra where ra.role = 'admin' and ra.valid @> app.today();
  end if;
  if tg_op = 'UPDATE' and old.status = 'locked' and new.status <> 'locked' then
    insert into public.notifications(person_id, kind, message, link)
    select x, 'review', 'The ' || v_mon || ' score of ' || v_name || ' has been reopened for correction.', '/reviews'
      from (select new.person_id x union select m from app.managers_of(new.person_id) m) z;
  end if;
  return new;
end $$;

-- the data feed (D-156) keeps reading kpi_final / attr_final / final; it now also gets the goal sheets
do $mig$ begin
  if exists (select 1 from pg_trigger g join pg_proc f on f.oid = g.tgfoid where f.proname = 'audit' and g.tgrelid = 'public.monthly_scores'::regclass) then
    if not exists (select 1 from pg_trigger where tgname = 'audit_goal_sheets') then
      create trigger audit_goal_sheets after insert or update or delete on public.goal_sheets for each row execute function app.audit();
      create trigger audit_goal_kpis after insert or update or delete on public.goal_kpis for each row execute function app.audit();
      create trigger audit_score_disputes after insert or update on public.score_disputes for each row execute function app.audit();
    end if;
  end if;
end $mig$;

revoke all on function public.goal_sheet_get(uuid, date), public.goal_sheet_save(uuid, date, jsonb, jsonb, text), public.goal_sheet_issue(uuid, date),
  public.goal_sheet_ack(date, text), public.goal_sheets_team(date), public.hrms_score_get(uuid, date), public.hrms_self(date, jsonb, jsonb, text),
  public.hrms_score(uuid, date, jsonb, jsonb, text), public.hrms_countersign(uuid, date, boolean, text), public.hrms_lock(uuid, date), public.hrms_reopen(uuid, date, text),
  public.dispute_raise(date, text), public.dispute_answer(uuid, text, text), public.dispute_escalate(uuid, text), public.disputes_mine(), public.hrms_queue(date) from public, anon;
grant execute on function public.goal_sheet_get(uuid, date), public.goal_sheet_save(uuid, date, jsonb, jsonb, text), public.goal_sheet_issue(uuid, date),
  public.goal_sheet_ack(date, text), public.goal_sheets_team(date), public.hrms_score_get(uuid, date), public.hrms_self(date, jsonb, jsonb, text),
  public.hrms_score(uuid, date, jsonb, jsonb, text), public.hrms_countersign(uuid, date, boolean, text), public.hrms_lock(uuid, date), public.hrms_reopen(uuid, date, text),
  public.dispute_raise(date, text), public.dispute_answer(uuid, text, text), public.dispute_escalate(uuid, text), public.disputes_mine(), public.hrms_queue(date) to authenticated;
