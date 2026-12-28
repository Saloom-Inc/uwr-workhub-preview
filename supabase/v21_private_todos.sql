-- v4.0: to-dos with subtasks, and who may read a person's to-dos and daily reports:
-- the person, the manager they report to (wh_members.manager_id) and the owner. Nobody reads the owner's.
alter table public.wh_members add column if not exists manager_id uuid references public.wh_members(id) on delete set null;

create or replace function public.wh_sees_day(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_member = me.id or (not m.is_owner and (me.is_owner or m.manager_id = me.id)), false)
  from (select * from wh_me()) me, wh_members m where m.id = p_member
$$;
revoke execute on function public.wh_sees_day(uuid) from public, anon;
grant execute on function public.wh_sees_day(uuid) to authenticated;

create table if not exists public.wh_todos (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.wh_members(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  note text not null default '',
  due date,
  important boolean not null default false,
  repeat text not null default '' check (repeat in ('', 'day', 'weekday', 'week', 'month')),
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists wh_todos_member on public.wh_todos (member_id, due);
alter table public.wh_todos enable row level security;
revoke all on public.wh_todos from anon;
drop policy if exists wh_todos_read on public.wh_todos;
create policy wh_todos_read on public.wh_todos for select to authenticated using (wh_sees_day(member_id));
drop policy if exists wh_todos_own on public.wh_todos;
create policy wh_todos_own on public.wh_todos for all to authenticated
  using (member_id = (wh_me()).id) with check (member_id = (wh_me()).id);

drop policy if exists wh_daily_read on public.wh_daily_reports;
create policy wh_daily_read on public.wh_daily_reports for select to authenticated using (wh_sees_day(member_id));
drop policy if exists wh_daily_update on public.wh_daily_reports;
create policy wh_daily_update on public.wh_daily_reports for update to authenticated
  using (wh_sees_day(member_id)) with check (wh_sees_day(member_id));
drop policy if exists wh_daily_delete on public.wh_daily_reports;
create policy wh_daily_delete on public.wh_daily_reports for delete to authenticated using (member_id = (wh_me()).id);

-- People write their own report; whoever reads it can only add a note and mark it reviewed.
create or replace function public.wh_daily_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null then return new; end if; -- migrations and server jobs
  if tg_op = 'INSERT' then
    new.manager_note := ''; new.reviewer_id := null; new.reviewed_at := null;
    return new;
  end if;
  new.member_id := old.member_id; new.date := old.date;
  if old.member_id = (wh_me()).id then
    new.manager_note := old.manager_note; new.reviewer_id := old.reviewer_id; new.reviewed_at := old.reviewed_at;
  else
    new.items := old.items; new.summary := old.summary; new.blockers := old.blockers; new.hours := old.hours; new.submitted_at := old.submitted_at;
    new.reviewer_id := (wh_me()).id;
  end if;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_todos') then
    alter publication supabase_realtime add table public.wh_todos;
  end if;
end $$;
