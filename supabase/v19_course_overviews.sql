-- v3.4: WorkHub fills empty course boxes from the overview file (wh-content function, job courses).
alter table public.wh_courses add column if not exists overview_note text not null default '';
alter table public.wh_courses add column if not exists overview_read_at timestamptz;
