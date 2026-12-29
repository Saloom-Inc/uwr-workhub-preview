-- =====================================================================
-- v30: six updates asked for on 29 December.
--   * After-school activities and school programs (area "schools"): groups, session logs, weekly and monthly reports
--   * Photos for each class, and files for school programs, in a private bucket only the right people can open
--   * Operations hears when a trainer has finished the day with every report in
--   * Whoever runs the classes hears when a student has 6 classes with reports: time for the mid-course feedback
--   * The trainer is asked for the trial report as soon as the trial ends
-- =====================================================================

-- ---------- The new area. Mirrored in src/data/areas.js. In schools, 'view' means only the schools someone is assigned to.
create or replace function public.wh_area_of(m public.wh_members, p_area text) returns text
language sql immutable set search_path = public as $$
  select case
    when m.id is null then 'none'
    when m.access = 'admin' then 'manage'
    when m.areas ? p_area then m.areas ->> p_area
    when p_area in ('sales', 'marketing') then case when array_append(m.also_teams, m.team) && array['Sales', 'Marketing'] then 'manage' else 'none' end
    when m.access = 'ops' then 'manage'
    when p_area in ('classes', 'schools') then case when m.access = 'trainer' or m.is_trainer then 'view' else 'none' end
    when p_area = 'competitions' then case when m.access = 'trainer' or m.is_trainer or 'Competitions' = any(m.also_teams) then 'view' else 'none' end
    when p_area = 'yearlong' then 'none'
    when p_area = 'content' and m.content_lead then 'manage'
    when p_area in ('workshops', 'content') then case when m.access = 'trainer' or m.is_trainer or m.content_lead or array_append(m.also_teams, m.team) && array['Operations', 'Technical'] then 'view' else 'none' end
    when p_area in ('courses', 'projects') then 'view'
    else 'none' end
$$;
do $$
declare f record; src text; fresh text;
begin
  for f in select * from (values
      ('wh_members_areas', '''content'', ''classes'')', '''content'', ''classes'', ''schools'')'),
      ('wh_members_areas_told', '(''courses'', ''Courses'', ''/courses''),', '(''courses'', ''Courses'', ''/courses''), (''schools'', ''Schools'', ''/schools''),')
    ) v(fn, was, now) loop
    src := pg_get_functiondef(to_regproc('public.' || f.fn));
    if strpos(src, f.now) > 0 then continue; end if;   -- already done
    fresh := replace(src, f.was, f.now);
    if fresh = src then raise exception 'v30: % is not what was expected', f.fn; end if;
    execute fresh;
  end loop;
end $$;

-- ---------- Alerts that go out once
create table if not exists public.wh_told_once (key text primary key, created_at timestamptz not null default now());
alter table public.wh_told_once enable row level security;   -- no policies: only the functions below touch it
revoke all on public.wh_told_once from anon, authenticated;
create or replace function public.wh_once(p_key text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into wh_told_once (key) values (p_key) on conflict do nothing;
  return found;
end $$;
revoke execute on function public.wh_once(text) from public, anon, authenticated;

-- ---------- Schools
create table if not exists public.wh_school_groups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('activity', 'program')),
  school text not null check (btrim(school) <> ''),
  name text not null check (btrim(name) <> ''),
  grades text not null default '',
  trainer_ids uuid[] not null default '{}',
  days int[] not null default '{}' check (days <@ array[0,1,2,3,4,5,6]),   -- 0 is Monday, as in wh_availability
  start_time time, end_time time,
  start_date date, end_date date,
  students text[] not null default '{}',
  report_every text not null default 'week' check (report_every in ('week', 'month')),
  status text not null default 'Active' check (status in ('Active', 'Paused', 'Finished')),
  note text not null default '',
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create table if not exists public.wh_school_logs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.wh_school_groups(id) on delete cascade,
  trainer_id uuid references public.wh_members(id) on delete set null,
  kind text not null check (kind in ('session', 'week', 'month')),
  date date not null,          -- the day of a session, the Monday of a week, the first of a month
  start_time time, end_time time,
  held boolean not null default true,
  covered text not null default '',
  activities text not null default '',
  next text not null default '',
  attendance jsonb not null default '{}'::jsonb check (jsonb_typeof(attendance) = 'object'),   -- {"Name": "Present"}
  headcount int check (headcount between 0 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, kind, date, trainer_id)
);
create index if not exists wh_school_logs_day on public.wh_school_logs(group_id, date);

create or replace function public.wh_in_school(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_manages('schools') or exists (select 1 from wh_school_groups g where g.id = p_group and (wh_me()).id = any(g.trainer_ids))
$$;
revoke execute on function public.wh_in_school(uuid) from public, anon;
grant execute on function public.wh_in_school(uuid) to authenticated;

-- A trainer keeps the list of students and the note of their own group. Everything else belongs to whoever is in charge.
create or replace function public.wh_school_groups_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := old.created_at; new.kind := old.kind;
  if auth.uid() is not null and not wh_manages('schools') then
    new := jsonb_populate_record(old, jsonb_build_object('students', to_jsonb(new.students), 'note', new.note));
  end if;
  return new;
end $$;
drop trigger if exists wh_school_groups_before on public.wh_school_groups;
create trigger wh_school_groups_before before update on public.wh_school_groups for each row execute function public.wh_school_groups_before();

create or replace function public.wh_school_groups_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform wh_tell(array(select unnest(new.trainer_ids) except select unnest(case when tg_op = 'UPDATE' then old.trainer_ids else '{}' end)),
    'You are assigned to ' || new.name || ', ' || new.school, case new.kind when 'activity' then 'Add attendance and a short report after each session' else 'Add a report every ' || new.report_every end, '/schools/' || new.id);
  return null;
end $$;
drop trigger if exists wh_school_groups_after on public.wh_school_groups;
create trigger wh_school_groups_after after insert or update of trainer_ids on public.wh_school_groups for each row execute function public.wh_school_groups_after();

create or replace function public.wh_school_logs_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare g wh_school_groups; me uuid := (wh_me()).id;
begin
  if tg_op = 'UPDATE' then new.group_id := old.group_id; new.kind := old.kind; new.created_at := old.created_at; end if;
  select * into g from wh_school_groups where id = new.group_id;
  if (g.kind = 'activity') <> (new.kind = 'session') then raise exception 'That kind of report does not belong here.'; end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    if new.trainer_id is null or not wh_manages('schools') then new.trainer_id := me; end if;
  elsif new.trainer_id is not null and not wh_manages('schools') then new.trainer_id := old.trainer_id;
  end if;
  if new.kind = 'week' then new.date := date_trunc('week', new.date)::date; elsif new.kind = 'month' then new.date := date_trunc('month', new.date)::date; end if;
  if new.held and btrim(new.covered) = '' then raise exception 'Write what was covered first.'; end if;
  if not new.held then new.attendance := '{}'; new.headcount := null; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists wh_school_logs_before on public.wh_school_logs;
create trigger wh_school_logs_before before insert or update on public.wh_school_logs for each row execute function public.wh_school_logs_before();

-- ---------- Has a trainer finished the day? Classes, trials and after-school sessions all count.
create or replace function public.wh_day_check(p_trainer uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Dubai')::date; clubs uuid[]; waiting int; done int; who text;
begin
  if p_trainer is null or p_date > today or p_date < today - 7 then return; end if;
  clubs := array(select g.id from wh_school_groups g where g.kind = 'activity' and g.status = 'Active' and p_trainer = any(g.trainer_ids)
    and (extract(isodow from p_date)::int - 1) = any(g.days) and p_date >= greatest(g.start_date, (g.created_at at time zone 'Asia/Dubai')::date) and p_date <= coalesce(g.end_date, p_date));
  waiting := (select count(*) from wh_sessions where trainer_id = p_trainer and date = p_date and status = 'Scheduled')
        + (select count(*) from wh_trials where trainer_id = p_trainer and date = p_date and status = 'Booked')
        + (select count(*) from unnest(clubs) c where not exists (select 1 from wh_school_logs l where l.group_id = c and l.kind = 'session' and l.date = p_date));
  done := (select count(*) from wh_sessions where trainer_id = p_trainer and date = p_date and status in ('Completed', 'Missed'))
        + (select count(*) from wh_trials where trainer_id = p_trainer and date = p_date and status in ('Done', 'No-show'))
        + (select count(*) from wh_school_logs l join wh_school_groups g on g.id = l.group_id where l.kind = 'session' and l.date = p_date and (l.trainer_id = p_trainer or g.id = any(clubs)));
  if waiting > 0 or done = 0 or not wh_once('day:' || p_trainer || ':' || p_date) then return; end if;
  who := (select name from wh_members where id = p_trainer);
  perform wh_tell(wh_in_charge('classes'),
    who || case when p_date = today then ' has finished for today' else ' has sent all reports for ' || to_char(p_date, 'Dy DD Mon') end,
    done || case when done = 1 then ' class, report is in' else ' classes, all reports are in' end, '/sessions?trainer=' || p_trainer || '&date=' || p_date);
end $$;

create or replace function public.wh_sessions_reported() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; e wh_enrolments;
begin
  if new.status in ('Completed', 'Missed') and new.status is distinct from old.status then perform wh_day_check(new.trainer_id, new.date); end if;
  if new.status = 'Completed' and btrim(new.feedback) <> '' then
    select count(*) into n from wh_sessions s where s.enrolment_id = new.enrolment_id and s.status = 'Completed' and btrim(s.feedback) <> '';
    select * into e from wh_enrolments where id = new.enrolment_id;
    if n >= 6 and e.midcourse_sent_at is null and e.status = 'Active' and wh_once('mid:' || new.enrolment_id) then
      perform wh_tell(wh_in_charge('classes'), 'Mid-course feedback: ' || (select name from wh_students where id = new.student_id),
        '6 classes done and all 6 reports are in. Check the report and send it to the parents.', '/students/' || new.student_id || '/report');
    end if;
  end if;
  return null;
end $$;
alter table public.wh_enrolments add column if not exists midcourse_sent_at timestamptz;
drop trigger if exists wh_sessions_reported on public.wh_sessions;
create trigger wh_sessions_reported after update of status, feedback on public.wh_sessions for each row execute function public.wh_sessions_reported();

create or replace function public.wh_trials_reported() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform wh_day_check(new.trainer_id, new.date); return null; end $$;
drop trigger if exists wh_trials_reported on public.wh_trials;
create trigger wh_trials_reported after update of status on public.wh_trials for each row
  when (new.status in ('Done', 'No-show') and new.status is distinct from old.status) execute function public.wh_trials_reported();

create or replace function public.wh_school_logs_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare g wh_school_groups; t uuid;
begin
  select * into g from wh_school_groups where id = new.group_id;
  if new.kind = 'session' then
    for t in select unnest(g.trainer_ids) loop perform wh_day_check(t, new.date); end loop;
  else
    perform wh_tell(wh_in_charge('schools'), case new.kind when 'week' then 'Weekly' else 'Monthly' end || ' report: ' || g.name || ', ' || g.school,
      'From ' || coalesce((select name from wh_members where id = new.trainer_id), 'a trainer'), '/schools/' || g.id);
  end if;
  return null;
end $$;
drop trigger if exists wh_school_logs_after on public.wh_school_logs;
create trigger wh_school_logs_after after insert on public.wh_school_logs for each row execute function public.wh_school_logs_after();

-- ---------- Reminders
-- The trainer is asked for a trial report as soon as the trial ends; a class report, and the training head, an hour later.
create or replace function public.wh_auto_feedback_tick() returns integer
language plpgsql security definer set search_path = public as $$
declare
  a wh_automations; s wh_sessions; t wh_trials;
  local_now timestamp := now() at time zone 'Asia/Dubai';
  n integer := 0;
begin
  if local_now::time < '08:00' then return 0; end if;   -- nobody needs this at night
  for a in select * from wh_automations where enabled and trigger = 'feedback_missing' loop
    for s in select * from wh_sessions where status = 'Scheduled' and date >= local_now::date - 7
               and date + end_time + interval '1 hour' <= local_now order by date, start_time loop
      if wh_auto_run(a, wh_auto_session_ctx(s) || jsonb_build_object('default_message', 'No report yet: {student}, {date} at {time}, with {trainer}'),
                     'feedback:' || s.id || ':' || local_now::date) then n := n + 1; end if;
    end loop;
    for t in select * from wh_trials where status = 'Booked' and date >= local_now::date - 7
               and date + end_time + case when a.params -> 'who' = '["trainer"]'::jsonb then interval '0' else interval '1 hour' end <= local_now order by date, start_time loop
      if wh_auto_run(a, jsonb_build_object('kind', 'trial', 'id', t.id, 'title', t.child_name || ' (trial)', 'student', t.child_name || ' (trial)',
                       'trainer_id', t.trainer_id, 'trainer', coalesce((select name from wh_members where id = t.trainer_id), ''),
                       'date', to_char(t.date, 'Dy Mon DD'), 'time', to_char(t.start_time, 'HH24:MI'), 'link', '/sessions?open=' || t.id,
                       'detail', to_char(t.date, 'Dy Mon DD') || ', ' || to_char(t.start_time, 'HH24:MI'),
                       'default_message', 'No report yet: {student}, {date} at {time}, with {trainer}'),
                     'feedback:' || t.id || ':' || local_now::date) then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;

-- After-school: the trainer the same day, whoever is in charge the next. Programs: Friday 2 PM, or 2 PM on the last day of the month.
create or replace function public.wh_auto_schools() returns integer
language plpgsql security definer set search_path = public as $$
declare local_now timestamp := now() at time zone 'Asia/Dubai'; g wh_school_groups; d date; n integer := 0;
begin
  if local_now::time < '08:00' then return 0; end if;
  for g in select * from wh_school_groups where status = 'Active' and cardinality(trainer_ids) > 0 loop
    if g.kind = 'activity' then
      foreach d in array array[local_now::date, local_now::date - 1] loop
        if (extract(isodow from d)::int - 1) = any(g.days) and d >= greatest(g.start_date, (g.created_at at time zone 'Asia/Dubai')::date) and d <= coalesce(g.end_date, d)
           and d + coalesce(g.end_time, '18:00') <= local_now
           and not exists (select 1 from wh_school_logs l where l.group_id = g.id and l.kind = 'session' and l.date = d) then
          if wh_once('club:' || g.id || ':' || d) then
            perform wh_tell(g.trainer_ids, 'Add the report: ' || g.name || ', ' || g.school, to_char(d, 'Dy DD Mon') || ', attendance and what you covered', '/schools/' || g.id || '?add=' || d);
            n := n + 1;
          end if;
          if d < local_now::date and wh_once('clubhead:' || g.id || ':' || d) then
            perform wh_tell(wh_in_charge('schools'), 'No report yet: ' || g.name || ', ' || g.school, to_char(d, 'Dy DD Mon'), '/schools/' || g.id);
            n := n + 1;
          end if;
        end if;
      end loop;
    elsif local_now::time >= '14:00' and local_now::date >= coalesce(g.start_date, local_now::date) and local_now::date <= coalesce(g.end_date, local_now::date)
        and (case g.report_every when 'week' then extract(isodow from local_now) = 5 else local_now::date = (date_trunc('month', local_now) + interval '1 month - 1 day')::date end)
        and not exists (select 1 from wh_school_logs l where l.group_id = g.id and l.kind = g.report_every and l.date = date_trunc(g.report_every, local_now)::date)
        and wh_once('program:' || g.id || ':' || local_now::date) then
      perform wh_tell(g.trainer_ids, 'This ' || g.report_every || '''s report: ' || g.name || ', ' || g.school, 'What you covered, and the slides you used', '/schools/' || g.id || '?add=' || local_now::date);
      n := n + 1;
    end if;
  end loop;
  delete from wh_told_once where created_at < now() - interval '60 days' and key not like 'mid:%';
  return n;
end $$;
select cron.schedule('wh-automations', '*/15 * * * *', $$select public.wh_auto_daily_reports(), public.wh_auto_ask_reports(), public.wh_auto_tick(), public.wh_auto_feedback_tick(), public.wh_auto_competitions(), public.wh_auto_schools()$$);

revoke execute on function public.wh_school_groups_before(), public.wh_school_groups_after(), public.wh_school_logs_before(), public.wh_school_logs_after(),
  public.wh_day_check(uuid, date), public.wh_sessions_reported(), public.wh_trials_reported(), public.wh_auto_feedback_tick(), public.wh_auto_schools() from public, anon, authenticated;

-- ---------- Photos of a class, and files of a school group or one of its reports
create table if not exists public.wh_media (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.wh_sessions(id) on delete cascade,
  log_id uuid references public.wh_school_logs(id) on delete cascade,
  group_id uuid references public.wh_school_groups(id) on delete cascade,
  kind text not null check (kind in ('photo', 'file', 'link')),
  name text not null default '',
  url text not null default '',
  path text not null default '',
  size bigint not null default 0,
  mime text not null default '',
  author_id uuid references public.wh_members(id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(session_id, log_id, group_id) = 1),
  check (case when kind = 'link' then url ~* '^https?://' and path = '' else path <> '' and url = '' end)
);
create index if not exists wh_media_session on public.wh_media(session_id);
create index if not exists wh_media_log on public.wh_media(log_id);
create index if not exists wh_media_group on public.wh_media(group_id);

-- Who may open or add the files of a class, a report or a group. Never Sales, never other trainers.
create or replace function public.wh_media_may(p_kind text, p_id uuid, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).id is not null and case p_kind
    when 'session' then wh_manages('classes') or (not p_write and wh_manages('yearlong')) or exists (select 1 from wh_sessions s where s.id = p_id and s.trainer_id = (wh_me()).id)
    when 'log' then wh_in_school((select l.group_id from wh_school_logs l where l.id = p_id))
    when 'group' then wh_in_school(p_id)
    else false end, false)
$$;
-- The same for a file in storage, named session/<id>/..., log/<id>/... or group/<id>/...
create or replace function public.wh_media_path(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_name ~ '^(session|log|group)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[^/]+$'
    then wh_media_may(split_part(p_name, '/', 1), split_part(p_name, '/', 2)::uuid, p_write) else false end
$$;
revoke execute on function public.wh_media_may(text, uuid, boolean), public.wh_media_path(text, boolean) from public, anon;
grant execute on function public.wh_media_may(text, uuid, boolean), public.wh_media_path(text, boolean) to authenticated;

create or replace function public.wh_media_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.author_id := (wh_me()).id; new.created_at := now();
  -- A row can only point at a file of the same class, report or group.
  if new.kind <> 'link' and new.path not like (case when new.session_id is not null then 'session/' || new.session_id when new.log_id is not null then 'log/' || new.log_id else 'group/' || new.group_id end) || '/%' then
    raise exception 'That file belongs somewhere else.';
  end if;
  return new;
end $$;
revoke execute on function public.wh_media_before() from public, anon, authenticated;
drop trigger if exists wh_media_before on public.wh_media;
create trigger wh_media_before before insert on public.wh_media for each row execute function public.wh_media_before();

insert into storage.buckets (id, name, public, file_size_limit) values ('wh-media', 'wh-media', false, 52428800) on conflict (id) do nothing;
drop policy if exists wh_media_files_read on storage.objects;
create policy wh_media_files_read on storage.objects for select to authenticated using (bucket_id = 'wh-media'
  and (public.wh_media_path(name, false) or (select case split_part(name, '/', 1) when 'session' then public.wh_manages('classes') else public.wh_manages('schools') end)));
drop policy if exists wh_media_files_add on storage.objects;
create policy wh_media_files_add on storage.objects for insert to authenticated with check (bucket_id = 'wh-media' and public.wh_media_path(name, true));
drop policy if exists wh_media_files_delete on storage.objects;
create policy wh_media_files_delete on storage.objects for delete to authenticated using (bucket_id = 'wh-media'
  and ((owner_id = auth.uid()::text and public.wh_media_path(name, true)) or (select case split_part(name, '/', 1) when 'session' then public.wh_manages('classes') else public.wh_manages('schools') end)));

-- ---------- Who can read and change what
alter table public.wh_school_groups enable row level security;
alter table public.wh_school_logs enable row level security;
alter table public.wh_media enable row level security;
revoke all on public.wh_school_groups, public.wh_school_logs, public.wh_media from anon;
grant select, insert, update, delete on public.wh_school_groups, public.wh_school_logs to authenticated;
grant select, insert, delete on public.wh_media to authenticated;

drop policy if exists wh_school_groups_read on public.wh_school_groups;
create policy wh_school_groups_read on public.wh_school_groups for select to authenticated using ((select wh_manages('schools')) or (select (wh_me()).id) = any(trainer_ids));
drop policy if exists wh_school_groups_write on public.wh_school_groups;
create policy wh_school_groups_write on public.wh_school_groups for all to authenticated using ((select wh_manages('schools'))) with check ((select wh_manages('schools')));
drop policy if exists wh_school_groups_own on public.wh_school_groups;
create policy wh_school_groups_own on public.wh_school_groups for update to authenticated using ((select (wh_me()).id) = any(trainer_ids)) with check ((select (wh_me()).id) = any(trainer_ids));

drop policy if exists wh_school_logs_read on public.wh_school_logs;
create policy wh_school_logs_read on public.wh_school_logs for select to authenticated using (wh_in_school(group_id));
drop policy if exists wh_school_logs_add on public.wh_school_logs;
create policy wh_school_logs_add on public.wh_school_logs for insert to authenticated with check (wh_in_school(group_id));
drop policy if exists wh_school_logs_edit on public.wh_school_logs;
create policy wh_school_logs_edit on public.wh_school_logs for update to authenticated
  using ((select wh_manages('schools')) or (trainer_id = (select (wh_me()).id) and wh_in_school(group_id))) with check (wh_in_school(group_id));
drop policy if exists wh_school_logs_delete on public.wh_school_logs;
create policy wh_school_logs_delete on public.wh_school_logs for delete to authenticated
  using ((select wh_manages('schools')) or (trainer_id = (select (wh_me()).id) and wh_in_school(group_id)));

drop policy if exists wh_media_read on public.wh_media;
create policy wh_media_read on public.wh_media for select to authenticated using (
  wh_media_may(case when session_id is not null then 'session' when log_id is not null then 'log' else 'group' end, coalesce(session_id, log_id, group_id), false));
drop policy if exists wh_media_add on public.wh_media;
create policy wh_media_add on public.wh_media for insert to authenticated with check (
  wh_media_may(case when session_id is not null then 'session' when log_id is not null then 'log' else 'group' end, coalesce(session_id, log_id, group_id), true));
drop policy if exists wh_media_delete on public.wh_media;
create policy wh_media_delete on public.wh_media for delete to authenticated using (
  author_id = (select (wh_me()).id) or case when session_id is not null then (select wh_manages('classes')) else (select wh_manages('schools')) end);

do $$
declare t text;
begin
  foreach t in array array['wh_school_groups', 'wh_school_logs', 'wh_media'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
