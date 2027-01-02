-- A colour chosen for a bar in the timeline, for a task or a whole project. Empty = the usual colour (by type or by team).
-- Who may change it follows the existing rules for changing the task or the project.
alter table public.wh_tasks add column if not exists color text not null default ''
  check (color in ('', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'grey'));
alter table public.wh_projects add column if not exists color text not null default ''
  check (color in ('', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'grey'));
