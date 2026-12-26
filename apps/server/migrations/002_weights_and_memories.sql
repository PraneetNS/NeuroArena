-- Meaning vectors. Available on Supabase and Neon; PGlite brings its own copy.
create extension if not exists vector;

-- What a player's small models learned: adapters and habits, never whole models. The bytes live here
-- when no object storage is configured; with S3 or R2, `data` stays empty.
create table weights (
  player_id uuid not null references players (id) on delete cascade,
  kind text not null check (kind in ('adapter', 'habits')),
  id text not null,
  bytes integer not null check (bytes > 0),
  data bytea,
  updated_at timestamptz not null default now(),
  primary key (player_id, kind, id)
);

-- Memories that no longer fit into the player's browser. Private: every query names the player.
create table memories (
  player_id uuid not null references players (id) on delete cascade,
  id uuid not null,
  text text not null check (char_length(text) between 1 and 400),
  happened_at timestamptz not null,
  meaning vector(384) not null,
  primary key (player_id, id)
);

alter table weights enable row level security;
alter table memories enable row level security;
