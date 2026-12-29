-- =====================================================================
-- v33: where leads come from and what they cost.
--   * Marketing connects lead sheets (one tab each) and says which channel and program each one is for
--   * their rows become leads in the Sales lead log, with the ad they came from
--   * ad spend is uploaded once a week; cost per lead is worked out from the two
-- Nothing that already used wh_leads or wh_campaigns changes.
create table if not exists public.wh_lead_sheets (
  id uuid primary key default gen_random_uuid(),
  label text not null check (trim(label) <> ''),
  channel text not null default 'Others' check (channel in ('Meta Insta/FB','Meta WhatsApp','Google Ads','Websites','Others')),
  program_id uuid references public.wh_programs(id) on delete set null,
  campaign_id uuid references public.wh_campaigns(id) on delete set null,
  owner_id uuid references public.wh_members(id) on delete set null,   -- who gets the new leads
  kind text not null default 'link' check (kind in ('link','file')),
  spreadsheet_id text not null default '',
  spreadsheet_name text not null default '',
  tab text not null default '',
  gid text not null default '',
  mapping jsonb not null default '{}'::jsonb,                          -- lead field -> column header
  since date not null default (current_date - 28),                     -- older rows are left out
  active boolean not null default true,
  member_id uuid references public.wh_members(id) on delete set null,  -- whose Google account opens it
  last_synced_at timestamptz,
  last_error text not null default '',
  rows_read int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.wh_leads
  add column if not exists email text not null default '',
  add column if not exists channel text not null default 'Others',
  add column if not exists sheet_id uuid references public.wh_lead_sheets(id) on delete set null,
  add column if not exists ad_campaign text not null default '',
  add column if not exists adset_name text not null default '',
  add column if not exists ad_name text not null default '',
  add column if not exists platform text not null default '',
  add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.wh_leads drop constraint if exists wh_leads_channel_check;
alter table public.wh_leads add constraint wh_leads_channel_check check (channel in ('Meta Insta/FB','Meta WhatsApp','Google Ads','Websites','Others'));
create index if not exists wh_leads_sheet on public.wh_leads(sheet_id);
-- Leads typed in before this: only what is certain gets a channel.
update public.wh_leads set channel = 'Websites' where channel = 'Others' and source = 'Website';

-- Every sheet row ever taken in. A lead that Sales deletes does not come back, and one that sits in two sheets counts once.
create table if not exists public.wh_lead_seen (
  external_id text primary key,
  sheet_id uuid references public.wh_lead_sheets(id) on delete set null,
  seen_at timestamptz not null default now()
);
alter table public.wh_lead_seen enable row level security; -- no policies: only wh_import_leads uses it
revoke all on public.wh_lead_seen from anon, authenticated;

create table if not exists public.wh_ad_spend (
  id uuid primary key default gen_random_uuid(),
  week_start date not null check (extract(isodow from week_start) = 1),
  channel text not null check (channel in ('Meta Insta/FB','Meta WhatsApp','Google Ads','Websites','Others')),
  program_id uuid references public.wh_programs(id) on delete set null,
  campaign_id uuid references public.wh_campaigns(id) on delete set null,
  ad_campaign text not null default '',
  ad_name text not null default '',
  amount numeric(12,2) not null check (amount >= 0),
  results int not null default 0 check (results >= 0),                 -- leads the ad platform says it brought
  file_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists wh_ad_spend_week on public.wh_ad_spend(week_start, channel);

-- ---------- who may do what: Marketing's records, which Sales can read ----------
do $$
declare t text;
begin
  foreach t in array array['wh_lead_sheets','wh_ad_spend'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select wh_sees(''sales'') or wh_sees(''marketing'')))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_all', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select wh_manages(''marketing''))) with check ((select wh_manages(''marketing'')))', t || '_all', t);
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

/* The "how did you hear about us" that goes with a channel, so everything that counts by source keeps working. */
create or replace function public.wh_channel_source(p_channel text, p_platform text) returns text
language sql immutable set search_path = public as $$
  select case p_channel
    when 'Meta Insta/FB' then case when lower(p_platform) in ('fb', 'facebook') then 'Facebook' else 'Instagram' end
    when 'Meta WhatsApp' then 'WhatsApp' when 'Google Ads' then 'Google Ads' when 'Websites' then 'Website' else 'Other' end
$$;

-- The person who connects a sheet is the one whose Google account reads it.
create or replace function public.wh_lead_sheets_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- the sync itself
  if tg_op = 'INSERT' then new.member_id := (wh_me()).id; else new.member_id := old.member_id; end if;
  return new;
end $$;
revoke execute on function public.wh_lead_sheets_before() from public, anon, authenticated;
drop trigger if exists wh_lead_sheets_before on public.wh_lead_sheets;
create trigger wh_lead_sheets_before before insert or update on public.wh_lead_sheets for each row execute function public.wh_lead_sheets_before();

-- Correcting a sheet's channel, program or campaign corrects its leads, except where Sales has chosen something else.
create or replace function public.wh_lead_sheets_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.program_id is distinct from old.program_id then
    update wh_leads set program_id = new.program_id where sheet_id = new.id and program_id is not distinct from old.program_id;
  end if;
  if new.campaign_id is distinct from old.campaign_id then
    update wh_leads set campaign_id = new.campaign_id where sheet_id = new.id and campaign_id is not distinct from old.campaign_id;
  end if;
  if new.channel is distinct from old.channel then
    update wh_leads set channel = new.channel, source = case when source = wh_channel_source(old.channel, platform) then wh_channel_source(new.channel, platform) else source end
      where sheet_id = new.id and channel = old.channel;
  end if;
  return null;
end $$;
revoke execute on function public.wh_lead_sheets_after() from public, anon, authenticated;
drop trigger if exists wh_lead_sheets_after on public.wh_lead_sheets;
create trigger wh_lead_sheets_after after update of program_id, campaign_id, channel on public.wh_lead_sheets for each row execute function public.wh_lead_sheets_after();

-- Rows of one sheet become leads. It only ever adds: what Sales did with a lead is never changed.
-- A lead that Sales already typed in (same phone and program, within two weeks) gets the ad details instead of a second copy.
create or replace function public.wh_import_leads(p_sheet uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s wh_lead_sheets; r record; added int := 0; matched int := 0; known int := 0; twin uuid;
  day date := (now() at time zone 'Asia/Dubai')::date;
begin
  if auth.uid() is not null and not wh_manages('marketing') then raise exception 'Only Marketing can bring in leads from a sheet.'; end if;
  select * into s from wh_lead_sheets where id = p_sheet for update;
  if s.id is null then raise exception 'This sheet is no longer connected.'; end if;
  for r in select * from jsonb_to_recordset(p_rows) as x(external_id text, date date, parent_name text, student_name text, grade text, phone text, email text,
      ad_campaign text, adset_name text, ad_name text, platform text, details jsonb) loop
    continue when coalesce(r.external_id, '') = '' or coalesce(r.date, day) < s.since;
    insert into wh_lead_seen (external_id, sheet_id) values (r.external_id, s.id) on conflict do nothing;
    if not found then known := known + 1; continue; end if;
    twin := null;
    if length(regexp_replace(coalesce(r.phone, ''), '\D', '', 'g')) >= 7 then
      select l.id into twin from wh_leads l
        where l.sheet_id is null and l.ad_name = '' and right(regexp_replace(l.phone, '\D', '', 'g'), 9) = right(regexp_replace(r.phone, '\D', '', 'g'), 9)
          and (l.program_id is null or s.program_id is null or l.program_id = s.program_id)
          and abs(l.enquiry_date - coalesce(r.date, day)) <= 14
        order by l.created_at limit 1;
    end if;
    if twin is not null then
      update wh_leads set sheet_id = s.id, channel = s.channel, ad_campaign = coalesce(r.ad_campaign, ''), adset_name = coalesce(r.adset_name, ''), ad_name = coalesce(r.ad_name, ''),
        platform = coalesce(r.platform, ''), details = coalesce(r.details, '{}'), email = case when email = '' then coalesce(r.email, '') else email end,
        program_id = coalesce(program_id, s.program_id), campaign_id = coalesce(campaign_id, s.campaign_id) where id = twin;
      matched := matched + 1;
    else
      insert into wh_leads (enquiry_date, parent_name, student_name, grade, phone, email, program_id, source, channel, campaign_id, owner_id, status, next_follow_up, sheet_id, ad_campaign, adset_name, ad_name, platform, details)
      values (coalesce(r.date, day), coalesce(nullif(r.parent_name, ''), nullif(r.email, ''), nullif(r.phone, ''), 'No name'), coalesce(r.student_name, ''), coalesce(r.grade, ''), coalesce(r.phone, ''), coalesce(r.email, ''),
        s.program_id, wh_channel_source(s.channel, r.platform), s.channel, s.campaign_id, s.owner_id, 'New', day, s.id,
        coalesce(r.ad_campaign, ''), coalesce(r.adset_name, ''), coalesce(r.ad_name, ''), coalesce(r.platform, ''), coalesce(r.details, '{}'));
      added := added + 1;
    end if;
  end loop;
  update wh_lead_sheets set last_synced_at = now(), last_error = '', rows_read = jsonb_array_length(p_rows) where id = s.id;
  return jsonb_build_object('added', added, 'matched', matched, 'known', known);
end $$;
revoke execute on function public.wh_import_leads(uuid, jsonb) from public, anon;
grant execute on function public.wh_import_leads(uuid, jsonb) to authenticated, service_role;

-- A week's spend. Uploading a campaign's week again replaces it, so nothing is counted twice.
create or replace function public.wh_save_ad_spend(p_rows jsonb) returns int
language plpgsql set search_path = public as $$
declare n int;
begin
  if not wh_manages('marketing') then raise exception 'Only Marketing can add ad spend.'; end if;
  -- Meta's two channels count as one here: a campaign put under the wrong one is corrected by uploading it again.
  delete from wh_ad_spend o using jsonb_to_recordset(p_rows) as x(week_start date, channel text, program_id uuid, ad_campaign text)
    where o.week_start = x.week_start and o.ad_campaign = coalesce(x.ad_campaign, '')
      and case when o.ad_campaign = '' then o.channel = x.channel and o.program_id is not distinct from x.program_id
               else o.channel = x.channel or (o.channel like 'Meta%' and x.channel like 'Meta%') end;
  insert into wh_ad_spend (week_start, channel, program_id, campaign_id, ad_campaign, ad_name, amount, results, file_name)
    select week_start, channel, program_id, campaign_id, coalesce(ad_campaign, ''), coalesce(ad_name, ''), amount, coalesce(results, 0), coalesce(file_name, '')
    from jsonb_to_recordset(p_rows) as x(week_start date, channel text, program_id uuid, campaign_id uuid, ad_campaign text, ad_name text, amount numeric, results int, file_name text);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.wh_save_ad_spend(jsonb) from public, anon;
grant execute on function public.wh_save_ad_spend(jsonb) to authenticated;

-- Look at the connected sheets every ten minutes.
create or replace function public.wh_lead_sheets_refresh() returns void
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select replace(value, 'wh-google', 'wh-leads') into u from wh_settings where key = 'google_url';
  select value into s from wh_settings where key = 'cron_secret';
  if u is null or s is null or not exists (select 1 from wh_lead_sheets where active and kind = 'link') then return; end if;
  perform net.http_post(url := u, body := '{"job":"sync"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-wh-cron', s), timeout_milliseconds := 20000);
end $$;
revoke execute on function public.wh_lead_sheets_refresh() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'wh-lead-sheets';
select cron.schedule('wh-lead-sheets', '*/10 * * * *', $$select public.wh_lead_sheets_refresh()$$);
