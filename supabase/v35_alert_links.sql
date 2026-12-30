-- =====================================================================
-- v35: every alert opens the exact thing it is about, and a trainer's finished day names the students.
-- Only the links (and one text) inside the functions change, so the text is replaced in what is live.
-- =====================================================================
do $do$
declare r record; def text; fresh text;
begin
  for r in select * from (values
    ('wh_auto_session_ctx', $a$'/students/' || s.student_id$a$, $b$'/sessions?open=' || s.id$b$),
    ('wh_auto_lead_ctx', $a$'/sales?tab=leads'$a$, $b$'/sales?lead=' || l.id$b$),
    ('wh_auto_tick', $a$'link', '/daily'$a$, $b$'link', '/daily?date=' || d0 || '&show=report'$b$),
    ('wh_trials_after', $a$'the enquiry was deleted'), '/sessions')$a$, $b$'the enquiry was deleted'), '/sessions' || coalesce('?date=' || old.date, ''))$b$),
    ('wh_trials_after', $a$new.child_name, '', '/sessions')$a$, $b$new.child_name, slot, '/sessions' || coalesce('?date=' || new.date, ''))$b$),
    ('wh_trials_after', $a$'/sessions')$a$, $b$'/sessions?open=' || new.id)$b$),
    ('wh_trials_after', $a$'/sales')$a$, $b$'/sales' || coalesce('?lead=' || new.lead_id, ''))$b$),
    ('wh_asks_after', $a$' finished: ' || new.title, '', '/daily')$a$, $b$' finished: ' || new.title, '', '/daily?show=' || new.id)$b$),
    ('wh_requests_after', $a$'/requests')$a$, $b$'/requests?show=' || new.id)$b$),
    ('wh_sessions_changed', $a$'Class cancelled: ' || child, was, '/sessions')$a$, $b$'Class cancelled: ' || child, was, link)$b$),
    ('wh_sessions_changed', $a$'Class moved to another trainer: ' || child, was, '/sessions')$a$, $b$'Class moved to another trainer: ' || child, was, '/sessions?date=' || old.date)$b$),
    ('wh_day_check', $a$' classes, all reports are in' end, '/sessions?trainer='$a$, $b$' classes, all reports are in' end || coalesce(': ' || (select string_agg(x.n, ', ' order by x.t) from (
      select st.name n, s.start_time t from wh_sessions s join wh_students st on st.id = s.student_id where s.trainer_id = p_trainer and s.date = p_date and s.status in ('Completed', 'Missed')
      union all select child_name || ' (trial)', start_time from wh_trials where trainer_id = p_trainer and date = p_date and status in ('Done', 'No-show')) x), ''), '/sessions?trainer='$b$)
  ) v(fn, old_text, new_text) loop
    def := pg_get_functiondef(('public.' || r.fn)::regproc);
    fresh := replace(def, r.old_text, r.new_text);
    if fresh <> def then execute fresh;
    elsif strpos(def, r.new_text) = 0 then raise exception '% does not have the text to change', r.fn;
    end if;
  end loop;
  -- The two to-do alerts for the person who has to do it.
  def := pg_get_functiondef('public.wh_asks_after'::regproc);
  fresh := regexp_replace(def, $a$nullif\(new\.note, ''\)\), '/daily'\)$a$, $b$nullif(new.note, '')), '/daily?show=' || new.id)$b$, 'g');
  if fresh <> def then execute fresh; end if;
end $do$;

-- Alerts already sent: point them at their item too, where it is certain which one that is.
update public.wh_notifications n set link = '/sessions?open=' || s.id from public.wh_sessions s
  where n.link = '/students/' || s.student_id and n.member_id = s.trainer_id and n.created_at = s.created_at;
update public.wh_notifications n set link = '/sessions?open=' || x.id from (
    select n2.id nid, min(s.id::text) id from public.wh_notifications n2 join public.wh_sessions s on s.status = 'Cancelled' and s.trainer_id = n2.member_id
      and n2.body = to_char(s.date, 'Dy DD Mon') || ' at ' || to_char(s.start_time, 'HH24:MI') join public.wh_students st on st.id = s.student_id and n2.title = 'Class cancelled: ' || st.name
    where n2.link = '/sessions' group by n2.id having count(*) = 1) x where x.nid = n.id;
update public.wh_notifications n set link = '/sessions?open=' || t.id from public.wh_trials t
  where n.link = '/sessions' and n.title = 'Trial to book: ' || t.child_name and n.created_at = t.created_at;
update public.wh_notifications n set link = '/requests?show=' || r.id from public.wh_requests r
  where n.link = '/requests' and ((n.title like 'Request from %' and n.created_at = r.created_at) or (n.member_id = r.member_id and n.title = 'Approved: ' || r.title and n.created_at = r.decided_at));
