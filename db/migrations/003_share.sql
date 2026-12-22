create table share_rate_limits (
  key text,
  window_start timestamptz,
  count int not null,
  primary key (key, window_start)
);

alter table share_links alter column expires_at set not null;
