-- =====================================================================
-- v25: free trials, from Sales to a booked trainer to a paid student.
--   Sales asks for a trial on an enquiry (course + times the parent prefers).
--   Operations picks a free trainer and confirms the time; only they can book.
--   The trainer runs it and writes a short report; Sales is told to call within 48 hours.
--   When the enquiry is marked Paid, the student and enrolment are made from these details.
--   The parent's phone and the fee stay in Sales: they are never copied to the trial.
-- =====================================================================
create table if not exists public.wh_trials (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.wh_leads(id) on delete cascade,
  child_name text not null check (btrim(child_name) <> ''),
  grade text not null default '',
  parent_name text not null default '',
  course_id uuid references public.wh_courses(id) on delete set null,
  preferred jsonb not null default '[]'::jsonb check (case when jsonb_typeof(preferred) = 'array' then jsonb_array_length(preferred) <= 3 else false end),
  note text not null default '',
  requested_by uuid references public.wh_members(id) on delete set null,
  status text not null default 'Requested' check (status in ('Requested','Booked','Done','No-show','Cancelled')),
  trainer_id uuid references public.wh_members(id) on delete set null,
  date date,
  start_time time,
  end_time time,
  location text not null default '',
  level text not null default '' check (level in ('','Loved it','Enjoyed it','Not sure yet')),
  report text not null default '',
  fit_course_id uuid references public.wh_courses(id) on delete set null,
  report_at timestamptz,
  student_id uuid references public.wh_students(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  check (status not in ('Booked','Done','No-show') or (date is not null and start_time is not null and end_time is not null))
);
create unique index if not exists wh_trials_one_open on public.wh_trials(lead_id) where status in ('Requested','Booked');
create index if not exists wh_trials_trainer_date on public.wh_trials(trainer_id, date);
create index if not exists wh_trials_lead on public.wh_trials(lead_id, created_at);

-- Is this trainer already taken? Counts classes and trials. Waits for anyone booking the same trainer and day.
create or replace function public.wh_trainer_taken(p_trainer uuid, p_date date, p_start time, p_end time, p_not uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('wh_book:' || p_trainer || ':' || p_date, 0));
  return exists (select 1 from wh_sessions s where s.trainer_id = p_trainer and s.date = p_date and s.id <> p_not
                   and s.status in ('Scheduled','Completed') and s.start_time < p_end and p_start < s.end_time)
      or exists (select 1 from wh_trials t where t.trainer_id = p_trainer and t.date = p_date and t.id <> p_not
                   and t.status in ('Booked','Done') and t.start_time < p_end and p_start < t.end_time);
end $$;
revoke execute on function public.wh_trainer_taken(uuid, date, time, time, uuid) from public, anon, authenticated;

create or replace function public.wh_sessions_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare e wh_enrolments;
begin
  if tg_op = 'UPDATE' and not wh_is_ops() then
    new.enrolment_id := old.enrolment_id; new.student_id := old.student_id; new.trainer_id := old.trainer_id;
    new.date := old.date; new.start_time := old.start_time; new.end_time := old.end_time;
  end if;
  select * into e from wh_enrolments where id = new.enrolment_id;
  new.student_id := e.student_id;
  if new.trainer_id is null then new.trainer_id := e.trainer_id; end if;
  if new.feedback is distinct from coalesce(case when tg_op = 'UPDATE' then old.feedback end, '') and new.feedback <> '' then new.feedback_at := now(); end if;
  if new.status in ('Scheduled','Completed') and new.trainer_id is not null
     and wh_trainer_taken(new.trainer_id, new.date, new.start_time, new.end_time, new.id) then
    raise exception 'This trainer already has a session or a trial at that time.';
  end if;
  return new;
end $$;
revoke execute on function public.wh_sessions_before() from public, anon, authenticated;

-- Who may change what. Sales: the request. Operations: the booking. The trainer: the report.
create or replace function public.wh_trials_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l wh_leads; me uuid := (wh_me()).id;
  ops boolean := wh_is_ops(); sales boolean := wh_in_growth(); own boolean;
begin
  if coalesce(current_setting('wh.trial', true), 'off') = 'on' then return new; end if;   -- the system's own step
  if tg_op = 'INSERT' then
    select * into l from wh_leads where id = new.lead_id;
    new.child_name := coalesce(nullif(btrim(new.child_name), ''), btrim(l.student_name), '');
    if btrim(new.child_name) = '' then raise exception 'Add the child''s name first.'; end if;
    new.grade := l.grade; new.parent_name := l.parent_name;
    new.status := 'Requested'; new.requested_by := me; new.created_at := now();
    new.trainer_id := null; new.date := null; new.start_time := null; new.end_time := null; new.location := '';
    new.level := ''; new.report := ''; new.fit_course_id := null; new.report_at := null; new.student_id := null;
    return new;
  end if;

  own := coalesce(old.trainer_id = me, false);
  new.lead_id := old.lead_id; new.created_at := old.created_at;
  if new.requested_by is not null then new.requested_by := old.requested_by; end if;   -- null only when that person or student is removed
  if new.student_id is not null then new.student_id := old.student_id; end if;
  if not ops and not (sales and old.status = 'Requested') then
    new.child_name := old.child_name; new.grade := old.grade; new.parent_name := old.parent_name;
    new.course_id := old.course_id; new.preferred := old.preferred; new.note := old.note;
  end if;
  if not ops then
    new.trainer_id := old.trainer_id; new.date := old.date; new.start_time := old.start_time; new.end_time := old.end_time; new.location := old.location;
  end if;
  if not ops and not own then
    new.level := old.level; new.report := old.report; new.fit_course_id := old.fit_course_id;
  end if;
  if new.status is distinct from old.status and not coalesce(
       ops
       or (sales and new.status = 'Cancelled' and old.status in ('Requested','Booked'))
       or (own and new.status in ('Done','No-show') and old.status in ('Booked','Done','No-show')), false) then
    raise exception 'Operations confirms the trainer and the time of a trial.';
  end if;
  if new.status = 'Booked' and new.trainer_id is null and (old.status <> 'Booked' or old.trainer_id is null) then raise exception 'Choose a trainer first.'; end if;
  if new.status = 'Booked' and new.trainer_id is not null
     and (old.status <> 'Booked' or (new.trainer_id, new.date, new.start_time, new.end_time) is distinct from (old.trainer_id, old.date, old.start_time, old.end_time))
     and wh_trainer_taken(new.trainer_id, new.date, new.start_time, new.end_time, new.id) then
    raise exception 'This trainer already has a session or a trial at that time.';
  end if;
  if new.status = 'Done' and btrim(new.report) = '' then raise exception 'Write how the child did first.'; end if;
  if new.status = 'Done' and (old.status <> 'Done' or new.report is distinct from old.report) then new.report_at := now(); end if;
  return new;
end $$;
revoke execute on function public.wh_trials_before() from public, anon, authenticated;
drop trigger if exists wh_trials_before on public.wh_trials;
create trigger wh_trials_before before insert or update on public.wh_trials for each row execute function wh_trials_before();

-- In-app alerts, never to the person who did it.
create or replace function public.wh_tell(p_who uuid[], p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into wh_notifications (member_id, title, body, link)
  select m.id, p_title, p_body, p_link from wh_members m where m.id = any(p_who) and m.id is distinct from (wh_me()).id
$$;
revoke execute on function public.wh_tell(uuid[], text, text, text) from public, anon, authenticated;

create or replace function public.wh_trials_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t wh_trials := case when tg_op = 'DELETE' then old else new end;
  today date := (now() at time zone 'Asia/Dubai')::date;
  course text := coalesce((select name from wh_courses where id = t.course_id), 'course not chosen');
  fit text := (select name from wh_courses where id = t.fit_course_id);
  ops uuid[] := array(select id from wh_members where access = 'ops');
  sales uuid[] := array[t.requested_by, (select owner_id from wh_leads where id = t.lead_id)];
  slot text := coalesce(to_char(t.date, 'Dy DD Mon') || ' at ' || to_char(t.start_time, 'HH24:MI'), '');
begin
  if tg_op = 'DELETE' then   -- the enquiry was deleted
    if old.status in ('Requested','Booked') then
      perform wh_tell(ops || old.trainer_id, 'Trial cancelled: ' || old.child_name, concat_ws(', ', nullif(slot, ''), 'the enquiry was deleted'), '/sessions');
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if cardinality(ops) = 0 then ops := array(select id from wh_members where access = 'admin'); end if;
    perform wh_tell(ops, 'Trial to book: ' || new.child_name, course || case when jsonb_array_length(new.preferred) > 0 then ', parent gave times' else '' end, '/sessions');
    return new;
  end if;

  if new.status = 'Booked' and (old.status <> 'Booked' or (new.trainer_id, new.date, new.start_time) is distinct from (old.trainer_id, old.date, old.start_time)) and new.trainer_id is not null then
    perform wh_tell(array[new.trainer_id], 'Trial class: ' || new.child_name, concat_ws(', ', slot, course, nullif(new.location, '')), '/sessions');
    perform wh_tell(sales, 'Trial booked: tell ' || coalesce(nullif(new.parent_name, ''), 'the parent'),
                    concat_ws(', ', new.child_name, slot, 'with ' || (select name from wh_members where id = new.trainer_id), nullif(new.location, '')), '/sales');
    if old.status = 'Booked' and old.trainer_id is distinct from new.trainer_id then
      perform wh_tell(array[old.trainer_id], 'Trial moved to another trainer: ' || new.child_name, '', '/sessions');
    end if;
    update wh_leads set status = 'Trial booked', trial_date = new.date, next_follow_up = new.date
      where id = new.lead_id and status in ('New','Contacted','Follow-up','Trial booked','Trial done');
  end if;

  if new.status is distinct from old.status then
    if new.status = 'Done' then
      perform wh_tell(sales, 'Call ' || coalesce(nullif(new.parent_name, ''), 'the parent') || ' by ' || to_char(today + 2, 'Dy DD Mon'),
                      concat_ws(', ', new.child_name || ' finished the trial', nullif(new.level, ''), 'best course: ' || fit), '/sales');
      update wh_leads set status = 'Trial done', trial_date = new.date, next_follow_up = today + 2
        where id = new.lead_id and status in ('New','Contacted','Follow-up','Trial booked');
    elsif new.status = 'No-show' then
      perform wh_tell(sales, new.child_name || ' did not come to the trial', 'Call ' || coalesce(nullif(new.parent_name, ''), 'the parent') || ' and ask for a new time', '/sales');
      update wh_leads set status = 'Follow-up', next_follow_up = today where id = new.lead_id and status in ('New','Contacted','Follow-up','Trial booked','Trial done');
    elsif new.status = 'Cancelled' then
      perform wh_tell(ops || old.trainer_id, 'Trial cancelled: ' || new.child_name, slot, '/sessions');
      perform wh_tell(sales, 'Trial cancelled: ' || new.child_name, concat_ws(', ', nullif(slot, ''), 'call the parent for a new time'), '/sales');
      update wh_leads set status = 'Follow-up', trial_date = null, next_follow_up = today where id = new.lead_id and status = 'Trial booked';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.wh_trials_after() from public, anon, authenticated;
drop trigger if exists wh_trials_after on public.wh_trials;
create trigger wh_trials_after after insert or update or delete on public.wh_trials for each row execute function wh_trials_after();

-- Paid: the child becomes a student on the course the trainer suggested. Nobody retypes anything.
create or replace function public.wh_leads_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare t wh_trials; sid uuid; cid uuid; nm text; tel text; fresh boolean := false;
begin
  if new.status not in ('Paid','Active') or old.status in ('Paid','Active') then return new; end if;
  select * into t from wh_trials where lead_id = new.id and status <> 'Cancelled' order by created_at desc limit 1;
  if t.id is null or t.student_id is not null then return new; end if;
  nm := coalesce(nullif(btrim(new.student_name), ''), t.child_name);
  tel := right(regexp_replace(new.phone, '\D', '', 'g'), 9);
  -- Already a student (a brother's or sister's old enquiry, or added by hand)? Same name and same parent phone.
  if length(tel) = 9 then
    select id into sid from wh_students where lower(btrim(name)) = lower(nm) and right(regexp_replace(guardian_phone, '\D', '', 'g'), 9) = tel order by created_at limit 1;
  end if;
  if sid is null then
    insert into wh_students (name, grade, guardian_name, guardian_phone, notes)
      values (nm, coalesce(nullif(new.grade, ''), t.grade), new.parent_name, new.phone, case when t.report <> '' then 'Trial: ' || t.report else '' end)
      returning id into sid;
    fresh := true;
  end if;
  cid := coalesce(t.fit_course_id, t.course_id);
  if cid is not null and not exists (select 1 from wh_enrolments where student_id = sid and course_id = cid and status in ('Active','Paused')) then
    insert into wh_enrolments (student_id, course_id, trainer_id, sessions_planned, start_date)
      select sid, c.id, t.trainer_id, greatest(1, least(500, coalesce(c.sessions_planned, 12))), (now() at time zone 'Asia/Dubai')::date from wh_courses c where c.id = cid;
  end if;
  perform set_config('wh.trial', 'on', true);
  update wh_trials set student_id = sid where id = t.id;
  perform set_config('wh.trial', 'off', true);
  perform wh_tell(array(select id from wh_members where access = 'ops'), case when fresh then 'New student: ' else 'Paid again: ' end || nm,
    concat_ws(', ', coalesce((select name from wh_courses where id = cid), 'choose a course'), 'check the trainer and book the classes'), '/students/' || sid);
  return new;
end $$;
revoke execute on function public.wh_leads_paid() from public, anon, authenticated;
drop trigger if exists wh_leads_paid on public.wh_leads;
create trigger wh_leads_paid after update of status on public.wh_leads for each row execute function wh_leads_paid();

-- The student's Drive folder goes in an operations person's Drive, never in the Drive of the salesperson who marked it Paid.
create or replace function public.wh_students_google() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform wh_call_google(jsonb_build_object('job', 'student_folder', 'student_id', new.id, 'member_id', case when wh_is_ops() then (wh_me()).id end));
  return new;
end $$;
revoke execute on function public.wh_students_google() from public, anon, authenticated;

-- Missing report alerts also cover trials (same rules, same people).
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
               and date + end_time + interval '1 hour' <= local_now order by date, start_time loop
      if wh_auto_run(a, jsonb_build_object('kind', 'trial', 'id', t.id, 'title', t.child_name || ' (trial)', 'student', t.child_name || ' (trial)',
                       'trainer_id', t.trainer_id, 'trainer', coalesce((select name from wh_members where id = t.trainer_id), ''),
                       'date', to_char(t.date, 'Dy Mon DD'), 'time', to_char(t.start_time, 'HH24:MI'), 'link', '/sessions',
                       'detail', to_char(t.date, 'Dy Mon DD') || ', ' || to_char(t.start_time, 'HH24:MI'),
                       'default_message', 'No report yet: {student}, {date} at {time}, with {trainer}'),
                     'feedback:' || t.id || ':' || local_now::date) then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.wh_auto_feedback_tick() from public, anon, authenticated;

alter table public.wh_trials enable row level security;
revoke all on public.wh_trials from anon;
grant select, insert, update, delete on public.wh_trials to authenticated;
drop policy if exists wh_trials_read on public.wh_trials;
create policy wh_trials_read on public.wh_trials for select to authenticated
  using (wh_is_ops() or wh_in_growth() or (trainer_id = (wh_me()).id and wh_is_member()));
drop policy if exists wh_trials_add on public.wh_trials;
create policy wh_trials_add on public.wh_trials for insert to authenticated with check (wh_in_growth());
drop policy if exists wh_trials_edit on public.wh_trials;
create policy wh_trials_edit on public.wh_trials for update to authenticated
  using (wh_is_ops() or wh_in_growth() or (trainer_id = (wh_me()).id and wh_is_member())) with check (wh_is_member());
drop policy if exists wh_trials_delete on public.wh_trials;
create policy wh_trials_delete on public.wh_trials for delete to authenticated using ((wh_me()).access = 'admin');

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_trials') then
    alter publication supabase_realtime add table public.wh_trials;
  end if;
end $$;
