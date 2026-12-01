-- D-155 (1 Dec 2026): the tool is for performance management only. Owner: "Remove all the functions of documents
-- uploading and OCR (HR repository), attendance management, etc. and just keep the application focused on performance
-- management." Retired for good (not a pause Admin can undo): attendance & leave, check-in & day plan, payroll / pay
-- statements / salary / penalties, HR repository / joining documents / ID scans / police verification / profile
-- completion, letters / policies / salary slips, attrition report. Their screens are deleted from the app; on the
-- server their actions are refused, their reminders, tasks and alerts stop. Data already stored is kept untouched until
-- the owner decides about deletion.
alter table public.app_modules add column if not exists retired boolean not null default false;

-- holidays stay (they decide working days, e.g. the score lock on the 3rd working day): out of the attendance module
update public.app_modules set pages = array_remove(pages, 'adm_policy') where key = 'attendance';
-- reminders to send the daily update ("nudge") stay: they belong to the daily update, not to check-in
update public.app_modules set notify_kinds = array_remove(notify_kinds, 'nudge') where key = 'plan';
update public.app_modules set retired = true, paused = true, updated_at = app.clock()
 where key in ('attendance', 'plan', 'payroll', 'hr_docs', 'letters', 'people_reports');

-- their open follow-ups close (the key is freed, as when a function is paused)
update public.tasks t set status = 'resolved', resolved_at = app.clock(), resolution_note = 'Closed: this function was removed from the tool.',
       dedupe_key = t.dedupe_key || ':retired:' || t.id
 where t.status <> 'resolved' and exists (select 1 from public.app_modules m where m.retired and t.kind = any (m.task_kinds));

-- their pages leave "Who sees what"
delete from public.access_rules where area in ('page:attendance', 'page:plan', 'page:letters', 'page:payroll', 'page:penalties', 'page:attrition',
  'page:adm_doccheck', 'page:adm_compliance', 'page:adm_letters', 'page:adm_quality');
delete from public.access_pages where key in ('attendance', 'plan', 'letters', 'payroll', 'penalties', 'attrition', 'adm_doccheck', 'adm_compliance', 'adm_letters', 'adm_quality');
update public.access_pages set label = 'Admin · Holidays', description = 'National and regional holidays' where key = 'adm_policy';

create or replace function public.modules_list() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.is_admin() then raise exception 'Only Admin can see this.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'label', m.label, 'description', m.description, 'paused', m.paused, 'page_keys', to_jsonb(m.pages),
            'pages', (select coalesce(jsonb_agg(p.label order by p.sort), '[]'::jsonb) from public.access_pages p where p.key = any (m.pages)),
            'updated_at', m.updated_at, 'updated_by', (select full_name from public.persons where id = m.updated_by)) order by m.sort), '[]'::jsonb)
            from public.app_modules m where not m.retired);
end $$;

do $mig$
declare f text; a text := E'  if not found then raise exception ''Unknown function.'' using errcode = ''P0001''; end if;\n';
begin
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'module_set';
  if f like '%m.retired%' then return; end if;
  if position(a in f) = 0 then raise exception 'module_set: anchor not found'; end if;
  execute replace(f, a, a || E'  if m.retired then raise exception ''This function has been removed from the tool.'' using errcode = ''P0001''; end if;\n');
end $mig$;

-- whoami: removed functions are not listed as "paused" (they are simply gone)
do $mig$
declare f text; a text := $a$(select coalesce(jsonb_agg(m.key order by m.sort), '[]'::jsonb) from public.app_modules m where m.paused)$a$;
begin
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'whoami';
  if f like '%m.paused and not m.retired%' then return; end if;
  if position(a in f) = 0 then raise exception 'whoami: anchor not found'; end if;
  execute replace(f, a, $b$(select coalesce(jsonb_agg(m.key order by m.sort), '[]'::jsonb) from public.app_modules m where m.paused and not m.retired)$b$);
end $mig$;

-- the profile requirement (ID, bank, qualification uploads) went with the HR repository: nothing is "missing" any more,
-- so nobody is held back from entering figures for it
create or replace function app.profile_missing(p_person uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select '{}'::text[];
$$;
