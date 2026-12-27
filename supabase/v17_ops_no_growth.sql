-- v17 (Dec 27): Sales and Marketing are for admins (the owner) and the Sales/Marketing teams only.
-- Ops admins run operations and no longer see leads, campaigns, targets or growth reports.
create or replace function public.wh_in_growth() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((wh_me()).access = 'admin' or (wh_me()).team in ('Sales','Marketing'), false)
$$;
revoke execute on function public.wh_in_growth() from public, anon;
grant execute on function public.wh_in_growth() to authenticated;

-- Programs feed the course library too, so ops admins can still manage them.
drop policy if exists wh_programs_write on public.wh_programs;
create policy wh_programs_write on public.wh_programs for all to authenticated using (wh_is_ops() or wh_in_growth()) with check (wh_is_ops() or wh_in_growth());
