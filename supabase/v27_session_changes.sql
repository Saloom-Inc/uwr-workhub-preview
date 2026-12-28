-- =====================================================================
-- v27: moving, handing over or cancelling a class tells the trainer.
-- In-app alert only, never to the person who made the change.
-- =====================================================================
create or replace function public.wh_sessions_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Dubai')::date;
  child text := coalesce((select name from wh_students where id = new.student_id), 'student');
  slot text := to_char(new.date, 'Dy DD Mon') || ' at ' || to_char(new.start_time, 'HH24:MI');
  was text := to_char(old.date, 'Dy DD Mon') || ' at ' || to_char(old.start_time, 'HH24:MI');
  link text := '/sessions?open=' || new.id;
begin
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
drop trigger if exists wh_sessions_changed on public.wh_sessions;
create trigger wh_sessions_changed after update of trainer_id, date, start_time, end_time, location, status on public.wh_sessions
  for each row execute function public.wh_sessions_changed();
