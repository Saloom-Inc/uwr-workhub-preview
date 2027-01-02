-- The app says "task" everywhere instead of "issue". The same for the texts of alerts and the ready-made automations.
do $$
declare x record; def text;
begin
  for x in select * from (values
    ('wh_auto_tasks_event', 'New issue: {title}', 'New task: {title}'),
    ('wh_projects_tell', 'You can add issues and tasks and give them to people.', 'You can add tasks and give them to people.')) v(fn, old, new)
  loop
    select pg_get_functiondef(p.oid) into strict def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.fn;
    if position(x.old in def) > 0 then execute replace(def, x.old, x.new); end if;
  end loop;
end $$;
update public.wh_automations set name = replace(replace(name, 'Issue done', 'Task done'), 'Overdue issue', 'Overdue task')
  where name like 'Issue done%' or name like 'Overdue issue%';
