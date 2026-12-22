alter table share_links add column year_month text;

update share_links l
set year_month = s.year_month
from schedules s
where s.id = l.schedule_id and s.user_id = l.user_id;

alter table share_links alter column year_month set not null;
