-- =====================================================================
-- v36: Batches. A group of students who take the same course together, with one trainer, at the same time.
-- Every student keeps their own class rows, so reports, hours and parents' reports stay per child.
-- What ties them together is batch_id: a trainer may have many rows at one time when they are the same batch.
-- =====================================================================
create table if not exists public.wh_batches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> '' and length(name) <= 120),
  course_id uuid not null references public.wh_courses(id) on delete cascade,
  trainer_id uuid references public.wh_members(id) on delete set null,
  days int[] not null default '{}' check (days <@ array[0,1,2,3,4,5,6]),
  start_time time not null,
  end_time time not null,
  location text not null default '' check (length(location) <= 500),
  status text not null default 'Active' check (status in ('Active', 'Finished')),
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
alter table public.wh_enrolments add column if not exists batch_id uuid references public.wh_batches(id) on delete set null;
alter table public.wh_sessions add column if not exists batch_id uuid references public.wh_batches(id);
create index if not exists wh_enrolments_batch on public.wh_enrolments(batch_id) where batch_id is not null;
create index if not exists wh_sessions_batch on public.wh_sessions(batch_id, date) where batch_id is not null;

-- Same rules as classes: who may read classes reads batches, the trainer reads their own, and who works in Classes changes them.
alter table public.wh_batches enable row level security;
revoke all on public.wh_batches from anon;
grant select, insert, update, delete on public.wh_batches to authenticated;
drop policy if exists wh_batches_read on public.wh_batches;
create policy wh_batches_read on public.wh_batches for select to authenticated
  using ((select wh_sees('classes') or wh_sees('yearlong')) or trainer_id = (select (wh_me()).id)
    or exists (select 1 from public.wh_sessions s where s.batch_id = wh_batches.id and s.trainer_id = (select (wh_me()).id)));
drop policy if exists wh_batches_add on public.wh_batches;
create policy wh_batches_add on public.wh_batches for insert to authenticated with check ((select wh_manages('classes')));
drop policy if exists wh_batches_edit on public.wh_batches;
create policy wh_batches_edit on public.wh_batches for update to authenticated using ((select wh_manages('classes'))) with check ((select wh_manages('classes')));
drop policy if exists wh_batches_delete on public.wh_batches;
create policy wh_batches_delete on public.wh_batches for delete to authenticated using ((select wh_leads_area('classes')));

-- Is the trainer busy? The rows of the same batch on that day don't count.
drop function if exists public.wh_trainer_taken(uuid, date, time, time, uuid);
create or replace function public.wh_trainer_taken(p_trainer uuid, p_date date, p_start time, p_end time, p_not uuid, p_batch uuid default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('wh_book:' || p_trainer || ':' || p_date, 0));
  return exists (select 1 from wh_sessions s where s.trainer_id = p_trainer and s.date = p_date and s.id <> p_not
                   and (p_batch is null or s.batch_id is distinct from p_batch)
                   and s.status in ('Scheduled','Completed') and s.start_time < p_end and p_start < s.end_time)
      or exists (select 1 from wh_trials t where t.trainer_id = p_trainer and t.date = p_date and t.id <> p_not
                   and t.status in ('Booked','Done') and t.start_time < p_end and p_start < t.end_time);
end $$;
revoke execute on function public.wh_trainer_taken(uuid, date, time, time, uuid, uuid) from public, anon, authenticated;

create or replace function public.wh_sessions_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare e wh_enrolments;
begin
  if tg_op = 'UPDATE' and not wh_manages('classes') then
    new.enrolment_id := old.enrolment_id; new.student_id := old.student_id; new.trainer_id := old.trainer_id;
    new.date := old.date; new.start_time := old.start_time; new.end_time := old.end_time; new.batch_id := old.batch_id;
  end if;
  -- One student moved on their own is no longer in the class of the batch.
  if tg_op = 'UPDATE' and old.batch_id is not null and new.batch_id = old.batch_id and coalesce(current_setting('wh.batch', true), 'off') <> 'on'
     and (new.date, new.start_time, new.trainer_id) is distinct from (old.date, old.start_time, old.trainer_id) then new.batch_id := null; end if;
  select * into e from wh_enrolments where id = new.enrolment_id;
  new.student_id := e.student_id;
  if new.trainer_id is null then new.trainer_id := e.trainer_id; end if;
  if new.feedback is distinct from coalesce(case when tg_op = 'UPDATE' then old.feedback end, '') and new.feedback <> '' then new.feedback_at := now(); end if;
  if new.status in ('Scheduled','Completed') and new.trainer_id is not null
     and wh_trainer_taken(new.trainer_id, new.date, new.start_time, new.end_time, new.id, new.batch_id) then
    raise exception 'This trainer already has a session or a trial at that time.';
  end if;
  return new;
end $$;
revoke execute on function public.wh_sessions_before() from public, anon, authenticated;

-- Classes of the batch that are still to come.
create or replace function public.wh_batch_ahead(p_batch uuid) returns setof public.wh_sessions
language sql stable security definer set search_path = public as $$
  select * from wh_sessions where batch_id = p_batch and status = 'Scheduled' and date + start_time > now() at time zone 'Asia/Dubai'
$$;
revoke execute on function public.wh_batch_ahead(uuid) from public, anon, authenticated;

/* Put students in a batch. A student who already takes the course keeps that enrolment, and classes they already have at the
   batch's time join it. Then everybody gets the classes the batch has booked, as far as their course goes.
   p_plan: {"planned": 12, "minutes": 90, "hours": 18} for students who are new to the course. Returns the classes booked. */
create or replace function public.wh_batch_add(p_batch uuid, p_students uuid[], p_plan jsonb default '{}', p_tell boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare b wh_batches; child uuid; e wh_enrolments; other text; booked int := 0; n int; room int; c record; names text;
begin
  if not coalesce(wh_manages('classes'), false) then raise exception 'Only people who work in Classes can change a batch.'; end if;
  select * into b from wh_batches where id = p_batch for update;
  if b.id is null then raise exception 'This batch was not found.'; end if;
  if b.status <> 'Active' then raise exception 'This batch is finished. Make it active first.'; end if;
  if b.trainer_id is null then raise exception 'Choose a trainer for this batch first.'; end if;
  perform set_config('wh.length', 'on', true); perform set_config('wh.auto', 'on', true); perform set_config('wh.batch', 'on', true);
  foreach child in array p_students loop
    e := null;
    select * into e from wh_enrolments where student_id = child and course_id = b.course_id and status in ('Active', 'Paused') order by (batch_id = p_batch) desc nulls last, (status = 'Active') desc, created_at desc limit 1 for update;
    if e.batch_id = p_batch then continue; end if;
    select x.name into other from wh_batches x where x.id = e.batch_id and x.status = 'Active';
    if found then raise exception '% is already in the batch %. Remove them there first.', (select name from wh_students where id = child), other; end if;
    if e.id is null then
      insert into wh_enrolments (student_id, course_id, trainer_id, sessions_planned, class_minutes, course_hours, start_date, status, batch_id)
        values (child, b.course_id, b.trainer_id, coalesce((p_plan->>'planned')::int, (select nullif(sessions_planned, 0) from wh_courses where id = b.course_id), 12),
          (p_plan->>'minutes')::int, (p_plan->>'hours')::numeric, (now() at time zone 'Asia/Dubai')::date, 'Active', p_batch);
    else
      update wh_enrolments set batch_id = p_batch, trainer_id = b.trainer_id, status = 'Active' where id = e.id;
      update wh_sessions set batch_id = p_batch where enrolment_id = e.id and batch_id is null and status = 'Scheduled' and date + start_time > now() at time zone 'Asia/Dubai'
        and trainer_id = b.trainer_id and start_time = b.start_time and (extract(isodow from date)::int - 1) = any(b.days);
    end if;
  end loop;
  -- Everybody in the batch gets the same classes. This also fills the gap when a student with booked classes joined last.
  for e in select * from wh_enrolments where batch_id = p_batch and status = 'Active' order by created_at, id loop
    room := e.sessions_planned - (select count(*) from wh_sessions where enrolment_id = e.id and status in ('Scheduled', 'Completed'));
    for c in select date, start_time, max(end_time) end_time, (array_agg(trainer_id))[1] trainer_id, (array_agg(location))[1] location from wh_batch_ahead(p_batch) group by 1, 2 order by 1, 2 loop
      exit when room <= 0;
      if exists (select 1 from wh_sessions s where s.enrolment_id = e.id and s.date = c.date and s.status in ('Scheduled', 'Completed')) then continue; end if;
      insert into wh_sessions (enrolment_id, student_id, trainer_id, date, start_time, end_time, location, status, batch_id, booking_notify)
        values (e.id, e.student_id, c.trainer_id, c.date, c.start_time, c.end_time, c.location, 'Scheduled', p_batch, case when p_tell then 'parent' else 'none' end);
      booked := booked + 1; room := room - 1;
    end loop;
  end loop;
  perform set_config('wh.length', 'off', true); perform set_config('wh.auto', 'off', true); perform set_config('wh.batch', 'off', true);
  select string_agg(name, ', ' order by name), count(*) into names, n from wh_students where id = any(p_students);
  perform wh_tell(array[b.trainer_id], case when n = 1 then 'New student in ' else 'New students in ' end || b.name, left(names, 200), '/sessions?batch=' || b.id);
  return booked;
end $$;
revoke execute on function public.wh_batch_add(uuid, uuid[], jsonb, boolean) from public, anon;
grant execute on function public.wh_batch_add(uuid, uuid[], jsonb, boolean) to authenticated;

/* Take one student out: the classes still to come are cancelled, everything that happened stays. */
create or replace function public.wh_batch_remove(p_batch uuid, p_enrolment uuid) returns int
language plpgsql security definer set search_path = public as $$
declare b wh_batches; child text; n int;
begin
  if not coalesce(wh_manages('classes'), false) then raise exception 'Only people who work in Classes can change a batch.'; end if;
  select * into b from wh_batches where id = p_batch;
  select s.name into child from wh_enrolments e join wh_students s on s.id = e.student_id where e.id = p_enrolment and e.batch_id = p_batch;
  if child is null then raise exception 'This student is not in the batch any more.'; end if;
  perform set_config('wh.length', 'on', true);
  update wh_sessions set status = 'Cancelled' where id in (select id from wh_batch_ahead(p_batch) where enrolment_id = p_enrolment);
  get diagnostics n = row_count;
  perform set_config('wh.length', 'off', true);
  update wh_enrolments set batch_id = null where id = p_enrolment;
  perform wh_tell(array[b.trainer_id], child || ' left ' || b.name, case when n > 0 then n || case when n = 1 then ' class' else ' classes' end || ' cancelled for this student only' else '' end, '/sessions?batch=' || b.id);
  return n;
end $$;
revoke execute on function public.wh_batch_remove(uuid, uuid) from public, anon;
grant execute on function public.wh_batch_remove(uuid, uuid) to authenticated;

/* Book the classes of a batch, for every student in it. Days the trainer is busy are left out and named.
   Returns {"dates": 8, "classes": 24, "busy": ["2027-01-08"], "full": 1}; full: students whose course is already completely booked. */
create or replace function public.wh_batch_book(p_batch uuid, p_from date, p_weeks int, p_tell text default 'both') returns jsonb
language plpgsql security definer set search_path = public as $$
declare b wh_batches; d date; e wh_enrolments; busy jsonb := '[]'; days_booked int := 0; n int := 0; today_n int; first_day date; full_n int;
begin
  if not coalesce(wh_manages('classes'), false) then raise exception 'Only people who work in Classes can book classes.'; end if;
  if p_weeks not between 1 and 52 then raise exception 'Choose 1 to 52 weeks.'; end if;
  if p_from < (now() at time zone 'Asia/Dubai')::date then raise exception 'Choose today or a later day.'; end if;
  if p_tell not in ('both', 'trainer', 'parent', 'none') then raise exception 'Unknown alert choice.'; end if;
  select * into b from wh_batches where id = p_batch for update;
  if b.id is null then raise exception 'This batch was not found.'; end if;
  if b.status <> 'Active' then raise exception 'This batch is finished. Make it active first.'; end if;
  if b.trainer_id is null then raise exception 'Choose a trainer for this batch first.'; end if;
  if b.days = '{}' then raise exception 'Choose the days of this batch first.'; end if;
  select count(*) into full_n from wh_enrolments x where x.batch_id = p_batch and x.status = 'Active'
    and x.sessions_planned <= (select count(*) from wh_sessions where enrolment_id = x.id and status in ('Scheduled', 'Completed'));
  perform set_config('wh.auto', 'on', true);
  for d in select g::date from generate_series(p_from, p_from + p_weeks * 7 - 1, interval '1 day') g where (extract(isodow from g)::int - 1) = any(b.days) loop
    if wh_trainer_taken(b.trainer_id, d, b.start_time, b.end_time, b.id, b.id) then busy := busy || to_jsonb(d::text); continue; end if;
    today_n := 0;
    for e in select * from wh_enrolments x where x.batch_id = p_batch and x.status = 'Active'
        and x.sessions_planned > (select count(*) from wh_sessions where enrolment_id = x.id and status in ('Scheduled', 'Completed'))
        and not exists (select 1 from wh_sessions where enrolment_id = x.id and date = d and status in ('Scheduled', 'Completed')) order by x.created_at, x.id loop
      insert into wh_sessions (enrolment_id, student_id, trainer_id, date, start_time, end_time, location, status, batch_id, booking_notify)
        values (e.id, e.student_id, b.trainer_id, d, b.start_time, b.end_time, b.location, 'Scheduled', p_batch, case when p_tell in ('both', 'parent') then 'parent' else 'none' end);
      today_n := today_n + 1;
    end loop;
    if today_n > 0 then n := n + today_n; days_booked := days_booked + 1; first_day := coalesce(first_day, d); end if;
  end loop;
  perform set_config('wh.auto', 'off', true);
  if n > 0 and p_tell in ('both', 'trainer') then
    perform wh_tell(array[b.trainer_id], 'Classes booked for ' || b.name, days_booked || case when days_booked = 1 then ' class, ' else ' classes, first ' end || to_char(first_day, 'Dy DD Mon') || ' at ' || to_char(b.start_time, 'HH24:MI'), '/sessions?batch=' || b.id);
  end if;
  return jsonb_build_object('dates', days_booked, 'classes', n, 'busy', busy, 'full', full_n);
end $$;
revoke execute on function public.wh_batch_book(uuid, date, int, text) from public, anon;
grant execute on function public.wh_batch_book(uuid, date, int, text) to authenticated;

/* Move or cancel one class of the batch for everybody. p_new: {"date","start","end","trainer","location"}, or null to cancel. */
create or replace function public.wh_batch_class(p_batch uuid, p_date date, p_start time, p_new jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare b wh_batches; ids uuid[]; old_trainer uuid; who uuid; n int; was text := to_char(p_date, 'Dy DD Mon') || ' at ' || to_char(p_start, 'HH24:MI'); slot text;
begin
  if not coalesce(wh_manages('classes'), false) then raise exception 'Only people who work in Classes can change a class.'; end if;
  select * into b from wh_batches where id = p_batch;
  select array_agg(id), (array_agg(trainer_id))[1] into ids, old_trainer from wh_sessions where batch_id = p_batch and date = p_date and start_time = p_start and status = 'Scheduled';
  if ids is null then raise exception 'The class changed in the meantime. Close this window and open it again.'; end if;
  perform set_config('wh.length', 'on', true); perform set_config('wh.batch', 'on', true);
  if p_new is null then update wh_sessions set status = 'Cancelled' where id = any(ids);
  else
    update wh_sessions set date = (p_new->>'date')::date, start_time = (p_new->>'start')::time, end_time = (p_new->>'end')::time, trainer_id = (p_new->>'trainer')::uuid, location = coalesce(p_new->>'location', '') where id = any(ids);
  end if;
  get diagnostics n = row_count;
  perform set_config('wh.length', 'off', true); perform set_config('wh.batch', 'off', true);
  if p_date < (now() at time zone 'Asia/Dubai')::date then return n; end if;
  if p_new is null then perform wh_tell(array[old_trainer], 'Class cancelled: ' || b.name, was, '/sessions?batch=' || b.id); return n; end if;
  who := (p_new->>'trainer')::uuid;
  slot := concat_ws(', ', to_char((p_new->>'date')::date, 'Dy DD Mon') || ' at ' || left(p_new->>'start', 5), nullif(p_new->>'location', ''));
  if who is distinct from old_trainer then
    perform wh_tell(array[old_trainer], 'Class moved to another trainer: ' || b.name, was, '/sessions?date=' || p_date);
    perform wh_tell(array[who], 'New class for you: ' || b.name, slot, '/sessions?batch=' || b.id);
  else perform wh_tell(array[who], 'Class changed: ' || b.name, 'Now ' || slot || ', was ' || was, '/sessions?batch=' || b.id);
  end if;
  return n;
end $$;
revoke execute on function public.wh_batch_class(uuid, date, time, jsonb) from public, anon;
grant execute on function public.wh_batch_class(uuid, date, time, jsonb) to authenticated;

/* Change the batch. The classes still to come at the old time follow with the new time, trainer and place; the days count for classes booked from now on. */
create or replace function public.wh_batch_save(p_batch uuid, p_new jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare o wh_batches; b wh_batches; ids uuid[]; n int := 0;
begin
  if not coalesce(wh_manages('classes'), false) then raise exception 'Only people who work in Classes can change a batch.'; end if;
  select * into o from wh_batches where id = p_batch for update;
  if o.id is null then raise exception 'This batch was not found.'; end if;
  select array_agg(id) into ids from wh_batch_ahead(p_batch) where start_time = o.start_time;
  update wh_batches set name = p_new->>'name', trainer_id = (p_new->>'trainer')::uuid, days = array(select jsonb_array_elements_text(p_new->'days')::int), start_time = (p_new->>'start')::time, end_time = (p_new->>'end')::time,
    location = coalesce(p_new->>'location', ''), status = coalesce(p_new->>'status', status), note = coalesce(p_new->>'note', '') where id = p_batch returning * into b;
  if b.status = 'Finished' and exists (select 1 from wh_batch_ahead(p_batch)) then raise exception 'This batch still has classes booked. Cancel them first.'; end if;
  if b.trainer_id is distinct from o.trainer_id then update wh_enrolments set trainer_id = b.trainer_id where batch_id = p_batch and status in ('Active', 'Paused'); end if;
  if ids is not null and (b.start_time, b.end_time, b.trainer_id, b.location) is distinct from (o.start_time, o.end_time, o.trainer_id, o.location) then
    perform set_config('wh.length', 'on', true); perform set_config('wh.batch', 'on', true);
    update wh_sessions set start_time = b.start_time, end_time = b.end_time, trainer_id = b.trainer_id, location = b.location where id = any(ids);
    get diagnostics n = row_count;
    perform set_config('wh.length', 'off', true); perform set_config('wh.batch', 'off', true);
    if b.trainer_id is distinct from o.trainer_id then
      perform wh_tell(array[o.trainer_id], b.name || ' has another trainer now', '', '/sessions');
      perform wh_tell(array[b.trainer_id], 'New batch for you: ' || b.name, to_char(b.start_time, 'HH24:MI') || ' to ' || to_char(b.end_time, 'HH24:MI'), '/sessions?batch=' || b.id);
    else perform wh_tell(array[b.trainer_id], 'Batch changed: ' || b.name, concat_ws(', ', 'Classes are now ' || to_char(b.start_time, 'HH24:MI') || ' to ' || to_char(b.end_time, 'HH24:MI'), nullif(b.location, '')), '/sessions?batch=' || b.id);
    end if;
  end if;
  return n;
end $$;
revoke execute on function public.wh_batch_save(uuid, jsonb) from public, anon;
grant execute on function public.wh_batch_save(uuid, jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_batches') then
    alter publication supabase_realtime add table public.wh_batches;
  end if;
end $$;
