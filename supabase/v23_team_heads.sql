-- The Sales and Marketing heads see the to-dos and daily reports of the people in their own team.
-- Set when a person joins (or moves to) the team; the owner can still change it on the Team page.
create or replace function public.wh_member_head() returns trigger
language plpgsql security definer set search_path = public as $$
declare is_head boolean := coalesce(new.role, '') ~* '\m(head|manager)\M';
begin
  if tg_op = 'UPDATE' then
    if new.team is not distinct from old.team then return new; end if;
    -- moved: the old team's head stops seeing them
    if new.manager_id is not distinct from old.manager_id
       and exists (select 1 from wh_members h where h.id = old.manager_id and h.team = old.team) then new.manager_id := null; end if;
  end if;
  if new.team in ('Sales', 'Marketing') and new.manager_id is null and not is_head and not coalesce(new.is_owner, false) then
    select h.id into new.manager_id from wh_members h
    where h.team = new.team and h.id <> new.id and not h.is_owner and h.role ~* '\m(head|manager)\M'
    order by h.created_at limit 1;
  end if;
  return new;
end $$;
revoke execute on function public.wh_member_head() from public, anon, authenticated;
drop trigger if exists wh_member_head on public.wh_members;
create trigger wh_member_head before insert or update of team on public.wh_members
  for each row execute function public.wh_member_head();

-- People already in those teams.
update public.wh_members m set manager_id = (
  select h.id from public.wh_members h where h.team = m.team and h.id <> m.id and not h.is_owner and h.role ~* '\m(head|manager)\M' order by h.created_at limit 1)
where m.team in ('Sales', 'Marketing') and m.manager_id is null and not m.is_owner and coalesce(m.role, '') !~* '\m(head|manager)\M';
