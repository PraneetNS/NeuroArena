-- Reserve each external key before upload so account deletion can find failed uploads too.
alter table players add column deletion_pending boolean not null default false;

create table weight_objects (
  player_id uuid not null references players (id) on delete cascade,
  object_key text not null,
  primary key (player_id, object_key)
);
alter table weight_objects enable row level security;

alter table weights add column object_key text;
update weights set object_key = 'players/' || player_id || '/' || kind || '/' || id where data is null;
insert into weight_objects (player_id, object_key)
  select player_id, object_key from weights where object_key is not null;
