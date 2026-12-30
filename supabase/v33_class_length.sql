-- =====================================================================
-- v33: change how long the classes of a student's course are, at the start or midway.
-- The course keeps its hours, so the number of classes changes with the length.
-- Empty course_hours and class_minutes mean "as the course says".
-- =====================================================================
alter table public.wh_enrolments
  add column if not exists course_hours numeric(7,2) check (course_hours > 0 and course_hours <= 2000),
  add column if not exists class_minutes int check (class_minutes between 15 and 480);

-- One step: everything is saved or nothing, and each trainer gets one alert, not one for each class.
-- p_lengths: [{"id": session, "minutes": 60}], p_cancel: classes that are not needed any more.
create or replace function public.wh_set_class_length(p_enrolment uuid, p_minutes int, p_hours numeric, p_planned int, p_lengths jsonb default '[]', p_cancel uuid[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare
  e wh_enrolments; l record; n int; shut int; who uuid; first_day date; first_id uuid;
  child text; size text := case when p_minutes % 60 = 0 then (p_minutes / 60)::text || case when p_minutes = 60 then ' hour' else ' hours' end when p_minutes > 60 then round(p_minutes / 60.0, 2)::real::text || ' hours' else p_minutes || ' minutes' end;
  today date := (now() at time zone 'Asia/Dubai')::date;
begin
  if not coalesce(wh_manages('classes'), false) then raise exception 'Only people who work in Classes can change the class length.'; end if;
  select * into e from wh_enrolments where id = p_enrolment for update;
  if e.id is null then raise exception 'This course was not found.'; end if;
  if exists (select 1 from (select (x->>'id')::uuid id from jsonb_array_elements(coalesce(p_lengths, '[]')) x union select unnest(coalesce(p_cancel, '{}'))) t
             left join wh_sessions s on s.id = t.id and s.enrolment_id = e.id and s.status = 'Scheduled' where s.id is null) then
    raise exception 'The classes changed in the meantime. Close this window and open it again.';
  end if;
  update wh_enrolments set class_minutes = p_minutes, course_hours = p_hours, sessions_planned = p_planned where id = e.id;
  perform set_config('wh.length', 'on', true);
  update wh_sessions set status = 'Cancelled' where id = any(coalesce(p_cancel, '{}'));
  -- Shorter ones first, so that two classes in a row never overlap on the way.
  for l in select s.id, s.start_time, (x->>'minutes')::int minutes from jsonb_array_elements(coalesce(p_lengths, '[]')) x join wh_sessions s on s.id = (x->>'id')::uuid order by 3 loop
    if l.minutes not between 15 and 480 or l.start_time + make_interval(mins => l.minutes) <= l.start_time then raise exception 'A class would end after midnight. Choose a shorter length.'; end if;
    update wh_sessions set end_time = l.start_time + make_interval(mins => l.minutes) where id = l.id;
  end loop;
  perform set_config('wh.length', 'off', true);
  child := coalesce((select name from wh_students where id = e.student_id), 'student');
  for who in select distinct trainer_id from wh_sessions where trainer_id is not null and date >= today and (id = any(coalesce(p_cancel, '{}')) or id in (select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_lengths, '[]')) x)) loop
    select count(*) filter (where status = 'Scheduled'), count(*) filter (where status = 'Cancelled') into n, shut from wh_sessions
      where trainer_id = who and date >= today and (id = any(coalesce(p_cancel, '{}')) or id in (select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_lengths, '[]')) x));
    first_id := null;
    select id, date into first_id, first_day from wh_sessions where trainer_id = who and date >= today and status = 'Scheduled' and id in (select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_lengths, '[]')) x) order by date, start_time limit 1;
    perform wh_tell(array[who], 'Class length changed: ' || child,
      concat_ws(' ', case when n > 0 then 'Classes are ' || size || ' from ' || to_char(first_day, 'Dy DD Mon') || '.' end,
        case when shut > 0 then shut || case when shut = 1 then ' class is' else ' classes are' end || ' cancelled, because the course hours are covered.' end),
      '/sessions' || coalesce('?open=' || first_id, ''));
  end loop;
end $$;
revoke execute on function public.wh_set_class_length(uuid, int, numeric, int, jsonb, uuid[]) from public, anon;
grant execute on function public.wh_set_class_length(uuid, int, numeric, int, jsonb, uuid[]) to authenticated;

create or replace function public.wh_sessions_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Dubai')::date;
  child text := coalesce((select name from wh_students where id = new.student_id), 'student');
  slot text := to_char(new.date, 'Dy DD Mon') || ' at ' || to_char(new.start_time, 'HH24:MI');
  was text := to_char(old.date, 'Dy DD Mon') || ' at ' || to_char(old.start_time, 'HH24:MI');
  link text := '/sessions?open=' || new.id;
begin
  if coalesce(current_setting('wh.length', true), 'off') = 'on' then return new; end if;   -- wh_set_class_length sends one alert for all of them
  if old.status <> 'Scheduled' or greatest(old.date, new.date) < today then return new; end if;   -- history is only being corrected
  if new.status = 'Cancelled' then
    perform wh_tell(array[old.trainer_id], 'Class cancelled: ' || child, was, '/sessions');
  elsif new.status = 'Scheduled' and new.trainer_id is distinct from old.trainer_id then
    perform wh_tell(array[old.trainer_id], 'Class moved to another trainer: ' || child, was, '/sessions');
    perform wh_tell(array[new.trainer_id], 'New class for you: ' || child, concat_ws(', ', slot, nullif(new.location, '')), link);
  elsif new.status = 'Scheduled' and (new.date, new.start_time, new.end_time) is distinct from (old.date, old.start_time, old.end_time) then
    perform wh_tell(array[new.trainer_id], 'Class time changed: ' || child, 'Now ' || slot || ', was ' || was, link);
  elsif new.status = 'Scheduled' and new.location is distinct from old.location and new.location <> '' then
    perform wh_tell(array[new.trainer_id], 'Class place changed: ' || child, slot || ', now at ' || new.location, link);
  end if;
  return new;
end $$;
revoke execute on function public.wh_sessions_changed() from public, anon, authenticated;
