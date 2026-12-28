-- v3.5: alert the trainer and the training head when a class has no feedback (report) an hour after it ended.
-- One alert a day per class, for up to 7 days, until the feedback is saved. In-app only, like the other rules.
alter table public.wh_automations drop constraint if exists wh_automations_trigger_check;
alter table public.wh_automations add constraint wh_automations_trigger_check check (trigger in
  ('issue_created','issue_status','issue_overdue','issue_due_soon','lead_status','lead_stale','session_booked','daily_missing','feedback_missing'));

create or replace function public.wh_auto_feedback_tick() returns integer
language plpgsql security definer set search_path = public as $$
declare
  a wh_automations; s wh_sessions;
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
  end loop;
  return n;
end $$;
revoke execute on function public.wh_auto_feedback_tick() from public, anon, authenticated;

create or replace function public.wh_auto_run_now() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not wh_is_ops() then raise exception 'Only managers can run automations'; end if;
  return wh_auto_tick() + wh_auto_feedback_tick();
end $$;

-- The second rule goes to all managers here; pick the training head on the Automations page.
insert into public.wh_automations (preset, name, trigger, config, action, params, enabled) values
  ('feedback_trainer', 'Class report missing: alert the trainer', 'feedback_missing', '{}', 'notify', '{"who":["trainer"],"message":"Fill in the class report for {student}, {date} at {time}"}', true),
  ('feedback_head', 'Class report missing: alert the training head', 'feedback_missing', '{}', 'notify', '{"who":["managers"],"message":"{trainer} has not filled in the report for {student}, {date} at {time}"}', true)
on conflict do nothing;

select cron.unschedule(jobid) from cron.job where jobname = 'wh-automations';
select cron.schedule('wh-automations', '*/15 * * * *', $$select public.wh_auto_tick(), public.wh_auto_feedback_tick()$$);
