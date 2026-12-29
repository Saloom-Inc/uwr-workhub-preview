-- =====================================================================
-- v32: Requests. Heads ask for access or for something new in WorkHub; only the owner approves.
--   access   Approve gives the person that level at once (status goes straight to Live)
--   feature  Approve puts it on the list to build; it turns Live when it is in the app
-- =====================================================================
create table if not exists public.wh_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.wh_members(id) on delete cascade,
  kind text not null default 'feature' check (kind in ('access', 'feature')),
  area text not null default '' check (area in ('', 'workshops', 'competitions', 'yearlong', 'classes', 'schools', 'courses', 'content', 'projects', 'sales', 'marketing')),
  level text not null default '' check (level in ('', 'own', 'view', 'work', 'manage')),
  title text not null check (btrim(title) <> '' and length(title) <= 200),
  detail text not null default '' check (length(detail) <= 3000),
  status text not null default 'New' check (status in ('New', 'Approved', 'Live', 'Declined')),
  answer text not null default '' check (length(answer) <= 1000),
  decided_at timestamptz,
  live_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind = 'feature' or (area <> '' and level <> ''))
);
create index if not exists wh_requests_member on public.wh_requests(member_id);

-- A head: an ops admin or admin, someone whose title says so, or whoever is in charge of an area. Mirrors mayRequest in src/data/requests.js.
create or replace function public.wh_may_request() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select m.access in ('ops', 'admin') or wh_is_head(m.role)
      or exists (select 1 from unnest(array['workshops', 'competitions', 'yearlong', 'classes', 'schools', 'courses', 'content', 'projects', 'sales', 'marketing']) a where wh_area_of(m, a) = 'manage')
    from wh_members m where m.id = (select (wh_me()).id)), false)
$$;
revoke execute on function public.wh_may_request() from public, anon;
grant execute on function public.wh_may_request() to authenticated;

create or replace function public.wh_requests_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.member_id := (wh_me()).id; new.status := 'New'; new.answer := ''; new.decided_at := null; new.live_at := null; new.created_at := now();
    end if;
    return new;
  end if;
  new.member_id := old.member_id; new.kind := old.kind; new.created_at := old.created_at;
  if auth.uid() is not null then
    if wh_is_owner() then
      if old.kind = 'feature' then new.title := old.title; end if; new.detail := old.detail; new.area := old.area;
      if old.kind = 'access' and old.status = 'Live' and new.status <> 'Live' then raise exception 'This access was already given. Change it on the Access page.'; end if;
    elsif old.member_id = (wh_me()).id and old.status = 'New' then
      new.status := 'New'; new.answer := old.answer; new.decided_at := null; new.live_at := null;
      return new;
    else raise exception 'Only the owner decides on requests.';
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.kind = 'access' and new.status = 'Approved' then new.status := 'Live'; end if;
    new.decided_at := case when new.status = 'New' then null else coalesce(old.decided_at, now()) end;
    new.live_at := case when new.status = 'Live' then now() end;
  end if;
  return new;
end $$;
revoke execute on function public.wh_requests_before() from public, anon, authenticated;
drop trigger if exists wh_requests_before on public.wh_requests;
create trigger wh_requests_before before insert or update on public.wh_requests for each row execute function wh_requests_before();

create or replace function public.wh_requests_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform wh_tell(array(select id from wh_members where is_owner), 'Request from ' || (select name from wh_members where id = new.member_id) || ': ' || new.title, left(new.detail, 200), '/requests');
  elsif new.status is distinct from old.status then
    if new.kind = 'access' and new.status = 'Live' then
      update wh_members set areas = areas || jsonb_build_object(new.area, new.level) where id = new.member_id and access <> 'admin';
    end if;
    if new.status <> 'New' then
      perform wh_tell(array[new.member_id], case new.status when 'Approved' then 'Approved: ' when 'Live' then case new.kind when 'access' then 'Approved, you have it now: ' else 'Now in WorkHub: ' end else 'Not approved: ' end || new.title, new.answer, '/requests');
    end if;
  end if;
  return null;
end $$;
revoke execute on function public.wh_requests_after() from public, anon, authenticated;
drop trigger if exists wh_requests_after on public.wh_requests;
create trigger wh_requests_after after insert or update on public.wh_requests for each row execute function wh_requests_after();

alter table public.wh_requests enable row level security;
revoke all on public.wh_requests from anon;
grant select, insert, update, delete on public.wh_requests to authenticated;
drop policy if exists wh_requests_read on public.wh_requests;
create policy wh_requests_read on public.wh_requests for select to authenticated using (member_id = (select (wh_me()).id) or (select wh_is_owner()));
drop policy if exists wh_requests_add on public.wh_requests;
create policy wh_requests_add on public.wh_requests for insert to authenticated with check (member_id = (select (wh_me()).id) and (select wh_may_request()));
drop policy if exists wh_requests_edit on public.wh_requests;
create policy wh_requests_edit on public.wh_requests for update to authenticated
  using ((select wh_is_owner()) or (member_id = (select (wh_me()).id) and status = 'New')) with check ((select wh_is_owner()) or member_id = (select (wh_me()).id));
drop policy if exists wh_requests_delete on public.wh_requests;
create policy wh_requests_delete on public.wh_requests for delete to authenticated using ((select wh_is_owner()) or (member_id = (select (wh_me()).id) and status = 'New'));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wh_requests') then
    alter publication supabase_realtime add table public.wh_requests;
  end if;
end $$;
