create table profiles (
  user_id text not null primary key references "auth_user"(id) on delete cascade,
  settings jsonb not null,
  updated_at timestamptz not null default now()
);

create table workplaces (
  id uuid primary key default gen_random_uuid(),
  user_id text not null unique references "auth_user"(id) on delete cascade,
  name text not null default '既定の職場',
  legend jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table legend_history (
  id bigserial primary key,
  workplace_id uuid not null,
  user_id text not null references "auth_user"(id) on delete cascade,
  legend jsonb not null,
  saved_at timestamptz not null default clock_timestamp(),
  foreign key (workplace_id, user_id) references workplaces(id, user_id) on delete cascade
);

create table schedules (
  id text primary key,
  user_id text not null references "auth_user"(id) on delete cascade,
  year_month text not null check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status text not null check (status in ('draft', 'confirmed')),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index schedules_user_idx on schedules(user_id);

create table shifts (
  schedule_id text not null,
  user_id text not null references "auth_user"(id) on delete cascade,
  position int not null,
  date date not null,
  day_status text not null,
  start_time text,
  end_time text,
  ends_next_day boolean not null,
  label text,
  sub_label text,
  user_edited boolean not null,
  data jsonb not null,
  primary key (schedule_id, position),
  foreign key (schedule_id, user_id) references schedules(id, user_id) on delete cascade
);

create table calendar_exports (
  schedule_id text not null,
  user_id text not null references "auth_user"(id) on delete cascade,
  event_id text not null,
  status text not null check (status in ('pending', 'succeeded', 'failed', 'unknown')),
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (schedule_id, event_id),
  foreign key (schedule_id, user_id) references schedules(id, user_id) on delete cascade
);

create table share_links (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "auth_user"(id) on delete cascade,
  schedule_id text not null,
  token_hash text not null unique,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (schedule_id, user_id) references schedules(id, user_id) on delete cascade
);

create table usage_counters (
  user_id text not null references "auth_user"(id) on delete cascade,
  day date not null,
  ocr_count int not null default 0,
  primary key (user_id, day)
);

create table usage_global (
  day date primary key,
  ocr_count int not null default 0
);
