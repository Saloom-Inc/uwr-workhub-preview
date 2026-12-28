-- =====================================================================
-- v26: to-dos given to someone by Mukhtar (to anyone) or the training head (to trainers).
--   They live beside the person's own list, so nobody edits anybody else's page.
--   The person ticks them off; both sides get an in-app alert; finished ones go in the day's report.
-- =====================================================================
create table if not exists public.wh_asks (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.wh_members(id) on delete cascade,
  from_id uuid references public.wh_members(id) on delete set null,
  title text not null check (btrim(title) <> '' and length(title) <= 300),
  note text not null default '' check (length(note) <= 2000),
  due date,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists wh_asks_member on public.wh_asks(member_id, done_at);
create index if not exists wh_asks_from on public.wh_asks(from_id, created_at);

-- Admins give to-dos to anyone but the owner. The training head gives them to trainers. Nobody else.
create or replace function public.wh_can_ask(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select m.id <> me.id and not m.is_owner
      and (me.access = 'admin' or (me.access = 'ops' and wh_is_head(me.role) and (m.access = 'trainer' or m.is_trainer)))
    from (select * from wh_me()) me, wh_members m where m.id = p_member), false)
$$;
revoke execute on function public.wh_can_ask(uuid) from public, anon;
grant execute on function public.wh_can_ask(uuid) to authenticated;

create or replace function public.wh_asks_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := (wh_me()).id;
begin
  if tg_op = 'INSERT' then
    new.from_id := me; new.done_at := null; new.created_at := now();
    return new;
  end if;
  new.member_id := old.member_id; new.created_at := old.created_at;
  if new.from_id is not null then new.from_id := old.from_id; end if;   -- null only when that person is removed
  if old.from_id is distinct from me then new.title := old.title; new.note := old.note; new.due := old.due; end if;
  if old.member_id is distinct from me then new.done_at := old.done_at;
  elsif new.done_at is not null and old.done_at is null then new.done_at := now(); end if;
  return new;
end $$;
revoke execute on function public.wh_asks_before() from public, anon, authenticated;
drop trigger if exists wh_asks_before on public.wh_asks;
create trigger wh_asks_before before insert or update on public.wh_asks for each row execute function wh_asks_before();

create or replace function public.wh_asks_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce((wh_me()).name, 'WorkHub');
begin
  if tg_op = 'DELETE' then
    if old.done_at is null then perform wh_tell(array[old.member_id], 'No longer needed: ' || old.title, who || ' took this to-do back', '/daily'); end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    perform wh_tell(array[new.member_id], 'New to-do from ' || who || ': ' || new.title, concat_ws(', ', 'due ' || to_char(new.due, 'Dy DD Mon'), nullif(new.note, '')), '/daily');
  elsif new.done_at is not null and old.done_at is null then
    perform wh_tell(array[new.from_id], who || ' finished: ' || new.title, '', '/daily');
  elsif new.done_at is null and old.done_at is null and (new.title, new.note, new.due) is distinct from (old.title, old.note, old.due) then
    perform wh_tell(array[new.member_id], who || ' changed a to-do: ' || new.title, concat_ws(', ', 'due ' || to_char(new.due, 'Dy DD Mon'), nullif(new.note, '')), '/daily');
  end if;
  return new;
end $$;
revoke execute on function public.wh_asks_after() from public, anon, authenticated;
drop trigger if exists wh_asks_after on public.wh_asks;
create trigger wh_asks_after after insert or update or delete on public.wh_asks for each row execute function wh_asks_after();

alter table public.wh_asks enable row level security;
revoke all on public.wh_asks from anon;
grant select, insert, update, delete on public.wh_asks to authenticated;
-- Read: whoever may read that person's day, and whoever gave it.
drop policy if exists wh_asks_read on public.wh_asks;
create policy wh_asks_read on public.wh_asks for select to authenticated using (from_id = (wh_me()).id or wh_sees_day(member_id));
drop policy if exists wh_asks_add on public.wh_asks;
create policy wh_asks_add on public.wh_asks for insert to authenticated with check (wh_can_ask(member_id));
drop policy if exists wh_asks_edit on public.wh_asks;
create policy wh_asks_edit on public.wh_asks for update to authenticated
  using (member_id = (wh_me()).id or from_id = (wh_me()).id) with check (member_id = (wh_me()).id or from_id = (wh_me()).id);
drop policy if exists wh_asks_delete on public.wh_asks;
create policy wh_asks_delete on public.wh_asks for delete to authenticated using (from_id = (wh_me()).id or (wh_me()).is_owner);

-- The end-of-day report also sends itself when the only thing finished was a to-do someone gave.
create or replace function public.wh_auto_ask_reports() returns integer
language plpgsql security definer set search_path = public as $$
declare local_now timestamp := now() at time zone 'Asia/Dubai'; n integer;
begin
  if local_now::time < '20:00' then return 0; end if;
  insert into wh_daily_reports (member_id, date, submitted_at, auto_sent)
  select distinct a.member_id, local_now::date, now(), true
  from wh_asks a join wh_members m on m.id = a.member_id and not m.is_owner
  where (a.done_at at time zone 'Asia/Dubai')::date = local_now::date
  on conflict (member_id, date) do update set submitted_at = excluded.submitted_at, auto_sent = true
    where wh_daily_reports.submitted_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.wh_auto_ask_reports() from public, anon, authenticated;
select cron.schedule('wh-automations', '*/15 * * * *', $$select public.wh_auto_daily_reports(), public.wh_auto_ask_reports(), public.wh_auto_tick(), public.wh_auto_feedback_tick()$$);

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_asks') then
    alter publication supabase_realtime add table public.wh_asks;
  end if;
end $$;
