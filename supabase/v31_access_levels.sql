-- =====================================================================
-- v31: every access option in every area. Levels, lowest first:
--   none    No access       the page is hidden; what is assigned to the person still reaches them
--   own     Own only        only what is theirs (their classes, their enquiries, the projects they are in)
--   view    Can view        sees everything there, changes nothing except what is assigned to them
--   work    Works here      adds and changes everything, can't delete the main records, gets no alerts for the area
--   manage  In charge       everything, and gets the alerts
-- Mirrored in src/data/areas.js: change both together.
-- =====================================================================
do $$   -- until now 'view' meant "own only" in classes and schools; runs once, before the levels change below
begin
  if strpos(pg_get_functiondef('public.wh_area_of(public.wh_members, text)'::regprocedure), '''own''') = 0 then
    update wh_members set areas = areas || case when areas ->> 'classes' = 'view' then '{"classes":"own"}'::jsonb else '{}' end || case when areas ->> 'schools' = 'view' then '{"schools":"own"}'::jsonb else '{}' end
    where 'view' in (areas ->> 'classes', areas ->> 'schools');
  end if;
end $$;

create or replace function public.wh_area_of(m public.wh_members, p_area text) returns text
language sql immutable set search_path = public as $$
  select case
    when m.id is null then 'none'
    when m.access = 'admin' then 'manage'
    when m.areas ? p_area then m.areas ->> p_area
    when p_area in ('sales', 'marketing') then case when m.team = initcap(p_area) and wh_is_head(m.role) then 'manage' when array_append(m.also_teams, m.team) && array['Sales', 'Marketing'] then 'work' else 'none' end
    when m.access = 'ops' then 'manage'
    when p_area in ('classes', 'schools') then case when m.access = 'trainer' or m.is_trainer then 'own' else 'none' end
    when p_area = 'competitions' then case when m.access = 'trainer' or m.is_trainer or 'Competitions' = any(m.also_teams) then 'view' else 'none' end
    when p_area = 'yearlong' then 'none'
    when p_area = 'content' and m.content_lead then 'manage'
    when p_area in ('workshops', 'content') then case when m.access = 'trainer' or m.is_trainer or m.content_lead or array_append(m.also_teams, m.team) && array['Operations', 'Technical'] then 'view' else 'none' end
    when p_area in ('courses', 'projects') then 'view'
    else 'none' end
$$;
-- wh_manages: may add and change everything. wh_leads_area: in charge, may delete. wh_sees: may read everything.
create or replace function public.wh_manages(p_area text) returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(wh_area_of(wh_me(), p_area) in ('work', 'manage'), false) $$;
create or replace function public.wh_leads_area(p_area text) returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(wh_area_of(wh_me(), p_area) = 'manage', false) $$;
create or replace function public.wh_sees(p_area text) returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(wh_area_of(wh_me(), p_area) in ('view', 'work', 'manage'), false) $$;
create or replace function public.wh_in_delivery() returns boolean
language sql stable security definer set search_path = public as $$ select wh_sees('content') $$;

-- What is "mine" where a row doesn't say it by itself.
create or replace function public.wh_my_projects() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from wh_projects where owner_id = (select (wh_me()).id)
  union select project_id from wh_tasks where (select (wh_me()).id) in (assignee_id, reporter_id) and project_id is not null
$$;
create or replace function public.wh_my_courses() returns setof uuid
language sql stable security definer set search_path = public as $$
  select course_id from wh_enrolments where trainer_id = (select (wh_me()).id)
  union select e.course_id from wh_sessions s join wh_enrolments e on e.id = s.enrolment_id where s.trainer_id = (select (wh_me()).id)
  union select c from wh_trials t, unnest(array[t.course_id, t.fit_course_id]) c where t.trainer_id = (select (wh_me()).id) and c is not null
$$;
create or replace function public.wh_my_leads() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from wh_leads where owner_id = (select (wh_me()).id) and (select wh_area('sales')) = 'own'
$$;
-- Someone who works with a student (their trainer, their coach, whoever runs the area), and someone who may only read.
create or replace function public.wh_works_with_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_manages('classes') or wh_manages('yearlong') or wh_manages('competitions')
    or exists (select 1 from wh_enrolments e where e.student_id = p_student and e.trainer_id = (wh_me()).id and (wh_me()).id is not null)
    or exists (select 1 from wh_competition_entries n where n.student_id = p_student and n.status <> 'Withdrawn' and wh_coaches_entry(n.competition_id, n.team_id))
$$;
create or replace function public.wh_can_see_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$ select wh_sees('classes') or wh_sees('yearlong') or wh_works_with_student(p_student) $$;
create or replace function public.wh_media_may(p_kind text, p_id uuid, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).id is not null and case p_kind
    when 'session' then wh_manages('classes') or (not p_write and (wh_sees('classes') or wh_sees('yearlong'))) or exists (select 1 from wh_sessions s where s.id = p_id and s.trainer_id = (wh_me()).id)
    when 'log' then (not p_write and wh_sees('schools')) or wh_in_school((select l.group_id from wh_school_logs l where l.id = p_id))
    when 'group' then (not p_write and wh_sees('schools')) or wh_in_school(p_id)
    else false end, false)
$$;
revoke execute on function public.wh_leads_area(text), public.wh_sees(text), public.wh_my_projects(), public.wh_my_courses(), public.wh_my_leads(), public.wh_works_with_student(uuid) from public, anon;
grant execute on function public.wh_leads_area(text), public.wh_sees(text), public.wh_my_projects(), public.wh_my_courses(), public.wh_my_leads(), public.wh_works_with_student(uuid) to authenticated;

do $$
declare f record; src text; fresh text;
begin
  for f in select * from (values
      ('wh_report_link', 'if not wh_can_see_student(p_student)', 'if not wh_works_with_student(p_student)'),
      ('wh_trials_before', 'sales boolean := wh_manages(''sales'')', 'sales boolean := wh_manages(''sales'') or coalesce(case when tg_op = ''UPDATE'' then old.lead_id else new.lead_id end in (select wh_my_leads()), false)')
    ) v(fn, was, now) loop
    src := pg_get_functiondef(to_regproc('public.' || f.fn));
    if strpos(src, f.now) > 0 then continue; end if;   -- already done
    fresh := replace(src, f.was, f.now);
    if fresh = src then raise exception 'v31: % is not what was expected', f.fn; end if;
    execute fresh;
  end loop;
end $$;

-- Only the owner changes areas, and only to levels that exist.
create or replace function public.wh_members_areas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.areas is not distinct from old.areas then return new; end if;
  if tg_op = 'INSERT' and new.areas = '{}'::jsonb then return new; end if;
  if auth.uid() is not null and not wh_is_owner() then raise exception 'Only the owner can change access to an area.'; end if;
  if jsonb_typeof(new.areas) <> 'object' then raise exception 'That access level does not exist.'; end if;
  if exists (select 1 from jsonb_each_text(new.areas) a where a.value is null or a.value not in ('none', 'own', 'view', 'work', 'manage')
      or a.key not in ('workshops', 'competitions', 'yearlong', 'classes', 'schools', 'courses', 'content', 'projects', 'sales', 'marketing')) then
    raise exception 'That access level does not exist.';
  end if;
  return new;
end $$;

create or replace function public.wh_members_areas_told() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record; was text; is_now text;
begin
  for a in select * from (values ('workshops', 'Workshops', '/workshops'), ('competitions', 'Competitions', '/competitions'), ('yearlong', 'Year-long', '/year-long'),
      ('classes', 'Classes and students', '/sessions'), ('schools', 'Schools', '/schools'), ('courses', 'Courses', '/courses'), ('content', 'Content', '/content'), ('projects', 'Projects', '/projects'),
      ('sales', 'Sales', '/sales'), ('marketing', 'Marketing', '/marketing')) v(area, label, link) loop
    was := wh_area_of(old, a.area); is_now := wh_area_of(new, a.area);
    if was = is_now then continue; end if;
    if is_now = 'manage' then perform wh_tell(array[new.id], 'You are now in charge of ' || a.label, '', a.link);
    elsif is_now = 'work' then perform wh_tell(array[new.id], 'You now work in ' || a.label, '', a.link);
    elsif was in ('work', 'manage') then perform wh_tell(array[new.id], 'You no longer look after ' || a.label, '', '/');
    end if;
  end loop;
  return null;
end $$;

-- Reading. "(select ...)" asks once per query instead of once per row.
alter policy wh_trainings_read on public.wh_trainings using ((select wh_sees('workshops')) or trainer_id = (select (wh_me()).id));
alter policy wh_content_read on public.wh_content using ((select wh_sees('content')) or owner_id = (select (wh_me()).id) or reviewer_id = (select (wh_me()).id));
alter policy wh_competitions_read on public.wh_competitions using ((select wh_sees('competitions')) or coach_id = (select (wh_me()).id));
alter policy wh_competition_teams_read on public.wh_competition_teams using ((select wh_sees('competitions')) or coach_id = (select (wh_me()).id));
alter policy wh_enrolments_read on public.wh_enrolments using ((select wh_sees('classes') or wh_sees('yearlong')) or trainer_id = (select (wh_me()).id));
alter policy wh_sessions_read on public.wh_sessions using ((select wh_sees('classes') or wh_sees('yearlong')) or trainer_id = (select (wh_me()).id));
alter policy wh_trials_read on public.wh_trials using ((select wh_sees('classes') or wh_sees('sales')) or trainer_id = (select (wh_me()).id) or lead_id in (select wh_my_leads()));
alter policy wh_school_groups_read on public.wh_school_groups using ((select wh_sees('schools')) or (select (wh_me()).id) = any(trainer_ids));
alter policy wh_school_logs_read on public.wh_school_logs using ((select wh_sees('schools')) or wh_in_school(group_id));
-- People who book classes or talk to parents still need the course names.
alter policy wh_courses_read on public.wh_courses using ((select wh_sees('courses') or wh_sees('classes') or wh_sees('yearlong') or wh_area('sales') <> 'none' or wh_area('marketing') <> 'none') or id in (select wh_my_courses()));
alter policy wh_projects_read on public.wh_projects using ((select wh_sees('projects')) or owner_id = (select (wh_me()).id) or id in (select wh_my_projects()));
alter policy wh_tasks_read on public.wh_tasks using ((select wh_sees('projects')) or project_id in (select wh_my_projects()) or (select (wh_me()).id) in (assignee_id, reporter_id));
-- Comments, history and files follow the task they are on.
alter policy wh_comments_read on public.wh_comments using (task_id in (select id from wh_tasks));
alter policy wh_attachments_read on public.wh_attachments using (task_id in (select id from wh_tasks));
alter policy wh_activity_read on public.wh_activity using (task_id in (select id from wh_tasks));
alter policy wh_comments_add on public.wh_comments with check (wh_is_member() and task_id in (select id from wh_tasks));
alter policy wh_attachments_add on public.wh_attachments with check (wh_is_member() and task_id in (select id from wh_tasks));
alter policy wh_files_read on storage.objects using (bucket_id = 'wh-files' and wh_is_member() and split_part(name, '/', 1) in (select id::text from wh_tasks));
drop policy if exists wh_leads_read on public.wh_leads;
create policy wh_leads_read on public.wh_leads for select to authenticated using ((select wh_sees('sales')) or (owner_id = (select (wh_me()).id) and (select wh_area('sales')) = 'own'));
drop policy if exists wh_campaigns_read on public.wh_campaigns;
create policy wh_campaigns_read on public.wh_campaigns for select to authenticated using ((select wh_sees('marketing')));
drop policy if exists wh_mkt_content_read on public.wh_mkt_content;
create policy wh_mkt_content_read on public.wh_mkt_content for select to authenticated using ((select wh_sees('marketing')) or (owner_id = (select (wh_me()).id) and (select wh_area('marketing')) = 'own'));
drop policy if exists wh_activities_read on public.wh_activities;
create policy wh_activities_read on public.wh_activities for select to authenticated using ((select wh_sees('marketing')) or (owner_id = (select (wh_me()).id) and (select wh_area('marketing')) = 'own'));
drop policy if exists wh_website_log_read on public.wh_website_log;
create policy wh_website_log_read on public.wh_website_log for select to authenticated using ((select wh_sees('marketing')) or (done_by = (select (wh_me()).id) and (select wh_area('marketing')) = 'own'));
drop policy if exists wh_targets_read on public.wh_targets;
create policy wh_targets_read on public.wh_targets for select to authenticated using ((select wh_sees('sales') or wh_sees('marketing')));
drop policy if exists wh_team_reports_read on public.wh_team_reports;
create policy wh_team_reports_read on public.wh_team_reports for select to authenticated using ((select wh_sees('sales') or wh_sees('marketing')));

-- Changing what is yours, where "own only" is new.
do $$
declare r record; mine text;
begin
  for r in select * from (values ('wh_leads', 'owner_id', 'sales'), ('wh_mkt_content', 'owner_id', 'marketing'), ('wh_activities', 'owner_id', 'marketing'), ('wh_website_log', 'done_by', 'marketing')) v(t, col, area) loop
    mine := format('(%I = (select (wh_me()).id) and (select wh_area(%L)) = ''own'')', r.col, r.area);
    execute format('drop policy if exists %I on public.%I', r.t || '_own_add', r.t);
    execute format('create policy %I on public.%I for insert to authenticated with check %s', r.t || '_own_add', r.t, mine);
    execute format('drop policy if exists %I on public.%I', r.t || '_own_edit', r.t);
    execute format('create policy %I on public.%I for update to authenticated using %s with check %s', r.t || '_own_edit', r.t, mine, mine);
  end loop;
end $$;
alter policy wh_trials_add on public.wh_trials with check ((select wh_manages('sales')) or lead_id in (select wh_my_leads()));
alter policy wh_trials_edit on public.wh_trials using ((select wh_manages('classes') or wh_manages('sales')) or trainer_id = (select (wh_me()).id) or lead_id in (select wh_my_leads())) with check (wh_is_member());
-- A task is changed by whoever works in Projects, the project's lead, and whoever it is given to or came from.
create or replace function public.wh_may_change_task(p_project uuid, p_parent uuid, p_assignee uuid, p_reporter uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_manages('projects') or coalesce((wh_me()).id in (p_assignee, p_reporter), false)
    or exists (select 1 from wh_projects p where p.id = p_project and (p.owner_id is null or p.owner_id = (wh_me()).id))
    or exists (select 1 from wh_tasks t where t.id = p_parent and t.type <> 'Epic' and t.assignee_id = (wh_me()).id)
$$;
revoke execute on function public.wh_may_change_task(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.wh_may_change_task(uuid, uuid, uuid, uuid) to authenticated;
alter policy wh_tasks_edit on public.wh_tasks using (wh_is_member() and wh_may_change_task(project_id, parent_id, assignee_id, reporter_id)) with check (wh_is_member());

-- Deleting the main records is for whoever is in charge. "Restrictive" adds to the policies above instead of widening them.
do $$
declare r record;
begin
  for r in select * from (values ('wh_trainings', 'workshops'), ('wh_competitions', 'competitions'), ('wh_plans', 'yearlong'), ('wh_students', 'classes'), ('wh_sessions', 'classes'),
      ('wh_school_groups', 'schools'), ('wh_courses', 'courses'), ('wh_content', 'content'), ('wh_projects', 'projects'), ('wh_leads', 'sales'),
      ('wh_campaigns', 'marketing'), ('wh_mkt_content', 'marketing'), ('wh_activities', 'marketing'), ('wh_website_log', 'marketing')) v(t, area) loop
    execute format('drop policy if exists %I on public.%I', r.t || '_lead_deletes', r.t);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using ((select wh_leads_area(%L)))', r.t || '_lead_deletes', r.t, r.area);
  end loop;
end $$;
drop policy if exists wh_enrolments_lead_deletes on public.wh_enrolments;
create policy wh_enrolments_lead_deletes on public.wh_enrolments as restrictive for delete to authenticated using ((select wh_leads_area('classes') or wh_leads_area('yearlong')));
alter policy wh_tasks_delete on public.wh_tasks using ((select wh_leads_area('projects')) or reporter_id = (select (wh_me()).id)
  or exists (select 1 from wh_projects p where p.id = wh_tasks.project_id and p.owner_id = (wh_me()).id));

-- Anyone who can open Projects may start one that they lead themselves. Only whoever works in Projects starts one for
-- someone else or changes who leads it. The lead runs that one project; the people in charge of Projects see and change all of them.
alter policy wh_projects_add on public.wh_projects with check ((select wh_manages('projects')) or ((select wh_area('projects')) <> 'none' and owner_id = (select (wh_me()).id)));
alter policy wh_projects_edit on public.wh_projects with check ((select wh_manages('projects')) or owner_id = (select (wh_me()).id));
create or replace function public.wh_projects_tell() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is null then return new; end if;
  if tg_op = 'INSERT' then
    perform wh_tell(array_remove(wh_in_charge('projects') || array(select id from wh_members where is_owner), new.owner_id),
      'New project: ' || new.name, 'Led by ' || (select name from wh_members where id = new.owner_id), '/projects/' || new.id);
  elsif new.owner_id is not distinct from old.owner_id then return new;
  end if;
  perform wh_tell(array[new.owner_id], 'You now lead: ' || new.name, 'You can add issues and tasks and give them to people.', '/projects/' || new.id);
  return new;
end $$;
revoke execute on function public.wh_projects_tell() from public, anon, authenticated;
drop trigger if exists wh_projects_tell on public.wh_projects;
create trigger wh_projects_tell after insert or update of owner_id on public.wh_projects for each row execute function wh_projects_tell();
