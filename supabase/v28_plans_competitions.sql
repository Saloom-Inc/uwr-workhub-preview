-- =====================================================================
-- v28: year-long plans and competitions.
-- A plan is a list of courses in order. Each student on it keeps their own copy of that order,
-- so one child can take a different path. The database keeps track of what is started and finished.
-- =====================================================================
create table if not exists public.wh_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  audience text not null default '',
  course_ids uuid[] not null default '{}',
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.wh_plan_students (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.wh_plans(id) on delete restrict,
  student_id uuid not null references public.wh_students(id) on delete cascade,
  course_ids uuid[] not null default '{}',
  start_date date,
  end_date date,
  status text not null default 'Active' check (status in ('Active','Paused','Completed','Stopped')),
  note text not null default '',
  started uuid[] not null default '{}',     -- kept by the database
  finished uuid[] not null default '{}',    -- kept by the database
  nudged uuid,                              -- the course whose end was already announced
  created_at timestamptz not null default now()
);
create unique index if not exists wh_plan_students_one on public.wh_plan_students(student_id) where status in ('Active','Paused');
create index if not exists wh_plan_students_plan on public.wh_plan_students(plan_id);

create or replace function public.wh_plan_students_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if cardinality(new.course_ids) = 0 then select course_ids into new.course_ids from wh_plans where id = new.plan_id; end if;
  new.started := array(select distinct course_id from wh_enrolments where student_id = new.student_id and status <> 'Cancelled');
  new.finished := array(select distinct course_id from wh_enrolments where student_id = new.student_id and status = 'Completed');
  return new;
end $$;
revoke execute on function public.wh_plan_students_before() from public, anon, authenticated;
drop trigger if exists wh_plan_students_before on public.wh_plan_students;
create trigger wh_plan_students_before before insert or update on public.wh_plan_students for each row execute function wh_plan_students_before();

-- A course started, finished or removed: refresh the student's plan.
create or replace function public.wh_enrolments_plan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update wh_plan_students set started = '{}' where student_id = case when tg_op = 'DELETE' then old.student_id else new.student_id end and status in ('Active','Paused');
  return null;
end $$;
revoke execute on function public.wh_enrolments_plan() from public, anon, authenticated;
drop trigger if exists wh_enrolments_plan on public.wh_enrolments;
create trigger wh_enrolments_plan after insert or update of course_id, status, student_id or delete on public.wh_enrolments for each row execute function wh_enrolments_plan();

-- Two classes before a course ends, operations hears what comes next. Once for each course.
create or replace function public.wh_sessions_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare e wh_enrolments; p wh_plan_students; left_over int; nxt uuid; child text; ending text;
begin
  if new.status <> 'Completed' or (tg_op = 'UPDATE' and old.status = 'Completed') then return new; end if;
  select * into e from wh_enrolments where id = new.enrolment_id;
  if e.status <> 'Active' then return new; end if;
  left_over := e.sessions_planned - (select count(*) from wh_sessions where enrolment_id = e.id and status = 'Completed');
  if left_over > 2 then return new; end if;
  select * into p from wh_plan_students where student_id = e.student_id and status = 'Active' and e.course_id = any(course_ids) and nudged is distinct from e.course_id;
  if p.id is null then return new; end if;
  select c into nxt from unnest(p.course_ids) with ordinality u(c, n) where c <> all(p.started) and exists (select 1 from wh_courses where id = c) order by n limit 1;
  child := (select name from wh_students where id = e.student_id);
  ending := (select name from wh_courses where id = e.course_id) || case when left_over <= 0 then ' is finished' when left_over = 1 then ' has 1 class left' else ' has ' || left_over || ' classes left' end;
  if nxt is null then
    perform wh_tell(array(select id from wh_members where access = 'ops'), 'Year-long plan ending: ' || child, ending || ', and it is the last course. Talk to the parent about what comes after.', '/year-long?open=' || p.id);
  else
    perform wh_tell(array(select id from wh_members where access = 'ops'), 'Next course for ' || child || ': ' || (select name from wh_courses where id = nxt), ending || '. Choose the trainer and start it.', '/year-long?open=' || p.id);
  end if;
  update wh_plan_students set nudged = e.course_id where id = p.id;
  return new;
end $$;
revoke execute on function public.wh_sessions_plan() from public, anon, authenticated;
drop trigger if exists wh_sessions_plan on public.wh_sessions;
create trigger wh_sessions_plan after insert or update of status on public.wh_sessions for each row execute function wh_sessions_plan();

-- ---------- Competitions ----------
create table if not exists public.wh_competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  season text not null default '',
  location text not null default '',
  register_by date,
  event_date date,
  end_date date,
  coach_id uuid references public.wh_members(id) on delete set null,
  link text not null default '',
  fee text not null default '',
  note text not null default '',
  reminded_on date,
  created_at timestamptz not null default now()
);
create table if not exists public.wh_competition_teams (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.wh_competitions(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  number text not null default '',
  coach_id uuid references public.wh_members(id) on delete set null,
  result text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.wh_competition_entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.wh_competitions(id) on delete cascade,
  student_id uuid not null references public.wh_students(id) on delete cascade,
  team_id uuid references public.wh_competition_teams(id) on delete set null,
  status text not null default 'To register' check (status in ('To register','Registered','Withdrawn')),
  fee_paid boolean not null default false,
  consent boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (competition_id, student_id)
);
create index if not exists wh_competition_teams_comp on public.wh_competition_teams(competition_id);
create index if not exists wh_competition_entries_student on public.wh_competition_entries(student_id);
create index if not exists wh_competition_entries_team on public.wh_competition_entries(team_id);

-- The coach of the whole competition, or of the student's team.
create or replace function public.wh_coaches_entry(p_competition uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(exists (select 1 from wh_competitions c where c.id = p_competition and c.coach_id = (wh_me()).id)
      or exists (select 1 from wh_competition_teams t where t.id = p_team and t.coach_id = (wh_me()).id), false)
$$;
revoke execute on function public.wh_coaches_entry(uuid, uuid) from public, anon;
grant execute on function public.wh_coaches_entry(uuid, uuid) to authenticated;

-- Who may see a student: ops/admins, a trainer on one of the student's courses, or their competition coach.
create or replace function public.wh_can_see_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_is_ops() or exists (select 1 from wh_enrolments e where e.student_id = p_student and e.trainer_id = (wh_me()).id and (wh_me()).id is not null)
    or exists (select 1 from wh_competition_entries n where n.student_id = p_student and n.status <> 'Withdrawn' and wh_coaches_entry(n.competition_id, n.team_id))
$$;
revoke execute on function public.wh_can_see_student(uuid) from public, anon;
grant execute on function public.wh_can_see_student(uuid) to authenticated;

create or replace function public.wh_competition_entries_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.competition_id, new.student_id) is distinct from (old.competition_id, old.student_id) then
    raise exception 'Remove the student and add them to the other competition instead.';
  end if;
  if new.team_id is not null and not exists (select 1 from wh_competition_teams where id = new.team_id and competition_id = new.competition_id) then
    raise exception 'That team is not in this competition.';
  end if;
  return new;
end $$;
revoke execute on function public.wh_competition_entries_before() from public, anon, authenticated;
drop trigger if exists wh_competition_entries_before on public.wh_competition_entries;
create trigger wh_competition_entries_before before insert or update on public.wh_competition_entries for each row execute function wh_competition_entries_before();

-- The coach hears once about everyone added together, not once for each child.
create or replace function public.wh_competition_entries_told() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'INSERT' then
    for r in select c.id, c.name, coalesce(t.coach_id, c.coach_id) as coach, count(*) n, string_agg(s.name, ', ' order by s.name) kids
             from added a join wh_competitions c on c.id = a.competition_id join wh_students s on s.id = a.student_id left join wh_competition_teams t on t.id = a.team_id
             group by 1, 2, 3 loop
      perform wh_tell(array[r.coach], r.name || ': ' || r.n || case when r.n = 1 then ' student added' else ' students added' end, r.kids, '/competitions/' || r.id);
    end loop;
  else
    for r in select c.id, c.name, t.name as team, t.coach_id as coach, string_agg(s.name, ', ' order by s.name) kids
             from added a join gone g on g.id = a.id join wh_competitions c on c.id = a.competition_id join wh_students s on s.id = a.student_id join wh_competition_teams t on t.id = a.team_id
             where a.team_id is distinct from g.team_id group by 1, 2, 3, 4 loop
      perform wh_tell(array[r.coach], 'New in your team ' || r.team || ': ' || r.kids, r.name, '/competitions/' || r.id);
    end loop;
  end if;
  return null;
end $$;
revoke execute on function public.wh_competition_entries_told() from public, anon, authenticated;
drop trigger if exists wh_competition_entries_added on public.wh_competition_entries;
create trigger wh_competition_entries_added after insert on public.wh_competition_entries referencing new table as added for each statement execute function wh_competition_entries_told();
drop trigger if exists wh_competition_entries_moved on public.wh_competition_entries;
create trigger wh_competition_entries_moved after update on public.wh_competition_entries referencing old table as gone new table as added for each statement execute function wh_competition_entries_told();

-- Registration is closing and someone is not registered: 14, 7, 3 and 1 days before, and on the day.
create or replace function public.wh_auto_competitions() returns integer
language plpgsql security definer set search_path = public as $$
declare local_now timestamp := now() at time zone 'Asia/Dubai'; c record; n integer := 0;
begin
  if local_now::time < '08:00' then return 0; end if;
  for c in select k.id, k.name, k.register_by, k.coach_id, count(e.id) waiting from wh_competitions k join wh_competition_entries e on e.competition_id = k.id and e.status = 'To register'
           where k.register_by - local_now::date in (0, 1, 3, 7, 14) and k.reminded_on is distinct from local_now::date group by k.id loop
    perform wh_tell(array(select id from wh_members where access = 'ops' or id = c.coach_id),
      'Registration for ' || c.name || case c.register_by - local_now::date when 0 then ' closes today' when 1 then ' closes tomorrow' else ' closes ' || to_char(c.register_by, 'Dy DD Mon') end,
      c.waiting || case when c.waiting = 1 then ' student is' else ' students are' end || ' not registered yet', '/competitions/' || c.id);
    update wh_competitions set reminded_on = local_now::date where id = c.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.wh_auto_competitions() from public, anon, authenticated;
select cron.schedule('wh-automations', '*/15 * * * *', $$select public.wh_auto_daily_reports(), public.wh_auto_ask_reports(), public.wh_auto_tick(), public.wh_auto_feedback_tick(), public.wh_auto_competitions()$$);

alter table public.wh_plans enable row level security;
alter table public.wh_plan_students enable row level security;
alter table public.wh_competitions enable row level security;
alter table public.wh_competition_teams enable row level security;
alter table public.wh_competition_entries enable row level security;
revoke all on public.wh_plans, public.wh_plan_students, public.wh_competitions, public.wh_competition_teams, public.wh_competition_entries from anon;
grant select, insert, update, delete on public.wh_plans, public.wh_plan_students, public.wh_competitions, public.wh_competition_teams, public.wh_competition_entries to authenticated;

drop policy if exists wh_plans_read on public.wh_plans;
create policy wh_plans_read on public.wh_plans for select to authenticated using (wh_is_member());
drop policy if exists wh_plans_write on public.wh_plans;
create policy wh_plans_write on public.wh_plans for all to authenticated using (wh_is_ops()) with check (wh_is_ops());
drop policy if exists wh_plan_students_read on public.wh_plan_students;
create policy wh_plan_students_read on public.wh_plan_students for select to authenticated using (wh_can_see_student(student_id));
drop policy if exists wh_plan_students_write on public.wh_plan_students;
create policy wh_plan_students_write on public.wh_plan_students for all to authenticated using (wh_is_ops()) with check (wh_is_ops());

-- Dates and team names are for everyone; which child is in it is not.
drop policy if exists wh_competitions_read on public.wh_competitions;
create policy wh_competitions_read on public.wh_competitions for select to authenticated using (wh_is_member());
drop policy if exists wh_competitions_write on public.wh_competitions;
create policy wh_competitions_write on public.wh_competitions for all to authenticated using (wh_is_ops()) with check (wh_is_ops());
drop policy if exists wh_competition_teams_read on public.wh_competition_teams;
create policy wh_competition_teams_read on public.wh_competition_teams for select to authenticated using (wh_is_member());
drop policy if exists wh_competition_teams_write on public.wh_competition_teams;
create policy wh_competition_teams_write on public.wh_competition_teams for all to authenticated using (wh_is_ops()) with check (wh_is_ops());
drop policy if exists wh_competition_entries_read on public.wh_competition_entries;
create policy wh_competition_entries_read on public.wh_competition_entries for select to authenticated using (wh_can_see_student(student_id));
drop policy if exists wh_competition_entries_write on public.wh_competition_entries;
create policy wh_competition_entries_write on public.wh_competition_entries for all to authenticated using (wh_is_ops()) with check (wh_is_ops());
-- A coach ticks off registration, consent and payment, and moves students between teams of the same competition.
drop policy if exists wh_competition_entries_coach on public.wh_competition_entries;
create policy wh_competition_entries_coach on public.wh_competition_entries for update to authenticated
  using (wh_coaches_entry(competition_id, team_id)) with check (wh_coaches_entry(competition_id, team_id));

do $$
declare t text;
begin
  foreach t in array array['wh_plans','wh_plan_students','wh_competitions','wh_competition_teams','wh_competition_entries'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
