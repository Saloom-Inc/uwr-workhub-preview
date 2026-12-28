-- v18: content managers and the content library (files listed from Google Drive).
-- Content managers: admins, ops admins and anyone marked content_lead (the head of content).
alter table public.wh_members add column if not exists content_lead boolean not null default false;

create or replace function public.wh_is_content() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).access in ('ops','admin') or (wh_me()).content_lead, false)
$$;
-- Same rule as the Content page in the app: Sales and Marketing only if they also train.
create or replace function public.wh_in_delivery() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).access in ('ops','admin','trainer') or (wh_me()).is_trainer or (wh_me()).content_lead
    or (wh_me()).team not in ('Sales','Marketing'), false)
$$;
revoke execute on function public.wh_is_content() from public, anon;
revoke execute on function public.wh_in_delivery() from public, anon;
grant execute on function public.wh_is_content() to authenticated;
grant execute on function public.wh_in_delivery() to authenticated;

-- Pipeline: everyone reads; managers do everything; an item's owner or reviewer can update it.
drop policy if exists wh_content_all on public.wh_content;
drop policy if exists wh_content_read on public.wh_content;
create policy wh_content_read on public.wh_content for select to authenticated using (wh_is_member());
drop policy if exists wh_content_manage on public.wh_content;
create policy wh_content_manage on public.wh_content for all to authenticated using (wh_is_content()) with check (wh_is_content());
drop policy if exists wh_content_own on public.wh_content;
create policy wh_content_own on public.wh_content for update to authenticated
  using (wh_is_member() and (wh_me()).id in (owner_id, reviewer_id)) with check (wh_is_member() and (wh_me()).id in (owner_id, reviewer_id));

-- Library: names and links only, the files stay in Google Drive. Only the wh-content function writes here.
create table if not exists public.wh_content_sources (
  id uuid primary key default gen_random_uuid(),
  folder_id text not null unique,
  name text not null default '',
  url text not null default '',
  member_id uuid references public.wh_members(id) on delete set null,
  files integer not null default 0,
  error text not null default '',
  synced_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.wh_content_files (
  source_id uuid not null references public.wh_content_sources(id) on delete cascade,
  id text not null,
  parent_id text not null default '',
  name text not null,
  mime text not null default '',
  url text not null default '',
  size bigint,
  is_folder boolean not null default false,
  modified_at timestamptz,
  seen_at timestamptz not null default now(),
  primary key (source_id, id)
);
create index if not exists wh_content_files_parent on public.wh_content_files (source_id, parent_id);
alter table public.wh_content_sources enable row level security;
alter table public.wh_content_files enable row level security;
revoke all on public.wh_content_sources, public.wh_content_files from anon;
drop policy if exists wh_content_sources_read on public.wh_content_sources;
create policy wh_content_sources_read on public.wh_content_sources for select to authenticated using (wh_in_delivery());
drop policy if exists wh_content_files_read on public.wh_content_files;
create policy wh_content_files_read on public.wh_content_files for select to authenticated using (wh_in_delivery());

-- Look for new and changed files every six hours.
create or replace function public.wh_content_refresh() returns void
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select replace(value, 'wh-google', 'wh-content') into u from wh_settings where key = 'google_url';
  select value into s from wh_settings where key = 'cron_secret';
  if u is null or s is null or not exists (select 1 from wh_content_sources) then return; end if;
  perform net.http_post(url := u, body := '{"job":"refresh"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-wh-cron', s), timeout_milliseconds := 20000);
end $$;
revoke execute on function public.wh_content_refresh() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'wh-content-library';
select cron.schedule('wh-content-library', '20 */6 * * *', $$select public.wh_content_refresh()$$);

