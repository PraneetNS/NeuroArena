create table players (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 24),
  -- SHA-256 of the recovery code. The code itself is never stored.
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

-- One save per player: the game's own save file, gzipped. Opaque to the server.
create table progress (
  player_id uuid primary key references players (id) on delete cascade,
  revision integer not null,
  data bytea not null,
  updated_at timestamptz not null default now()
);

-- Bits per character on three texts no model trains on. Lower is better, and the figure does not
-- depend on the tokenizer, so models of any kind can be compared.
create table evaluations (
  player_id uuid not null references players (id) on delete cascade,
  model_id text not null,
  model_name text not null,
  params integer not null check (params > 0),
  train_tokens integer not null check (train_tokens >= 0),
  backend text not null check (backend in ('webgpu', 'cpu-wasm')),
  plays real not null,
  python real not null,
  wiki real not null,
  overall real not null generated always as ((plays + python + wiki) / 3) stored,
  created_at timestamptz not null default now(),
  primary key (player_id, model_id)
);
create index evaluations_plays on evaluations (plays);
create index evaluations_overall on evaluations (overall);

create table high_scores (
  player_id uuid not null references players (id) on delete cascade,
  game text not null check (game in ('purified', 'ghosts')),
  score integer not null check (score >= 0),
  updated_at timestamptz not null default now(),
  primary key (player_id, game)
);
create index high_scores_top on high_scores (game, score desc);

-- Supabase exposes the public schema through its own web API. With row level security on and no
-- policies, only this server (which connects as the table owner) can read or write.
alter table players enable row level security;
alter table progress enable row level security;
alter table evaluations enable row level security;
alter table high_scores enable row level security;
