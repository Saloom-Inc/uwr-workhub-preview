-- =====================================================================
-- v37: Leave. Approved leave in UWR Leave (TimeOff) shows in WorkHub by itself.
-- UWR Leave is in the same database. WorkHub only reads its tables (requests, decisions, staff, settings) and changes nothing there.
-- Kept here: who is away and from when to when. Never the kind of leave or the reason, those stay in UWR Leave.
-- =====================================================================
create table if not exists public.wh_leave (
  id uuid primary key,                          -- the request in UWR Leave
  member_id uuid not null references public.wh_members(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  from_time time not null default '00:00',      -- half a day off: only until, or only from, the middle of the working day
  to_time time not null default '24:00',
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists wh_leave_member on public.wh_leave(member_id, start_date);

-- A trainer reads their own, and who can see all classes reads everybody's. Only wh_sync_leave writes.
alter table public.wh_leave enable row level security;
revoke all on public.wh_leave from anon, authenticated;
grant select on public.wh_leave to authenticated;
drop policy if exists wh_leave_read on public.wh_leave;
create policy wh_leave_read on public.wh_leave for select to authenticated
  using ((select wh_sees('classes')) or member_id = (select (wh_me()).id));

create or replace function public.wh_on_leave(p_trainer uuid, p_date date, p_start time, p_end time) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from wh_leave where member_id = p_trainer and p_date between start_date and end_date and from_time < p_end and p_start < to_time)
$$;
revoke execute on function public.wh_on_leave(uuid, date, time, time) from public, anon, authenticated;

-- The approved leave of trainers, as UWR Leave has it right now. Half a day splits at the middle of the working hours set there.
create or replace function public.wh_leave_now() returns table (id uuid, member_id uuid, start_date date, end_date date, from_time time, to_time time)
language plpgsql stable security definer set search_path = public as $$
declare mid time;
begin
  select (v->>'start')::time + ((v->>'end')::time - (v->>'start')::time) / 2 into mid from settings where k = 'hours';
  mid := coalesce(mid, '13:00');
  return query select r.id, m.id, r.start_d, r.end_d, case when r.extra->>'half' = 'pm' then mid else time '00:00' end, case when r.extra->>'half' = 'am' then mid else time '24:00' end
    from requests r join staff s on s.id = r.staff_id and not coalesce(s.archived, false)
    cross join lateral (select x.id from wh_members x where (x.access = 'trainer' or x.is_trainer) and (x.user_id = s.id or lower(x.email) = lower(s.email))
      order by (x.user_id = s.id) desc nulls last limit 1) m
    where r.cancelled_at is null and r.end_d >= (now() at time zone 'Asia/Dubai')::date - 31 and req_status(r.id) = 'Approved';
end $$;
revoke execute on function public.wh_leave_now() from public, anon, authenticated;

/* Copies it into wh_leave, every minute. A cancelled, reopened or moved leave follows.
   When new or moved leave falls on something already booked, whoever is in charge of Classes gets one alert. Returns the rows changed. */
create or replace function public.wh_sync_leave() returns int
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Dubai')::date; l record; total int := 0; booked int; clubs int; what text;
begin
  -- A WorkHub without UWR Leave next to it has nothing to copy.
  if to_regclass('public.requests') is null or not pg_try_advisory_xact_lock(hashtextextended('wh_sync_leave', 0)) then return 0; end if;
  delete from wh_leave where id not in (select n.id from wh_leave_now() n);
  get diagnostics total = row_count;
  for l in
    insert into wh_leave as w (id, member_id, start_date, end_date, from_time, to_time) select * from wh_leave_now()
    on conflict (id) do update set member_id = excluded.member_id, start_date = excluded.start_date, end_date = excluded.end_date, from_time = excluded.from_time, to_time = excluded.to_time
      where (w.member_id, w.start_date, w.end_date, w.from_time, w.to_time) is distinct from (excluded.member_id, excluded.start_date, excluded.end_date, excluded.from_time, excluded.to_time)
    returning w.*
  loop
    total := total + 1;
    -- A class of a batch is one class, however many students are in it.
    select count(distinct coalesce(batch_id::text || date || start_time, id::text)) into booked from wh_sessions
      where trainer_id = l.member_id and status = 'Scheduled' and date >= today and date between l.start_date and l.end_date and l.from_time < end_time and start_time < l.to_time;
    select booked + count(*) into booked from wh_trials
      where trainer_id = l.member_id and status = 'Booked' and date >= today and date between l.start_date and l.end_date and l.from_time < end_time and start_time < l.to_time;
    select count(distinct g.id) into clubs from wh_school_groups g, generate_series(greatest(l.start_date, today), l.end_date, interval '1 day') d
      where g.kind = 'activity' and g.status = 'Active' and l.member_id = any(g.trainer_ids) and (extract(isodow from d)::int - 1) = any(g.days)
        and d::date >= coalesce(g.start_date, d::date) and d::date <= coalesce(g.end_date, d::date)
        and l.from_time < coalesce(g.end_time, '24:00') and coalesce(g.start_time, '00:00') < l.to_time;
    what := concat_ws(' and ', case when booked > 0 then booked || case when booked = 1 then ' class' else ' classes' end end,
      case when clubs > 0 then clubs || ' after-school ' || case when clubs = 1 then 'group' else 'groups' end end);
    if what <> '' and wh_once(concat_ws(':', 'leave', l.id, l.member_id, l.start_date, l.end_date, l.from_time, l.to_time)) then
      perform wh_tell(wh_in_charge('classes'), (select name from wh_members where id = l.member_id) || ' is on leave with classes booked',
        case when l.start_date = l.end_date then to_char(l.start_date, 'Dy DD Mon') else to_char(l.start_date, 'Dy DD Mon') || ' to ' || to_char(l.end_date, 'Dy DD Mon') end
          || '. Find another trainer or day for ' || what || '.', '/availability?show=' || l.id);
    end if;
  end loop;
  return total;
end $$;
revoke execute on function public.wh_sync_leave() from public, anon, authenticated;

/* Nobody is booked while they are on leave. What was booked before the leave stays until somebody moves it, and can still be edited.
   These run after wh_sessions_before and wh_trials_before (triggers go by name), so the trainer is filled in. */
create or replace function public.wh_sessions_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'Scheduled' or not wh_on_leave(new.trainer_id, new.date, new.start_time, new.end_time) then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'Scheduled' and (new.trainer_id, new.date) is not distinct from (old.trainer_id, old.date)
     and wh_on_leave(old.trainer_id, old.date, old.start_time, old.end_time) then return new; end if;
  -- A student joining a batch gets the classes the batch already has.
  if tg_op = 'INSERT' and new.batch_id is not null and exists (select 1 from wh_sessions where batch_id = new.batch_id and date = new.date and start_time = new.start_time
     and trainer_id = new.trainer_id and status = 'Scheduled') then return new; end if;
  raise exception '% is on leave on %. Choose another trainer or day.', (select name from wh_members where id = new.trainer_id), to_char(new.date, 'FMDD Mon');
end $$;
revoke execute on function public.wh_sessions_leave() from public, anon, authenticated;
drop trigger if exists wh_sessions_leave on public.wh_sessions;
create trigger wh_sessions_leave before insert or update of trainer_id, date, start_time, end_time, status on public.wh_sessions for each row execute function public.wh_sessions_leave();

create or replace function public.wh_trials_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'Booked' or new.trainer_id is null or not wh_on_leave(new.trainer_id, new.date, new.start_time, new.end_time) then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'Booked' and (new.trainer_id, new.date) is not distinct from (old.trainer_id, old.date)
     and wh_on_leave(old.trainer_id, old.date, old.start_time, old.end_time) then return new; end if;
  raise exception '% is on leave on %. Choose another trainer or day.', (select name from wh_members where id = new.trainer_id), to_char(new.date, 'FMDD Mon');
end $$;
revoke execute on function public.wh_trials_leave() from public, anon, authenticated;
drop trigger if exists wh_trials_leave on public.wh_trials;
create trigger wh_trials_leave before insert or update of trainer_id, date, start_time, end_time, status on public.wh_trials for each row execute function public.wh_trials_leave();

/* Book the classes of a batch, for every student in it. Days the trainer is busy or on leave are left out and named.
   Returns {"dates": 8, "classes": 24, "busy": ["2027-01-08"], "leave": [], "full": 1}; full: students whose course is already completely booked. */
create or replace function public.wh_batch_book(p_batch uuid, p_from date, p_weeks int, p_tell text default 'both') returns jsonb
language plpgsql security definer set search_path = public as $$
declare b wh_batches; d date; e wh_enrolments; busy jsonb := '[]'; away jsonb := '[]'; days_booked int := 0; n int := 0; today_n int; first_day date; full_n int;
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
    if wh_on_leave(b.trainer_id, d, b.start_time, b.end_time) then away := away || to_jsonb(d::text); continue; end if;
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
  return jsonb_build_object('dates', days_booked, 'classes', n, 'busy', busy, 'leave', away, 'full', full_n);
end $$;
revoke execute on function public.wh_batch_book(uuid, date, int, text) from public, anon;
grant execute on function public.wh_batch_book(uuid, date, int, text) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_leave') then
    alter publication supabase_realtime add table public.wh_leave;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wh-leave', '* * * * *', 'select public.wh_sync_leave()');
  end if;
end $$;
select public.wh_sync_leave();
