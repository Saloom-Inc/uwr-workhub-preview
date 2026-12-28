-- v4.1: to-dos are pages of lines (lines inside lines), and a person can work on several things.

-- 1. To-do lists. lines = [{id, text, level, doneAt, due, repeat, mark}]
create table if not exists public.wh_todo_lists (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.wh_members(id) on delete cascade,
  title text not null default 'To-do' check (length(title) between 1 and 200),
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 3000),
  created_at timestamptz not null default now()
);
create index if not exists wh_todo_lists_member on public.wh_todo_lists (member_id, created_at desc);
alter table public.wh_todo_lists enable row level security;
revoke all on public.wh_todo_lists from anon;
drop policy if exists wh_todo_lists_read on public.wh_todo_lists;
create policy wh_todo_lists_read on public.wh_todo_lists for select to authenticated using (wh_sees_day(member_id));
drop policy if exists wh_todo_lists_own on public.wh_todo_lists;
create policy wh_todo_lists_own on public.wh_todo_lists for all to authenticated
  using (member_id = (wh_me()).id) with check (member_id = (wh_me()).id);
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_todo_lists') then
    alter publication supabase_realtime add table public.wh_todo_lists;
  end if;
end $$;

-- The 8 PM report now looks at the lists.
create or replace function public.wh_auto_daily_reports() returns integer
language plpgsql security definer set search_path = public as $$
declare local_now timestamp := now() at time zone 'Asia/Dubai'; n integer;
begin
  if local_now::time < '20:00' then return 0; end if;
  insert into wh_daily_reports (member_id, date, submitted_at, auto_sent)
  select distinct t.member_id, local_now::date, now(), true
  from wh_todo_lists t join wh_members m on m.id = t.member_id and not m.is_owner,
    lateral jsonb_array_elements(t.lines) l
  where coalesce(l ->> 'text', '') <> ''
    -- times are written as 2026-12-28T16:00:00.000Z; anything else is skipped rather than read
    and (case when l ->> 'doneAt' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?Z$'
                or l ->> 'doneAt' ~ '^\d{4}-(0[13-9]|1[0-2])-30T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?Z$'
                or l ->> 'doneAt' ~ '^\d{4}-(0[13578]|1[02])-31T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?Z$'
              then ((l ->> 'doneAt')::timestamptz at time zone 'Asia/Dubai')::date end) = local_now::date
  on conflict (member_id, date) do update set submitted_at = excluded.submitted_at, auto_sent = true
    where wh_daily_reports.submitted_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.wh_auto_daily_reports() from public, anon, authenticated;

-- 2. More than one domain per person.
alter table public.wh_members add column if not exists also_teams text[] not null default '{}';
alter table public.wh_members drop constraint if exists wh_members_also_teams_check;
alter table public.wh_members add constraint wh_members_also_teams_check
  check (also_teams <@ array['Competitions', 'Operations', 'Technical', 'Sales', 'Marketing']);

create or replace function public.wh_my_teams() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select array_append(m.also_teams, m.team) from wh_members m where m.id = (wh_me()).id), '{}')
$$;
create or replace function public.wh_is_head(p_role text) returns boolean
language sql immutable set search_path = public as $$ select coalesce(p_role, '') ~* '\m(head|manager)\M' $$;

create or replace function public.wh_in_growth() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).access = 'admin' or wh_my_teams() && array['Sales', 'Marketing'], false)
$$;
create or replace function public.wh_in_delivery() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).access in ('ops','admin','trainer') or (wh_me()).is_trainer or (wh_me()).content_lead
    or wh_my_teams() && array['Operations', 'Technical'], false)
$$;
create or replace function public.wh_meeting_visible(p_teams text[], p_attendees uuid[]) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_is_member() and (wh_is_ops() or wh_my_teams() && p_teams or (wh_me()).id = any(p_attendees))
$$;
create or replace function public.wh_action_visible(p_team text, p_owner uuid, p_meeting uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wh_is_member() and (
    wh_in_growth() or p_team = any(wh_my_teams()) or p_owner = (wh_me()).id
    or exists (select 1 from wh_meetings m where m.id = p_meeting and wh_meeting_visible(m.teams, m.attendees)))
$$;
drop policy if exists wh_meetings_insert on public.wh_meetings;
create policy wh_meetings_insert on public.wh_meetings for insert to authenticated
  with check (wh_is_member() and (wh_is_ops() or wh_my_teams() && teams));

-- The Sales and Marketing heads also see the lists of people who help their team, but not another head's.
create or replace function public.wh_sees_day(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_member = me.id or (not m.is_owner and (me.is_owner or m.manager_id = me.id
    or (me.team in ('Sales', 'Marketing') and wh_is_head(me.role) and not wh_is_head(m.role) and me.team = any(m.also_teams)))), false)
  from (select * from wh_me()) me, wh_members m where m.id = p_member
$$;
revoke execute on function public.wh_my_teams(), public.wh_is_head(text) from public, anon;
grant execute on function public.wh_my_teams(), public.wh_is_head(text) to authenticated;
