-- v4.0: the end-of-day report sends itself. From 8 PM Dubai time, anyone who finished a to-do that day
-- and has not sent a report gets one sent for them. They can still add to it afterwards. The owner reports to nobody.
alter table public.wh_daily_reports add column if not exists auto_sent boolean not null default false;

create or replace function public.wh_auto_daily_reports() returns integer
language plpgsql security definer set search_path = public as $$
declare local_now timestamp := now() at time zone 'Asia/Dubai'; n integer;
begin
  if local_now::time < '20:00' then return 0; end if;
  insert into wh_daily_reports (member_id, date, submitted_at, auto_sent)
  select distinct t.member_id, local_now::date, now(), true
  from wh_todos t join wh_members m on m.id = t.member_id and not m.is_owner
  where t.done_at is not null and (t.done_at at time zone 'Asia/Dubai')::date = local_now::date
  on conflict (member_id, date) do update set submitted_at = excluded.submitted_at, auto_sent = true
    where wh_daily_reports.submitted_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.wh_auto_daily_reports() from public, anon, authenticated;

create or replace function public.wh_daily_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null then return new; end if; -- migrations and server jobs
  if tg_op = 'INSERT' then
    new.manager_note := ''; new.reviewer_id := null; new.reviewed_at := null; new.auto_sent := false;
    return new;
  end if;
  new.member_id := old.member_id; new.date := old.date;
  if old.member_id = (wh_me()).id then
    new.manager_note := old.manager_note; new.reviewer_id := old.reviewer_id; new.reviewed_at := old.reviewed_at;
    if new.submitted_at is distinct from old.submitted_at then new.auto_sent := false; else new.auto_sent := old.auto_sent; end if;
  else
    new.items := old.items; new.summary := old.summary; new.blockers := old.blockers; new.hours := old.hours;
    new.submitted_at := old.submitted_at; new.auto_sent := old.auto_sent;
    new.reviewer_id := (wh_me()).id;
  end if;
  return new;
end $$;

-- Send the reports first, so the 8 PM reminder only reaches people who really have nothing in.
select cron.unschedule(jobid) from cron.job where jobname = 'wh-automations';
select cron.schedule('wh-automations', '*/15 * * * *', $$select public.wh_auto_daily_reports(), public.wh_auto_tick(), public.wh_auto_feedback_tick()$$);
