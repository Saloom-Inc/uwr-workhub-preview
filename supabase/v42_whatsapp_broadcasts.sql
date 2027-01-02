-- =====================================================================
-- v42: WhatsApp broadcasts to leads and to parents of students, through Meta's own API.
--   * nobody is messaged without a recorded opt-in, and a STOP always wins
--   * sending is SWITCHED OFF until an admin turns it on (wh_settings.wa_enabled)
--   * only 9:00 to 18:00 Dubai time, within a daily limit that keeps room for the session alerts
--   * Marketing sees how many parents a broadcast reaches, never the students' records or numbers
-- Nothing that exists already is changed. Safe to run again.
insert into public.wh_settings (key, value) values ('wa_enabled', 'false'), ('wa_daily_limit', '250'), ('wa_reserve', '50') on conflict (key) do nothing;

-- One line per number: did they agree, and did they stop.
create table if not exists public.wh_wa_contacts (
  phone text primary key check (phone ~ '^[1-9][0-9]{9,14}$'),
  opted_in_on date,
  opted_in_how text not null default '',                               -- where they agreed, in words
  opted_in_by uuid references public.wh_members(id) on delete set null, -- who recorded it
  opted_in_at timestamptz,
  opted_out_at timestamptz,
  opted_out_how text not null default ''
);
create table if not exists public.wh_wa_templates (
  id uuid primary key default gen_random_uuid(),
  meta_id text not null default '',
  name text not null,
  language text not null,
  category text not null default '',
  status text not null default '',
  header text not null default '',
  body text not null default '',
  footer text not null default '',
  buttons jsonb not null default '[]'::jsonb,
  why text not null default '',                                        -- why WorkHub can't send it
  created_at timestamptz not null default now(),
  unique (name, language)
);
create table if not exists public.wh_broadcasts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (trim(name) <> ''),
  template_id uuid references public.wh_wa_templates(id) on delete set null,
  vars jsonb not null default '[]'::jsonb check (jsonb_typeof(vars) = 'array'),
  audience jsonb not null default '{}'::jsonb check (jsonb_typeof(audience) = 'object'),
  status text not null default 'Draft' check (status in ('Draft','Sending','Paused','Done','Stopped')),
  counts jsonb not null default '{}'::jsonb,
  note text not null default '',                                       -- why it paused
  created_by uuid references public.wh_members(id) on delete set null,
  started_by uuid references public.wh_members(id) on delete set null,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.wh_wa_messages (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.wh_broadcasts(id) on delete cascade,
  phone text not null,
  vars jsonb not null default '[]'::jsonb,
  status text not null default 'queued' check (status in ('queued','sending','sent','delivered','read','failed','skipped')),
  wa_id text,
  error text not null default '',
  tried_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (broadcast_id, phone)                                         -- never twice in one broadcast
);
create index if not exists wh_wa_messages_queue on public.wh_wa_messages(status, created_at);
create index if not exists wh_wa_messages_tried on public.wh_wa_messages(tried_at);
create index if not exists wh_wa_messages_wa on public.wh_wa_messages(wa_id);
create table if not exists public.wh_wa_replies (
  id uuid primary key default gen_random_uuid(),
  wa_id text not null unique,
  phone text not null,
  name text not null default '',
  body text not null default '',
  stopped boolean not null default false,
  broadcast_id uuid references public.wh_broadcasts(id) on delete set null,
  handled boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- who may do what ----------
alter table public.wh_wa_contacts enable row level security;  -- no policies: only the functions below
alter table public.wh_wa_messages enable row level security;  -- no policies: it holds parents' numbers
alter table public.wh_wa_templates enable row level security;
alter table public.wh_broadcasts enable row level security;
alter table public.wh_wa_replies enable row level security;
revoke all on public.wh_wa_contacts, public.wh_wa_messages, public.wh_wa_templates, public.wh_broadcasts, public.wh_wa_replies from anon, authenticated;
grant select on public.wh_wa_templates, public.wh_broadcasts, public.wh_wa_replies to authenticated;
-- The page can only write a draft. Status, counts and dates are changed by the functions.
grant insert (name, template_id, vars, audience), update (name, template_id, vars, audience), delete on public.wh_broadcasts to authenticated;
grant update (handled) on public.wh_wa_replies to authenticated;
drop policy if exists wh_wa_templates_read on public.wh_wa_templates;
create policy wh_wa_templates_read on public.wh_wa_templates for select to authenticated using ((select wh_sees('marketing') or wh_sees('sales')));
drop policy if exists wh_broadcasts_read on public.wh_broadcasts;
create policy wh_broadcasts_read on public.wh_broadcasts for select to authenticated using ((select wh_sees('marketing') or wh_sees('sales')));
drop policy if exists wh_broadcasts_add on public.wh_broadcasts;
create policy wh_broadcasts_add on public.wh_broadcasts for insert to authenticated with check ((select wh_manages('marketing')) and status = 'Draft');
drop policy if exists wh_broadcasts_change on public.wh_broadcasts;
create policy wh_broadcasts_change on public.wh_broadcasts for update to authenticated using ((select wh_manages('marketing')) and status = 'Draft') with check ((select wh_manages('marketing')) and status = 'Draft');
drop policy if exists wh_broadcasts_delete on public.wh_broadcasts;
create policy wh_broadcasts_delete on public.wh_broadcasts for delete to authenticated using ((select wh_manages('marketing')) and status = 'Draft');
drop policy if exists wh_wa_replies_read on public.wh_wa_replies;
create policy wh_wa_replies_read on public.wh_wa_replies for select to authenticated using ((select wh_manages('marketing') or wh_manages('sales')));
drop policy if exists wh_wa_replies_tick on public.wh_wa_replies;
create policy wh_wa_replies_tick on public.wh_wa_replies for update to authenticated using ((select wh_manages('marketing') or wh_manages('sales'))) with check ((select wh_manages('marketing') or wh_manages('sales')));
do $$
declare t text;
begin
  foreach t in array array['wh_wa_templates','wh_broadcasts','wh_wa_replies'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create or replace function public.wh_broadcasts_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin new.created_by := (wh_me()).id; return new; end $$;
revoke execute on function public.wh_broadcasts_before() from public, anon, authenticated;
drop trigger if exists wh_broadcasts_before on public.wh_broadcasts;
create trigger wh_broadcasts_before before insert on public.wh_broadcasts for each row execute function public.wh_broadcasts_before();

-- ---------- who a broadcast is for ----------
-- A number with its country code, or '' when it can't be one. Mirrors waPhone in wh-whatsapp/rules.js.
create or replace function public.wh_wa_phone(p text) returns text
language plpgsql immutable set search_path = public as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d like '00%' then d := substr(d, 3); end if;
  if d ~ '^05\d{8}$' then d := '971' || substr(d, 2);
  elsif d ~ '^5\d{8}$' then d := '971' || d;
  elsif d ~ '^97105\d{8}$' then d := '971' || substr(d, 5); end if;
  return case when d ~ '^[1-9]\d{9,14}$' then d else '' end;
end $$;

-- audience: { who: leads | parents | both, channels: [..], program: uuid, from: date, to: date, lost: bool, question: text }
-- question: only leads who answered yes to that question of their form.
create or replace function public.wh_wa_people(a jsonb) returns table (phone text, raw text, name text, program text)
language sql stable security definer set search_path = public as $$
  with everyone as (
    select 1 as rank, s.guardian_phone as raw, s.guardian_name as name, coalesce(c.program, '') as program, s.created_at as at
      from wh_students s
      left join lateral (select p.name as program, co.program_id from wh_enrolments e join wh_courses co on co.id = e.course_id left join wh_programs p on p.id = co.program_id
        where e.student_id = s.id and (coalesce(a->>'program', '') = '' or co.program_id = (a->>'program')::uuid) order by e.created_at desc limit 1) c on true
      where a->>'who' in ('parents', 'both') and s.status in ('Active', 'Paused') and s.notify_guardian is not false
        and (coalesce(a->>'program', '') = '' or c.program_id is not null)
    union all
    select 2, l.phone, l.parent_name, coalesce(p.name, ''), l.created_at
      from wh_leads l left join wh_programs p on p.id = l.program_id
      where a->>'who' in ('leads', 'both')
        and (coalesce(jsonb_array_length(a->'channels'), 0) = 0 or a->'channels' ? l.channel)
        and (coalesce(a->>'program', '') = '' or l.program_id = (a->>'program')::uuid)
        and (coalesce(a->>'from', '') = '' or l.enquiry_date >= (a->>'from')::date)
        and (coalesce(a->>'to', '') = '' or l.enquiry_date <= (a->>'to')::date)
        and (coalesce((a->>'lost')::boolean, false) or l.status <> 'Lost')
        and (coalesce(a->>'question', '') = '' or lower(trim(l.details->>(a->>'question'))) ~ '^(yes|y|true|i agree|agree|agreed|i consent|checked|نعم)([^a-z].*)?$')
  ), numbered as (select wh_wa_phone(raw) as phone, e.* from everyone e)
  -- One message per number, whoever shares it: a parent of a student comes before a lead.
  (select distinct on (n.phone) n.phone, n.raw, n.name, n.program from numbered n where n.phone <> '' order by n.phone, n.rank, n.at desc)
  union all select '', n.raw, n.name, n.program from numbered n where n.phone = ''
$$;
revoke execute on function public.wh_wa_people(jsonb) from public, anon, authenticated;

-- Titles and "No name" make a poor greeting: "Mrs. Ali" stays as it is, "Rana Rashid" becomes "Rana".
create or replace function public.wh_wa_first(p text) returns text
language sql immutable set search_path = public as $$
  select case when coalesce(trim(p), '') = '' or p = 'No name' or p ~ '[0-9@]' then 'there'
    when p ~* '^(mr|mrs|ms|dr|miss|eng|sheikh|sheikha)\.?\s' then trim(p) else split_part(trim(p), ' ', 1) end
$$;

-- How many people it would reach, before anything is sent. Counts and first names only.
create or replace function public.wh_wa_preview(p_audience jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not wh_manages('marketing') then raise exception 'Only Marketing can use WhatsApp broadcasts.'; end if;
  select jsonb_build_object(
    'people', count(*) filter (where p.phone <> ''),
    'ready', count(*) filter (where c.opted_in_at is not null and c.opted_out_at is null),
    'stopped', count(*) filter (where c.opted_out_at is not null),
    'unasked', count(*) filter (where p.phone <> '' and c.opted_in_at is null and c.opted_out_at is null),
    'badNumber', count(*) filter (where p.phone = '')) into r
  from wh_wa_people(p_audience) p left join wh_wa_contacts c on c.phone = p.phone;
  return r || jsonb_build_object('sample', (select jsonb_build_object('name', wh_wa_first(p.name), 'program', p.program) from wh_wa_people(p_audience) p where p.phone <> '' order by (p.name <> '') desc, p.phone limit 1));
end $$;

-- People who agreed to WhatsApp messages: where and when is kept with every number. Whoever said STOP stays out.
create or replace function public.wh_wa_record_consent(p_audience jsonb, p_how text, p_on date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not wh_leads_area('marketing') then raise exception 'Only whoever is in charge of Marketing can record who agreed.'; end if;
  if length(trim(coalesce(p_how, ''))) < 10 then raise exception 'Say where these people agreed, for example the form and the question.'; end if;
  if p_on is null or p_on > (now() at time zone 'Asia/Dubai')::date then raise exception 'Choose the day they agreed.'; end if;
  insert into wh_wa_contacts (phone, opted_in_on, opted_in_how, opted_in_by, opted_in_at)
    select p.phone, p_on, trim(p_how), (wh_me()).id, now() from wh_wa_people(p_audience) p where p.phone <> ''
  on conflict (phone) do update set opted_in_on = excluded.opted_in_on, opted_in_how = excluded.opted_in_how, opted_in_by = excluded.opted_in_by, opted_in_at = excluded.opted_in_at
    where wh_wa_contacts.opted_in_at is null and wh_wa_contacts.opted_out_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.wh_wa_stop(p_phone text, p_how text) returns void
language sql security definer set search_path = public as $$
  insert into wh_wa_contacts (phone, opted_out_at, opted_out_how) select wh_wa_phone(p_phone), now(), p_how where wh_wa_phone(p_phone) <> ''
  on conflict (phone) do update set opted_out_at = coalesce(wh_wa_contacts.opted_out_at, now()), opted_out_how = case when wh_wa_contacts.opted_out_at is null then excluded.opted_out_how else wh_wa_contacts.opted_out_how end;
  update wh_wa_messages set status = 'skipped', error = 'Asked to stop', updated_at = now() where phone = wh_wa_phone(p_phone) and status = 'queued';
$$;
revoke execute on function public.wh_wa_stop(text, text) from public, anon, authenticated;
-- Someone told Sales or Marketing on the phone that they want no more messages.
create or replace function public.wh_wa_opt_out(p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (wh_manages('marketing') or wh_manages('sales')) then raise exception 'Only Sales and Marketing can do this.'; end if;
  if wh_wa_phone(p_phone) = '' then raise exception 'This is not a full phone number.'; end if;
  perform wh_wa_stop(p_phone, 'Told ' || (wh_me()).name);
end $$;

create or replace function public.wh_wa_number(p_key text) returns int
language sql stable security definer set search_path = public as $$ select coalesce((select value::int from wh_settings where key = p_key and value ~ '^\d{1,7}$'), 0) $$;
revoke execute on function public.wh_wa_number(text) from public, anon, authenticated;

create or replace function public.wh_wa_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (wh_sees('marketing') or wh_sees('sales')) then raise exception 'Only Sales and Marketing can see this.'; end if;
  return jsonb_build_object('on', coalesce((select value = 'true' from wh_settings where key = 'wa_enabled'), false), 'limit', wh_wa_number('wa_daily_limit'), 'reserve', wh_wa_number('wa_reserve'),
    'used', (select count(distinct phone) from wh_wa_messages where tried_at > now() - interval '24 hours'),
    'agreed', (select count(*) from wh_wa_contacts where opted_in_at is not null and opted_out_at is null), 'stopped', (select count(*) from wh_wa_contacts where opted_out_at is not null),
    'maySwitch', (wh_me()).access = 'admin');
end $$;
create or replace function public.wh_wa_settings(p_on boolean, p_limit int, p_reserve int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if (wh_me()).access is distinct from 'admin' then raise exception 'Only an admin can change this.'; end if;
  if p_limit is null or p_reserve is null or p_on is null or p_limit not between 1 and 100000 or p_reserve not between 0 and p_limit then raise exception 'Check the daily limit and how much to keep free.'; end if;
  insert into wh_settings (key, value) values ('wa_enabled', p_on::text), ('wa_daily_limit', p_limit::text), ('wa_reserve', p_reserve::text) on conflict (key) do update set value = excluded.value;
end $$;

-- ---------- sending ----------
create or replace function public.wh_wa_recount(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update wh_broadcasts b set counts = n.counts, status = case when b.status = 'Sending' and n.waiting = 0 then 'Done' else b.status end
  from (select x.id, count(m.*) filter (where m.status in ('queued', 'sending')) as waiting,
      jsonb_build_object('total', count(m.*), 'waiting', count(m.*) filter (where m.status in ('queued', 'sending')), 'sent', count(m.*) filter (where m.status in ('sent', 'delivered', 'read')),
        'delivered', count(m.*) filter (where m.status in ('delivered', 'read')), 'read', count(m.*) filter (where m.status = 'read'), 'failed', count(m.*) filter (where m.status = 'failed'), 'skipped', count(m.*) filter (where m.status = 'skipped'),
        'replies', (select count(distinct r.phone) from wh_wa_replies r where r.broadcast_id = x.id), 'stops', (select count(distinct r.phone) from wh_wa_replies r where r.broadcast_id = x.id and r.stopped),
        'errors', coalesce((select jsonb_object_agg(e.error, e.n) from (select error, count(*) as n from wh_wa_messages where broadcast_id = x.id and status = 'failed' group by error order by 2 desc limit 8) e), '{}'::jsonb)) as counts
    from wh_broadcasts x left join wh_wa_messages m on m.broadcast_id = x.id where x.id = any(p_ids) group by x.id) n
  where b.id = n.id
$$;
revoke execute on function public.wh_wa_recount(uuid[]) from public, anon, authenticated;

create or replace function public.wh_wa_start(p_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare b wh_broadcasts; t wh_wa_templates; n int; blanks int;
begin
  if not wh_leads_area('marketing') then raise exception 'Only whoever is in charge of Marketing can send.'; end if;
  if not coalesce((select value = 'true' from wh_settings where key = 'wa_enabled'), false) then raise exception 'Sending is switched off. An admin can switch it on.'; end if;
  select * into b from wh_broadcasts where id = p_id for update;
  if b.id is null or b.status <> 'Draft' then raise exception 'This broadcast has already been sent.'; end if;
  select * into t from wh_wa_templates where id = b.template_id;
  if t.id is null then raise exception 'Choose a message first.'; end if;
  if t.status <> 'APPROVED' then raise exception 'Meta has not approved this message yet.'; end if;
  if t.why <> '' then raise exception '%', t.why; end if;
  select coalesce(max(m[1]::int), 0) into blanks from regexp_matches(t.body, '\{\{(\d+)\}\}', 'g') m;
  if jsonb_array_length(b.vars) <> blanks or exists (select 1 from jsonb_array_elements(b.vars) v where v->>'fill' not in ('first_name', 'program', 'text') or v->>'fill' is null or (v->>'fill' = 'text' and trim(coalesce(v->>'text', '')) = '')) then
    raise exception 'Fill in every blank of the message.'; end if;
  insert into wh_wa_messages (broadcast_id, phone, vars)
    select b.id, p.phone, coalesce((select jsonb_agg(case v.x->>'fill' when 'first_name' then wh_wa_first(p.name) when 'program' then coalesce(nullif(p.program, ''), 'our robotics programs') else trim(v.x->>'text') end order by v.i)
        from jsonb_array_elements(b.vars) with ordinality v(x, i)), '[]'::jsonb)
    from wh_wa_people(b.audience) p join wh_wa_contacts c on c.phone = p.phone
    where c.opted_in_at is not null and c.opted_out_at is null
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Nobody in this group has agreed to WhatsApp messages yet.'; end if;
  update wh_broadcasts set status = 'Sending', started_at = now(), started_by = (wh_me()).id, note = '' where id = b.id;
  perform wh_wa_recount(array[b.id]);
  return n;
end $$;

create or replace function public.wh_wa_set(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not wh_leads_area('marketing') then raise exception 'Only whoever is in charge of Marketing can do this.'; end if;
  if p_status = 'Paused' then update wh_broadcasts set status = 'Paused', note = '' where id = p_id and status = 'Sending';
  elsif p_status = 'Sending' then update wh_broadcasts set status = 'Sending', note = '' where id = p_id and status = 'Paused';
  elsif p_status = 'Stopped' then
    update wh_broadcasts set status = 'Stopped' where id = p_id and status in ('Sending', 'Paused');
    if found then update wh_wa_messages set status = 'skipped', error = 'Broadcast stopped', updated_at = now() where broadcast_id = p_id and status = 'queued'; end if;
  else raise exception 'Unknown status'; end if;
  perform wh_wa_recount(array[p_id]);
end $$;

-- The next messages to send, each handed out once.
create or replace function public.wh_wa_claim(p_max int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare room int; out jsonb; late uuid[];
begin
  perform pg_advisory_xact_lock(hashtext('wh_wa_claim'));
  -- Handed out, but the answer never came back: it may have arrived, so it is not sent again.
  with x as (update wh_wa_messages set status = 'failed', error = 'No answer from WhatsApp. Not sent again, so nobody gets it twice.', updated_at = now()
    where status = 'sending' and tried_at < now() - interval '10 minutes' returning broadcast_id) select array_agg(distinct broadcast_id) into late from x;
  if late is not null then perform wh_wa_recount(late); end if;
  if not coalesce((select value = 'true' from wh_settings where key = 'wa_enabled'), false) then return '[]'; end if;
  if extract(hour from now() at time zone 'Asia/Dubai') not between 9 and 17 then return '[]'; end if;
  update wh_wa_messages m set status = 'skipped', error = 'Asked to stop', updated_at = now() from wh_wa_contacts c where m.status = 'queued' and c.phone = m.phone and c.opted_out_at is not null;
  select wh_wa_number('wa_daily_limit') - wh_wa_number('wa_reserve') - count(distinct phone) into room from wh_wa_messages where tried_at > now() - interval '24 hours';
  if least(room, p_max) <= 0 then return '[]'; end if;
  with next as (
    select m.id from wh_wa_messages m join wh_broadcasts b on b.id = m.broadcast_id
    where m.status = 'queued' and b.status = 'Sending' order by b.started_at, m.created_at, m.id limit least(room, p_max) for update of m skip locked
  ), taken as (update wh_wa_messages m set status = 'sending', tried_at = now(), updated_at = now() from next where m.id = next.id returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'broadcast_id', x.broadcast_id, 'phone', x.phone, 'vars', x.vars, 'template', t.name, 'language', t.language)), '[]') into out
    from taken x join wh_broadcasts b on b.id = x.broadcast_id join wh_wa_templates t on t.id = b.template_id;
  return out;
end $$;
create or replace function public.wh_wa_result(p_id uuid, p_status text, p_wa_id text default null, p_error text default '') returns void
language sql security definer set search_path = public as $$
  -- The webhook can be faster than this: then only the id is still missing.
  update wh_wa_messages set wa_id = coalesce(p_wa_id, wa_id), status = case when status = 'sending' then p_status else status end, error = case when status = 'sending' then p_error else error end,
    tried_at = case when p_status = 'queued' and status = 'sending' then null else tried_at end, updated_at = now() where id = p_id
$$;
create or replace function public.wh_wa_halt(p_id uuid, p_why text) returns void
language sql security definer set search_path = public as $$ update wh_broadcasts set status = 'Paused', note = p_why where id = p_id and status = 'Sending' $$;

create or replace function public.wh_wa_save_templates(p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into wh_wa_templates (meta_id, name, language, category, status, header, body, footer, buttons, why)
    select meta_id, name, language, category, status, header, body, footer, buttons, why from jsonb_to_recordset(p_rows) as x(meta_id text, name text, language text, category text, status text, header text, body text, footer text, buttons jsonb, why text)
  on conflict (name, language) do update set meta_id = excluded.meta_id, category = excluded.category, status = excluded.status, header = excluded.header, body = excluded.body, footer = excluded.footer, buttons = excluded.buttons, why = excluded.why;
  update wh_wa_templates t set status = 'DELETED' where not exists (select 1 from jsonb_to_recordset(p_rows) as x(name text, language text) where x.name = t.name and x.language = t.language);
end $$;

-- What Meta reports: how messages went, what people answered, and who stopped.
create or replace function public.wh_wa_events(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r record; seen uuid[] := '{}'; b uuid; rank constant jsonb := '{"queued":0,"sending":0,"sent":1,"delivered":2,"read":3,"failed":4,"skipped":4}';
begin
  for r in select * from jsonb_to_recordset(coalesce(p->'statuses', '[]')) as x(wa_id text, ref text, status text, at timestamptz, error text, stopped boolean, phone text) loop
    if r.status in ('sent', 'delivered', 'read', 'failed') then
      update wh_wa_messages m set status = r.status, wa_id = coalesce(m.wa_id, r.wa_id), error = case when r.status = 'failed' then coalesce(nullif(r.error, ''), 'WhatsApp could not deliver it') else '' end, updated_at = now()
        where (m.wa_id = r.wa_id or m.id::text = r.ref) and (rank->>r.status)::int > (rank->>m.status)::int and not (r.status = 'failed' and m.status in ('delivered', 'read'))
        returning m.broadcast_id into b;
      if found then seen := seen || b; end if;
    end if;
    if r.stopped then perform wh_wa_stop(r.phone, 'Stopped in WhatsApp'); end if;
  end loop;
  for r in select * from jsonb_to_recordset(coalesce(p->'messages', '[]')) as x(wa_id text, phone text, name text, text text, at timestamptz, stop boolean) loop
    b := null;
    select broadcast_id into b from wh_wa_messages where phone = r.phone and tried_at > now() - interval '7 days' and status in ('sent', 'delivered', 'read') order by tried_at desc limit 1;
    insert into wh_wa_replies (wa_id, phone, name, body, stopped, broadcast_id, handled, created_at) values (r.wa_id, r.phone, coalesce(r.name, ''), left(r.text, 2000), coalesce(r.stop, false), b, coalesce(r.stop, false), coalesce(r.at, now())) on conflict (wa_id) do nothing;
    if r.stop then perform wh_wa_stop(r.phone, 'Wrote: ' || left(r.text, 60)); end if;
    if b is not null then seen := seen || b; end if;
  end loop;
  for r in select * from jsonb_to_recordset(coalesce(p->'choices', '[]')) as x(phone text, stop boolean) loop
    if r.stop then perform wh_wa_stop(r.phone, 'Stopped in WhatsApp');
    -- Only the person themself can undo a stop, with WhatsApp's own button.
    else update wh_wa_contacts set opted_out_at = null, opted_out_how = '' where phone = r.phone; end if;
  end loop;
  if cardinality(seen) > 0 then perform wh_wa_recount(seen); end if;
end $$;

revoke execute on function public.wh_wa_preview(jsonb), public.wh_wa_record_consent(jsonb, text, date), public.wh_wa_opt_out(text), public.wh_wa_state(), public.wh_wa_settings(boolean, int, int), public.wh_wa_start(uuid), public.wh_wa_set(uuid, text) from public, anon;
grant execute on function public.wh_wa_preview(jsonb), public.wh_wa_record_consent(jsonb, text, date), public.wh_wa_opt_out(text), public.wh_wa_state(), public.wh_wa_settings(boolean, int, int), public.wh_wa_start(uuid), public.wh_wa_set(uuid, text) to authenticated;
revoke execute on function public.wh_wa_claim(int), public.wh_wa_result(uuid, text, text, text), public.wh_wa_halt(uuid, text), public.wh_wa_save_templates(jsonb), public.wh_wa_events(jsonb) from public, anon, authenticated;
grant execute on function public.wh_wa_claim(int), public.wh_wa_result(uuid, text, text, text), public.wh_wa_halt(uuid, text), public.wh_wa_save_templates(jsonb), public.wh_wa_events(jsonb), public.wh_wa_recount(uuid[]) to service_role;

-- Every minute, but only while something is being sent.
create or replace function public.wh_wa_tick() returns void
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  if not coalesce((select value = 'true' from wh_settings where key = 'wa_enabled'), false) or not exists (select 1 from wh_broadcasts where status = 'Sending') then return; end if;
  select replace(value, 'wh-google', 'wh-whatsapp') into u from wh_settings where key = 'google_url';
  select value into s from wh_settings where key = 'cron_secret';
  if u is null or s is null then return; end if;
  perform net.http_post(url := u, body := '{"job":"send"}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'x-wh-cron', s), timeout_milliseconds := 55000);
end $$;
revoke execute on function public.wh_wa_tick() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'wh-whatsapp';
select cron.schedule('wh-whatsapp', '* * * * *', $$select public.wh_wa_tick()$$);
