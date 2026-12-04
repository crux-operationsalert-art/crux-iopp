-- D-157 (4 Dec 2026): Tasks timed out for every manager (17–25 s against the 8 s limit; 35 failures in a day). The
-- visibility check ran for every one of ~1,400 tasks, twice (owner and subject), and each check walks the reporting
-- lines. Now each person is checked once per call, and tasks are matched against that list. Same rule, same result.
create or replace function public.my_tasks(p_scope text default 'all')
returns table(id uuid, kind text, category text, title text, detail jsonb, status text, condition_cleared boolean, owner_id uuid, owner_name text,
              subject_name text, branch text, client text, ref_date date, ref_month date, created_at timestamptz, updated_at timestamptz, scope text,
              last_note text, last_action text, last_at timestamptz, assignment text, lead_name text, cadence text, next_update_due date, members jsonb)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_me uuid := app.me(); v_admin boolean := app.is_admin(); v_sens boolean := app.is_admin() or app.has_role('hr_admin'); v_all uuid[]; v_vis uuid[];
begin
  if app.page_hidden('tasks') then raise exception 'This page is turned off for your role.' using errcode = '42501'; end if;
  if v_me is null then raise exception 'Not signed in' using errcode = '28000'; end if;
  if not v_admin then
    -- the distinct people first (kept in a variable so the check cannot be pushed down to every task row), then one check each
    select coalesce(array_agg(distinct x.pid), '{}') into v_all
      from (select t.owner_id pid from public.tasks t union all select t.subject_id from public.tasks t) x where x.pid is not null;
    select coalesce(array_agg(u.pid), '{}') into v_vis from unnest(v_all) u(pid) where app.task_visible(u.pid, null);
  end if;
  return query
  select t.id, t.kind, t.category, t.title, t.detail, t.status, t.condition_cleared, t.owner_id, o.full_name, s.full_name, b.name, c.name,
         t.ref_date, t.ref_month, t.created_at, t.updated_at,
         case when t.owner_id = v_me or mem.is_member then 'mine'
              when t.created_by = v_me then 'assigned'
              when v_admin and (t.owner_id is null or t.status = 'resolution_requested') then 'admin' else 'team' end,
         e.note, e.action, e.at,
         t.assignment, ld.full_name, t.cadence, t.next_update_due,
         case when t.assignment = 'team' then (select jsonb_agg(jsonb_build_object('name', pm.full_name, 'is_lead', m.is_lead) order by m.is_lead desc, pm.full_name)
                from public.task_members m join public.persons pm on pm.id = m.person_id where m.task_id = t.id) end
    from public.tasks t
    cross join lateral (select exists (select 1 from public.task_members m where m.task_id = t.id and m.person_id = v_me) is_member) mem
    left join public.persons o on o.id = t.owner_id left join public.persons s on s.id = t.subject_id
    left join public.persons ld on ld.id = t.lead_id
    left join public.branches b on b.id = t.branch_id left join public.clients c on c.id = t.client_id
    left join lateral (select x.note, x.action, x.at from public.task_events x where x.task_id = t.id order by x.at desc limit 1) e on true
   where (v_admin or t.owner_id = any (v_vis) or t.subject_id = any (v_vis) or t.created_by = v_me or mem.is_member)
     and (v_sens or t.owner_id = v_me or not app.task_sensitive(t.kind))
     and (p_scope = 'all' or (p_scope = 'open' and t.status <> 'resolved'))
   order by (t.status = 'resolved'), (t.owner_id is distinct from v_me), t.category, t.updated_at desc
   limit 500;
end $$;

-- the "Profile complete" badge went with the HR repository (D-155). Points already earned stay.
do $mig$
declare f text; a text := $a$      jsonb_build_object('key', 'profile', 'name', 'Profile complete', 'got', v_profile, 'how', 'Complete your profile'),
$a$;
begin
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'journey';
  if position('Profile complete' in f) = 0 then return; end if;
  if position(a in f) = 0 then raise exception 'journey: anchor not found'; end if;
  execute replace(f, a, '');
end $mig$;
