-- =====================================================================
-- v29: the Access page. The owner decides, area by area, who is in charge, who can look and who has no access.
--   wh_members.areas keeps only what differs from the person's usual level, e.g. {"competitions": "manage"}.
--   Admins always have everything. Only the owner can change areas. Alerts follow whoever is in charge.
-- Mirrored in src/data/areas.js: change both together.
-- =====================================================================
alter table public.wh_members add column if not exists areas jsonb not null default '{}'::jsonb;

-- The level someone has in an area: 'none', 'view' or 'manage'. In classes, 'view' means only their own classes.
create or replace function public.wh_area_of(m public.wh_members, p_area text) returns text
language sql immutable set search_path = public as $$
  select case
    when m.id is null then 'none'
    when m.access = 'admin' then 'manage'
    when m.areas ? p_area then m.areas ->> p_area
    when p_area in ('sales', 'marketing') then case when array_append(m.also_teams, m.team) && array['Sales', 'Marketing'] then 'manage' else 'none' end
    when m.access = 'ops' then 'manage'
    when p_area = 'classes' then case when m.access = 'trainer' or m.is_trainer then 'view' else 'none' end
    when p_area = 'competitions' then case when m.access = 'trainer' or m.is_trainer or 'Competitions' = any(m.also_teams) then 'view' else 'none' end
    when p_area = 'yearlong' then 'none'
    when p_area = 'content' and m.content_lead then 'manage'
    when p_area in ('workshops', 'content') then case when m.access = 'trainer' or m.is_trainer or m.content_lead or array_append(m.also_teams, m.team) && array['Operations', 'Technical'] then 'view' else 'none' end
    when p_area in ('courses', 'projects') then 'view'
    else 'none' end
$$;
create or replace function public.wh_area(p_area text) returns text
language sql stable security definer set search_path = public as $$ select wh_area_of(wh_me(), p_area) $$;
create or replace function public.wh_manages(p_area text) returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(wh_area_of(wh_me(), p_area) = 'manage', false) $$;
-- For the server functions, which work for a person who is not logged in to the database.
create or replace function public.wh_area_for(p_member uuid, p_area text) returns text
language sql stable security definer set search_path = public as $$ select coalesce((select wh_area_of(m, p_area) from wh_members m where m.id = p_member), 'none') $$;
-- Who gets the alerts of an area. Admins only when nobody else is in charge.
create or replace function public.wh_in_charge(p_area text) returns uuid[]
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from wh_members m where m.access <> 'admin' and wh_area_of(m, p_area) = 'manage')
    then array(select m.id from wh_members m where m.access <> 'admin' and wh_area_of(m, p_area) = 'manage')
    else array(select m.id from wh_members m where m.access = 'admin') end
$$;
revoke execute on function public.wh_area_of(public.wh_members, text), public.wh_area(text), public.wh_manages(text), public.wh_area_for(uuid, text), public.wh_in_charge(text) from public, anon;
revoke execute on function public.wh_area_for(uuid, text), public.wh_in_charge(text) from authenticated;
grant execute on function public.wh_area_of(public.wh_members, text), public.wh_area(text), public.wh_manages(text) to authenticated;
grant execute on function public.wh_area_for(uuid, text) to service_role;

-- Only the owner changes areas, and only to levels that exist.
create or replace function public.wh_members_areas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.areas is not distinct from old.areas then return new; end if;
  if tg_op = 'INSERT' and new.areas = '{}'::jsonb then return new; end if;
  if auth.uid() is not null and not wh_is_owner() then raise exception 'Only the owner can change access to an area.'; end if;
  if jsonb_typeof(new.areas) <> 'object' or exists (select 1 from jsonb_each_text(new.areas) a where coalesce(not case
      when a.key in ('workshops', 'competitions', 'content', 'classes') then a.value in ('none', 'view', 'manage')
      when a.key in ('courses', 'projects') then a.value in ('view', 'manage')
      when a.key in ('yearlong', 'sales', 'marketing') then a.value in ('none', 'manage') else false end, true)) then
    raise exception 'That access level does not exist.';
  end if;
  return new;
end $$;
drop trigger if exists wh_members_areas on public.wh_members;
create trigger wh_members_areas before insert or update of areas on public.wh_members for each row execute function public.wh_members_areas();

-- Tell people when they are put in charge of something, or no longer are.
create or replace function public.wh_members_areas_told() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select * from (values ('workshops', 'Workshops', '/workshops'), ('competitions', 'Competitions', '/competitions'), ('yearlong', 'Year-long', '/year-long'),
      ('classes', 'Classes and students', '/sessions'), ('courses', 'Courses', '/courses'), ('content', 'Content', '/content'), ('projects', 'Projects', '/projects'),
      ('sales', 'Sales', '/sales'), ('marketing', 'Marketing', '/marketing')) v(area, label, link) loop
    if (wh_area_of(new, a.area) = 'manage') is distinct from (wh_area_of(old, a.area) = 'manage') then
      if wh_area_of(new, a.area) = 'manage' then
        perform wh_tell(array[new.id], case when a.area in ('sales', 'marketing') then 'You now work in ' else 'You are now in charge of ' end || a.label, '', a.link);
      else
        perform wh_tell(array[new.id], 'You no longer look after ' || a.label, '', '/');
      end if;
    end if;
  end loop;
  return null;
end $$;
drop trigger if exists wh_members_areas_told on public.wh_members;
create trigger wh_members_areas_told after update of areas on public.wh_members for each row when (new.areas is distinct from old.areas) execute function public.wh_members_areas_told();
revoke execute on function public.wh_members_areas(), public.wh_members_areas_told() from public, anon, authenticated;

-- The older checks now ask about the area instead of the job.
create or replace function public.wh_in_growth() returns boolean
language sql stable security definer set search_path = public as $$ select wh_manages('sales') or wh_manages('marketing') $$;
create or replace function public.wh_is_content() returns boolean
language sql stable security definer set search_path = public as $$ select wh_manages('content') $$;
create or replace function public.wh_in_delivery() returns boolean
language sql stable security definer set search_path = public as $$ select wh_area('content') <> 'none' $$;
-- Registering students or planning their year needs the student list, so those two areas see it as well.
create or replace function public.wh_can_see_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_manages('classes') or wh_manages('yearlong') or wh_manages('competitions')
    or exists (select 1 from wh_enrolments e where e.student_id = p_student and e.trainer_id = (wh_me()).id and (wh_me()).id is not null)
    or exists (select 1 from wh_competition_entries n where n.student_id = p_student and n.status <> 'Withdrawn' and wh_coaches_entry(n.competition_id, n.team_id))
$$;

do $$
declare f record; src text; fresh text;
begin
  for f in select * from (values
      ('wh_sessions_before', 'wh_is_ops()', 'wh_manages(''classes'')'),
      ('wh_students_google', 'wh_is_ops()', 'wh_manages(''classes'')'),
      ('wh_trials_before', 'wh_is_ops()', 'wh_manages(''classes'')'),
      ('wh_trials_before', 'wh_in_growth()', 'wh_manages(''sales'')'),
      ('wh_can_add_issue', 'wh_is_ops()', 'wh_manages(''projects'')'),
      ('wh_trials_after', 'array(select id from wh_members where access = ''ops'')', 'wh_in_charge(''classes'')'),
      ('wh_leads_paid', 'array(select id from wh_members where access = ''ops'')', 'wh_in_charge(''classes'')'),
      ('wh_sessions_plan', 'array(select id from wh_members where access = ''ops'')', 'wh_in_charge(''yearlong'')'),
      ('wh_auto_competitions', 'array(select id from wh_members where access = ''ops'' or id = c.coach_id)', 'wh_in_charge(''competitions'') || c.coach_id')
    ) v(fn, was, now) loop
    src := pg_get_functiondef(to_regproc('public.' || f.fn));
    if strpos(src, f.now) > 0 then continue; end if;   -- already done
    fresh := replace(src, f.was, f.now);
    if fresh = src then raise exception 'v29: % is not what was expected', f.fn; end if;
    execute fresh;
  end loop;
end $$;

-- Who can read and change what. "(select ...)" asks once per query instead of once per row.
drop policy if exists wh_trainings_all on public.wh_trainings;
drop policy if exists wh_trainings_read on public.wh_trainings;
drop policy if exists wh_trainings_write on public.wh_trainings;
drop policy if exists wh_trainings_own on public.wh_trainings;
create policy wh_trainings_read on public.wh_trainings for select to authenticated using ((select wh_area('workshops')) <> 'none' or trainer_id = (select (wh_me()).id));
create policy wh_trainings_write on public.wh_trainings for all to authenticated using ((select wh_manages('workshops'))) with check ((select wh_manages('workshops')));
create policy wh_trainings_own on public.wh_trainings for update to authenticated using (trainer_id = (select (wh_me()).id)) with check (trainer_id = (select (wh_me()).id));

alter policy wh_content_read on public.wh_content using ((select wh_area('content')) <> 'none' or owner_id = (select (wh_me()).id) or reviewer_id = (select (wh_me()).id));

alter policy wh_competitions_read on public.wh_competitions using ((select wh_area('competitions')) <> 'none' or coach_id = (select (wh_me()).id));
alter policy wh_competition_teams_read on public.wh_competition_teams using ((select wh_area('competitions')) <> 'none' or coach_id = (select (wh_me()).id));
alter policy wh_competitions_write on public.wh_competitions using ((select wh_manages('competitions'))) with check ((select wh_manages('competitions')));
alter policy wh_competition_teams_write on public.wh_competition_teams using ((select wh_manages('competitions'))) with check ((select wh_manages('competitions')));
alter policy wh_competition_entries_write on public.wh_competition_entries using ((select wh_manages('competitions'))) with check ((select wh_manages('competitions')));

alter policy wh_plans_write on public.wh_plans using ((select wh_manages('yearlong'))) with check ((select wh_manages('yearlong')));
alter policy wh_plan_students_write on public.wh_plan_students using ((select wh_manages('yearlong'))) with check ((select wh_manages('yearlong')));

alter policy wh_students_write on public.wh_students using ((select wh_manages('classes'))) with check ((select wh_manages('classes')));
alter policy wh_enrolments_read on public.wh_enrolments using ((select wh_manages('classes') or wh_manages('yearlong')) or trainer_id = (select (wh_me()).id));
alter policy wh_enrolments_write on public.wh_enrolments using ((select wh_manages('classes') or wh_manages('yearlong'))) with check ((select wh_manages('classes') or wh_manages('yearlong')));
alter policy wh_sessions_read on public.wh_sessions using ((select wh_manages('classes') or wh_manages('yearlong')) or trainer_id = (select (wh_me()).id));
alter policy wh_sessions_add on public.wh_sessions with check ((select wh_manages('classes')));
alter policy wh_sessions_edit on public.wh_sessions using ((select wh_manages('classes')) or trainer_id = (select (wh_me()).id)) with check (wh_is_member());
alter policy wh_sessions_delete on public.wh_sessions using ((select wh_manages('classes')));
alter policy wh_availability_write on public.wh_availability using (member_id = (select (wh_me()).id) or (select wh_manages('classes'))) with check (member_id = (select (wh_me()).id) or (select wh_manages('classes')));
alter policy wh_trials_add on public.wh_trials with check ((select wh_manages('sales')));
alter policy wh_trials_read on public.wh_trials using ((select wh_manages('classes') or wh_manages('sales')) or trainer_id = (select (wh_me()).id));
alter policy wh_trials_edit on public.wh_trials using ((select wh_manages('classes') or wh_manages('sales')) or trainer_id = (select (wh_me()).id)) with check (wh_is_member());

alter policy wh_courses_write on public.wh_courses using ((select wh_manages('courses'))) with check ((select wh_manages('courses')));
alter policy wh_programs_write on public.wh_programs using ((select wh_manages('courses') or wh_in_growth())) with check ((select wh_manages('courses') or wh_in_growth()));

alter policy wh_projects_add on public.wh_projects with check ((select wh_manages('projects')));
alter policy wh_projects_edit on public.wh_projects using ((select wh_manages('projects')) or owner_id = (select (wh_me()).id));
alter policy wh_projects_delete on public.wh_projects using ((select wh_manages('projects')));
alter policy wh_tasks_delete on public.wh_tasks using ((select wh_manages('projects')) or reporter_id = (select (wh_me()).id)
  or exists (select 1 from wh_projects p where p.id = wh_tasks.project_id and p.owner_id = (wh_me()).id));

alter policy wh_leads_all on public.wh_leads using ((select wh_manages('sales'))) with check ((select wh_manages('sales')));
alter policy wh_campaigns_all on public.wh_campaigns using ((select wh_manages('marketing'))) with check ((select wh_manages('marketing')));
alter policy wh_mkt_content_all on public.wh_mkt_content using ((select wh_manages('marketing'))) with check ((select wh_manages('marketing')));
alter policy wh_activities_all on public.wh_activities using ((select wh_manages('marketing'))) with check ((select wh_manages('marketing')));
alter policy wh_website_log_all on public.wh_website_log using ((select wh_manages('marketing'))) with check ((select wh_manages('marketing')));
